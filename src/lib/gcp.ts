import { BigQuery } from "@google-cloud/bigquery";
import { PlatformBilling } from "./types";

function formatDate(date: Date): string {
  return date.toISOString().split("T")[0];
}

function parseServiceAccountJson(): Record<string, unknown> | null {
  const json = process.env.GCP_SERVICE_ACCOUNT_JSON;
  if (!json) return null;
  try {
    const decoded = Buffer.from(json, "base64").toString("utf-8");
    return JSON.parse(decoded);
  } catch {
    return null;
  }
}

function getDateRange(daysBack: number, endDate: Date): { start: string; end: string } {
  const end = new Date(endDate);
  const start = new Date(end);
  start.setDate(start.getDate() - daysBack + 1);
  return { start: formatDate(start), end: formatDate(end) };
}

async function queryGCPBilling(
  bigquery: BigQuery,
  dataset: string,
  startDate: string,
  endDate: string
): Promise<number> {
  const query = `
    SELECT SUM(cost) as total_cost
    FROM \`${dataset}\`
    WHERE DATE(usage_start_time) BETWEEN '${startDate}' AND '${endDate}'
  `;

  try {
    const [rows] = await bigquery.query({ query, useLegacySql: false });
    return rows[0]?.total_cost ? parseFloat(rows[0].total_cost as string) : 0;
  } catch {
    return 0;
  }
}

async function queryGCPDailyBreakdown(
  bigquery: BigQuery,
  dataset: string,
  startDate: string,
  endDate: string
): Promise<Map<string, number>> {
  const query = `
    SELECT DATE(usage_start_time) as date, SUM(cost) as daily_cost
    FROM \`${dataset}\`
    WHERE DATE(usage_start_time) BETWEEN '${startDate}' AND '${endDate}'
    GROUP BY DATE(usage_start_time)
    ORDER BY DATE(usage_start_time)
  `;

  try {
    const [rows] = await bigquery.query({ query, useLegacySql: false });
    const result = new Map<string, number>();
    for (const row of rows) {
      result.set(row.date as string, parseFloat(row.daily_cost as string));
    }
    return result;
  } catch {
    return new Map();
  }
}

export async function fetchGCPBilling(selectedDate: string): Promise<PlatformBilling> {
  const credentials = parseServiceAccountJson();
  if (!credentials) {
    throw new Error("GCP credentials not configured");
  }

  const bigquery = new BigQuery({
    projectId: process.env.GCP_PROJECT_ID,
    credentials,
  });

  const dataset = process.env.GCP_BIGQUERY_DATASET || "";
  if (!dataset) {
    throw new Error("GCP BigQuery dataset not configured");
  }

  const selected = new Date(selectedDate);
  const previousDay = new Date(selected);
  previousDay.setDate(previousDay.getDate() - 1);
  
  const selectedDateStr = formatDate(selected);
  const previousDayStr = formatDate(previousDay);

  const { start: sevenDaysAgoStart, end: sevenDaysAgoEnd } = getDateRange(7, previousDay);
  const monthStart = new Date(selected.getFullYear(), selected.getMonth(), 1);
  const monthEnd = new Date(selected.getFullYear(), selected.getMonth() + 1, 0);
  const monthStartStr = formatDate(monthStart);
  const monthEndStr = formatDate(monthEnd);

  const [
    prevDayCost,
    selectedDayCost,
    sevenDaysDaily,
    currentMonthActuals,
  ] = await Promise.all([
    queryGCPBilling(bigquery, dataset, previousDayStr, previousDayStr),
    queryGCPBilling(bigquery, dataset, selectedDateStr, selectedDateStr),
    queryGCPDailyBreakdown(bigquery, dataset, sevenDaysAgoStart, sevenDaysAgoEnd),
    queryGCPBilling(bigquery, dataset, monthStartStr, previousDayStr),
  ]);

  const sevenDaysTotal = Array.from(sevenDaysDaily.values()).reduce((sum, cost) => sum + cost, 0);
  const daysWithData = sevenDaysDaily.size || 7;

  return {
    platform: "GCP",
    previousDayCost: prevDayCost,
    billingDayCost: selectedDayCost,
    avgDailyCost7Days: sevenDaysTotal / daysWithData,
    currentMonthCost: currentMonthActuals,
    currency: "USD",
  };
}