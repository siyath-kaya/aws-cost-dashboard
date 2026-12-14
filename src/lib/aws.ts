import {
  CostExplorerClient,
  GetCostAndUsageCommand,
  GetCostForecastCommand,
  GetDimensionValuesCommand,
} from "@aws-sdk/client-cost-explorer";
import { DailyCost, MONTHLY_HISTORY_MONTHS, MonthlyComparison, MonthlyCost, PlatformBilling, ServiceCost } from "./types";

export const costExplorer = new CostExplorerClient({
  region: process.env.AWS_REGION || "us-east-1",
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID || "",
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || "",
  },
});

function formatDate(date: Date): string {
  return date.toISOString().split("T")[0];
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}

// Bedrock spend is spread over several SERVICE names in Cost Explorer, e.g.
// "Amazon Bedrock" and "Claude Sonnet 4 (Amazon Bedrock Edition)". Matching only the exact
// name "Amazon Bedrock" misses the model-specific ones, so discover every SERVICE containing "Bedrock".
export async function getBedrockServices(start: string, end: string): Promise<string[]> {
  const response = await costExplorer.send(
    new GetDimensionValuesCommand({
      TimePeriod: { Start: start, End: end },
      Dimension: "SERVICE",
      SearchString: "Bedrock",
    })
  );
  const names = (response.DimensionValues ?? [])
    .map((v) => v.Value)
    .filter((v): v is string => !!v && v.toLowerCase().includes("bedrock"));
  return names.length ? names : ["Amazon Bedrock"];
}

async function getCostAndUsage(
  startDate: string,
  endDate: string,
  filter?: Record<string, unknown>
): Promise<number> {
  // Cost Explorer's End date is exclusive; an empty/backwards range is a ValidationException.
  if (startDate >= endDate) return 0;
  const command = new GetCostAndUsageCommand({
    TimePeriod: { Start: startDate, End: endDate },
    Granularity: "DAILY",
    Metrics: ["UnblendedCost"],
    Filter: filter,
  });

  const response = await costExplorer.send(command);
  const total = response.ResultsByTime?.reduce((sum, result) => {
    const amount = result.Total?.UnblendedCost?.Amount;
    return sum + (amount ? parseFloat(amount) : 0);
  }, 0) || 0;
  return total;
}

// Forecast for the calendar month, or null when there isn't one (the month has already ended, or Cost
// Explorer can't forecast, e.g. too little history). With MONTHLY granularity Cost Explorer returns the
// WHOLE month's bucket: month-to-date actuals plus the projected remaining days (checked against
// GetCostAndUsage + a DAILY forecast), so this value must not have the actuals added to it.
// `startDate` has to be today or later; earlier is a ValidationException.
async function getMonthForecast(
  startDate: string,
  endDate: string,
  filter?: Record<string, unknown>
): Promise<number | null> {
  if (startDate >= endDate) return null;
  const command = new GetCostForecastCommand({
    TimePeriod: { Start: startDate, End: endDate },
    Metric: "UNBLENDED_COST",
    Granularity: "MONTHLY",
    Filter: filter,
  });

  try {
    const response = await costExplorer.send(command);
    return response.Total?.Amount ? parseFloat(response.Total.Amount) : null;
  } catch (err) {
    console.error(`GetCostForecast ${startDate}..${endDate} failed:`, err instanceof Error ? `${err.name}: ${err.message}` : err);
    return null;
  }
}

// Highest-costing AWS services (Bedrock excluded, since it has its own page) on the selected day,
// each with its daily cost for the `historyDays` days ending on that day.
export async function fetchAWSTopServices(selectedDate: string, historyDays: number, limit = 10): Promise<ServiceCost[]> {
  const selected = new Date(`${selectedDate}T00:00:00Z`);
  const days = Array.from({ length: historyDays }, (_, i) =>
    formatDate(addDays(selected, i - (historyDays - 1)))
  );
  const start = days[0];
  const end = formatDate(addDays(selected, 1)); // End is exclusive

  const byService = new Map<string, Map<string, number>>(); // service -> date -> cost
  let nextPageToken: string | undefined;
  do {
    const response = await costExplorer.send(
      new GetCostAndUsageCommand({
        TimePeriod: { Start: start, End: end },
        Granularity: "DAILY",
        Metrics: ["UnblendedCost"],
        GroupBy: [{ Type: "DIMENSION", Key: "SERVICE" }],
        NextPageToken: nextPageToken,
      })
    );
    for (const result of response.ResultsByTime ?? []) {
      const day = result.TimePeriod?.Start;
      if (!day) continue;
      for (const group of result.Groups ?? []) {
        const name = group.Keys?.[0];
        const amount = parseFloat(group.Metrics?.UnblendedCost?.Amount ?? "0");
        if (!name || name.toLowerCase().includes("bedrock")) continue;
        const perDay = byService.get(name) ?? new Map<string, number>();
        perDay.set(day, (perDay.get(day) ?? 0) + amount);
        byService.set(name, perDay);
      }
    }
    nextPageToken = response.NextPageToken;
  } while (nextPageToken);

  return [...byService.entries()]
    .map(([service, perDay]) => ({
      service,
      cost: perDay.get(selectedDate) ?? 0,
      currency: "USD",
      history: days.map((date) => ({ date, cost: perDay.get(date) ?? 0 })),
    }))
    .sort((a, b) => b.cost - a.cost)
    .slice(0, limit);
}

