"use client"

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react"
import { format, subDays } from "date-fns"
import { getHistoryDays } from "@/lib/historySettings"
import { BedrockUsage, DailyCost, MonthlyComparison, PlatformBilling, ServiceCost } from "@/lib/types"

// Lives in the root layout, so it survives client-side page changes. Whatever was
// last fetched stays here until the user asks for a refresh (or changes the date).

const API_BASE = "/api/billing"
const fmt = (d: Date) => format(d, "yyyy-MM-dd")
const defaultDate = () => subDays(new Date(), 2)

interface InfraState {
  date: Date
  data: PlatformBilling[]
  topServices: ServiceCost[]
  monthly: MonthlyComparison | null
  monthTrend: DailyCost[] // daily infra cost, 1st of the month through the selected day
  loadedDate: string | null // date the cached data belongs to
  loadedDays: number | null // sparkline history length the cached services were fetched with
  lastUpdated: string
  isLoading: boolean
  error: string | null
}

interface BedrockState {
  from: Date
  to: Date
  usage: BedrockUsage | null
  isLoading: boolean
  error: string | null
}

interface DashboardContextValue {
  infra: InfraState
  bedrock: BedrockState
  setInfraDate: (date: Date) => void
  loadInfra: (force?: boolean) => void
  setBedrockRange: (range: { from?: Date; to?: Date }) => void
  loadBedrock: () => void
}

const DashboardContext = createContext<DashboardContextValue | null>(null)

async function fetchBillingData(date: string): Promise<PlatformBilling[]> {
  const res = await fetch(`${API_BASE}/aws?date=${date}`)
  if (!res.ok) throw new Error("Failed to fetch AWS billing data")
  return (await res.json()).data
}

async function fetchTopServices(date: string, days: number): Promise<ServiceCost[]> {
  const res = await fetch(`${API_BASE}/aws/services?date=${date}&days=${days}`)
  if (!res.ok) throw new Error("Failed to fetch top services")
  return (await res.json()).data
}

async function fetchMonthly(date: string): Promise<MonthlyComparison> {
  const res = await fetch(`${API_BASE}/aws/monthly?date=${date}`)
  if (!res.ok) throw new Error("Failed to fetch monthly costs")
  return (await res.json()).data
}

async function fetchMonthTrend(date: string): Promise<DailyCost[]> {
  const res = await fetch(`${API_BASE}/aws/month-trend?date=${date}`)
  if (!res.ok) throw new Error("Failed to fetch the month's daily costs")
  return (await res.json()).data
}

async function fetchBedrockUsage(from: string, to: string): Promise<BedrockUsage> {
  const res = await fetch(`${API_BASE}/bedrock-usage?from=${from}&to=${to}`)
  const body = await res.json()
  if (!res.ok) throw new Error(body.error || "Failed to fetch Bedrock usage")
  return body.data
}

export function DashboardProvider({ children }: { children: React.ReactNode }) {
  const [infra, setInfra] = useState<InfraState>(() => ({
    date: defaultDate(),
    data: [],
    topServices: [],
    monthly: null,
    monthTrend: [],
    loadedDate: null,
    loadedDays: null,
    lastUpdated: "",
    isLoading: false,
    error: null,
  }))
  const [bedrock, setBedrock] = useState<BedrockState>(() => ({
    from: defaultDate(),
    to: defaultDate(),
    usage: null,
    isLoading: false,
    error: null,
  }))

  // Mirrors of the latest state, so loaders always see current values and stale responses can be dropped.
  const infraRef = useRef(infra)
  const bedrockRef = useRef(bedrock)
  useEffect(() => {
    infraRef.current = infra
    bedrockRef.current = bedrock
  })
  const infraReq = useRef(0)

  const loadInfra = useCallback((force = false) => {
    const { date, loadedDate, loadedDays, isLoading } = infraRef.current
    const dateStr = fmt(date)
    const days = getHistoryDays()
    if (!force && (isLoading || (loadedDate === dateStr && loadedDays === days))) return // cached or already in flight
    const req = ++infraReq.current
    setInfra((s) => ({ ...s, isLoading: true, error: null }))
    // The service breakdown is secondary: if it fails, the billing table still loads.
    Promise.all([
      fetchBillingData(dateStr),
      fetchTopServices(dateStr, days).catch((err) => {
        console.error(err)
        return [] as ServiceCost[]
      }),
      fetchMonthly(dateStr).catch((err) => {
        console.error(err)
        return null
      }),
      fetchMonthTrend(dateStr).catch((err) => {
        console.error(err)
        return [] as DailyCost[]
      }),
    ])
      .then(([data, topServices, monthly, monthTrend]) => {
        if (req !== infraReq.current) return
        setInfra((s) => ({
          ...s, data, topServices, monthly, monthTrend, loadedDate: dateStr, loadedDays: days, lastUpdated: new Date().toISOString(), isLoading: false,
        }))
      })
      .catch((err) => {
        if (req !== infraReq.current) return
        console.error(err)
        setInfra((s) => ({ ...s, isLoading: false, error: "Failed to fetch billing data" }))
      })
  }, [])

  const setInfraDate = useCallback((date: Date) => {
    infraRef.current = { ...infraRef.current, date, isLoading: false }
    setInfra((s) => ({ ...s, date, isLoading: false }))
    loadInfra(true)
  }, [loadInfra])

  const setBedrockRange = useCallback((range: { from?: Date; to?: Date }) => {
    setBedrock((s) => ({ ...s, ...range }))
  }, [])

  const loadBedrock = useCallback(() => {
    const { from, to } = bedrockRef.current
    if (from > to) {
      setBedrock((s) => ({ ...s, error: "'From' date must be on or before 'To' date" }))
      return
    }
    setBedrock((s) => ({ ...s, isLoading: true, error: null }))
    fetchBedrockUsage(fmt(from), fmt(to))
      .then((usage) => setBedrock((s) => ({ ...s, usage, isLoading: false })))
      .catch((err) =>
        setBedrock((s) => ({
          ...s,
          isLoading: false,
          error: err instanceof Error ? err.message : "Failed to fetch Bedrock usage",
        }))
      )
  }, [])

  return (
    <DashboardContext.Provider
      value={{ infra, bedrock, setInfraDate, loadInfra, setBedrockRange, loadBedrock }}
    >
      {children}
    </DashboardContext.Provider>
  )
}

export function useDashboard() {
  const ctx = useContext(DashboardContext)
  if (!ctx) throw new Error("useDashboard must be used within DashboardProvider")
  return ctx
}