// Daily infra cost (everything except Bedrock) from the 1st of the selected day's month through that day,
// one entry per day with 0 for days Cost Explorer has no data for.
export async function fetchAWSMonthDaily(selectedDate: string): Promise<DailyCost[]> {
  const selected = new Date(`${selectedDate}T00:00:00Z`);
  const monthStart = formatDate(new Date(Date.UTC(selected.getUTCFullYear(), selected.getUTCMonth(), 1)));
  const end = formatDate(addDays(selected, 1)); // exclusive

  const perDay = new Map<string, number>();
  const bedrockPerDay = new Map<string, number>();
  let nextPageToken: string | undefined;
  do {
    const response = await costExplorer.send(
      new GetCostAndUsageCommand({
        TimePeriod: { Start: monthStart, End: end },
        Granularity: "DAILY",
        Metrics: ["UnblendedCost"],
        GroupBy: [{ Type: "DIMENSION", Key: "SERVICE" }],
        NextPageToken: nextPageToken,
      })
    );
    for (const result of response.ResultsByTime ?? []) {
      const day = result.TimePeriod?.Start;
      if (!day) continue;
      for (const group of result.Groups ?? []) {
        const name = group.Keys?.[0];
        if (!name) continue;
        const amount = parseFloat(group.Metrics?.UnblendedCost?.Amount ?? "0");
        const target = name.toLowerCase().includes("bedrock") ? bedrockPerDay : perDay;
        target.set(day, (target.get(day) ?? 0) + amount);
      }
    }
    nextPageToken = response.NextPageToken;
  } while (nextPageToken);

  const days: DailyCost[] = [];
  for (let d = new Date(`${monthStart}T00:00:00Z`); d <= selected; d = addDays(d, 1)) {
    const date = formatDate(d);
    days.push({ date, cost: perDay.get(date) ?? 0, bedrock: bedrockPerDay.get(date) ?? 0 });
  }
  return days;
}

export async function fetchAWSBilling(selectedDate: string): Promise<PlatformBilling[]> {
  // All dates are handled in UTC. Cost Explorer's End date is exclusive.
  const selected = new Date(`${selectedDate}T00:00:00Z`);
  const selectedDateStr = formatDate(selected);
  const previousDayStr = formatDate(addDays(selected, -1));
  const nextDayStr = formatDate(addDays(selected, 1));
  const sevenDaysAgoStr = formatDate(addDays(selected, -7));
  const monthStartStr = formatDate(
    new Date(Date.UTC(selected.getUTCFullYear(), selected.getUTCMonth(), 1))
  );
  const nextMonthStartStr = formatDate(
    new Date(Date.UTC(selected.getUTCFullYear(), selected.getUTCMonth() + 1, 1))
  );

  // Cost Explorer only forecasts from today onwards (an earlier Start is a ValidationException), but the
  // selected billing day is usually in the past, so the forecast request starts at today. Its monthly
  // total already covers the whole month. Actuals are only the fallback: for a month that has ended, or
  // when no forecast is available.
  const todayStr = formatDate(new Date());
  const forecastStartStr = todayStr > selectedDateStr ? todayStr : selectedDateStr;
  const monthActualsEndStr = forecastStartStr < nextMonthStartStr ? forecastStartStr : nextMonthStartStr;

  const bedrockServices = await getBedrockServices(
    formatDate(addDays(selected, -90)),
    nextDayStr
  );
  const bedrockFilter = {
    Dimensions: { Key: "SERVICE", Values: bedrockServices },
  };

  // Infra = total AWS cost (no filter) minus Bedrock.
  const [
    totalPrevDay,
    totalSelectedDay,
    total7Days,
    totalCurrentMonthActuals,
    totalForecast,
    bedrockPrevDay,
    bedrockSelectedDay,
    bedrock7Days,
    bedrockCurrentMonthActuals,
    bedrockForecast,
  ] = await Promise.all([
    getCostAndUsage(previousDayStr, selectedDateStr),
    getCostAndUsage(selectedDateStr, nextDayStr),
    getCostAndUsage(sevenDaysAgoStr, selectedDateStr),
    getCostAndUsage(monthStartStr, monthActualsEndStr),
    getMonthForecast(forecastStartStr, nextMonthStartStr),
    getCostAndUsage(previousDayStr, selectedDateStr, bedrockFilter),
    getCostAndUsage(selectedDateStr, nextDayStr, bedrockFilter),
    getCostAndUsage(sevenDaysAgoStr, selectedDateStr, bedrockFilter),
    getCostAndUsage(monthStartStr, monthActualsEndStr, bedrockFilter),
    getMonthForecast(forecastStartStr, nextMonthStartStr, bedrockFilter),
  ]);

  // Month column: AWS's forecast total as-is when there is one, otherwise the actuals.
  const haveForecast = totalForecast !== null;
  const totalMonth = haveForecast ? totalForecast : totalCurrentMonthActuals;
  const bedrockMonth = haveForecast && bedrockForecast !== null ? bedrockForecast : bedrockCurrentMonthActuals;

  const infraPrevDay = totalPrevDay - bedrockPrevDay;
  const infraSelectedDay = totalSelectedDay - bedrockSelectedDay;
  const infra7Days = total7Days - bedrock7Days;
  const infraMonth = totalMonth - bedrockMonth;

  const infraAvgDaily = infra7Days / 7;
  const bedrockAvgDaily = bedrock7Days / 7;

  return [
    {
      platform: "AWS Infra",
      previousDayCost: infraPrevDay,
      billingDayCost: infraSelectedDay,
      avgDailyCost7Days: infraAvgDaily,
      currentMonthCost: infraMonth,
      currency: "USD",
    },
    {
      platform: "AWS Bedrock",
      previousDayCost: bedrockPrevDay,
      billingDayCost: bedrockSelectedDay,
      avgDailyCost7Days: bedrockAvgDaily,
      currentMonthCost: bedrockMonth,
      currency: "USD",
    },
  ];
}
// Month-to-date cost (through the selected day) and the average of the previous
// MONTHLY_HISTORY_MONTHS full months, for every non-Bedrock service and for their total.
export async function fetchAWSMonthlyComparison(selectedDate: string): Promise<MonthlyComparison> {
  const selected = new Date(`${selectedDate}T00:00:00Z`);
  const y = selected.getUTCFullYear();
  const m = selected.getUTCMonth();
  const monthKey = (offset: number) => formatDate(new Date(Date.UTC(y, m + offset, 1))).slice(0, 7);
  const pastKeys = Array.from({ length: MONTHLY_HISTORY_MONTHS }, (_, i) => monthKey(i - MONTHLY_HISTORY_MONTHS));
  const currentKey = monthKey(0);
  const start = `${pastKeys[0]}-01`;
  const end = formatDate(addDays(selected, 1)); // exclusive

  const byService = new Map<string, Map<string, number>>(); // service -> YYYY-MM -> cost
  let nextPageToken: string | undefined;
  do {
    const response = await costExplorer.send(
      new GetCostAndUsageCommand({
        TimePeriod: { Start: start, End: end },
        Granularity: "MONTHLY",
        Metrics: ["UnblendedCost"],
        GroupBy: [{ Type: "DIMENSION", Key: "SERVICE" }],
        NextPageToken: nextPageToken,
      })
    );
    for (const result of response.ResultsByTime ?? []) {
      const key = result.TimePeriod?.Start?.slice(0, 7);
      if (!key) continue;
      for (const group of result.Groups ?? []) {
        const name = group.Keys?.[0];
        if (!name || name.toLowerCase().includes("bedrock")) continue;
        const perMonth = byService.get(name) ?? new Map<string, number>();
        perMonth.set(key, (perMonth.get(key) ?? 0) + parseFloat(group.Metrics?.UnblendedCost?.Amount ?? "0"));
        byService.set(name, perMonth);
      }
    }
    nextPageToken = response.NextPageToken;
  } while (nextPageToken);

  const build = (service: string, perMonth: Map<string, number>): MonthlyCost => {
    const months = pastKeys.map((month) => ({ month, cost: perMonth.get(month) ?? 0 }));
    return {
      service,
      current: perMonth.get(currentKey) ?? 0,
      average: months.reduce((s, x) => s + x.cost, 0) / months.length,
      months,
    };
  };

  const totalPerMonth = new Map<string, number>();
  for (const perMonth of byService.values()) {
    for (const [k, v] of perMonth) totalPerMonth.set(k, (totalPerMonth.get(k) ?? 0) + v);
  }
  return {
    total: build("Total (excl. Bedrock)", totalPerMonth),
    services: [...byService].map(([name, perMonth]) => build(name, perMonth)),
  };
}
