import {
  CostExplorerClient,
  GetCostAndUsageCommand,
  GetCostForecastCommand,
  GetDimensionValuesCommand,
} from "@aws-sdk/client-cost-explorer";
import { PlatformBilling } from "./types";

const client = new CostExplorerClient({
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
async function getBedrockServices(start: string, end: string): Promise<string[]> {
  const response = await client.send(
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

  const response = await client.send(command);
  const total = response.ResultsByTime?.reduce((sum, result) => {
    const amount = result.Total?.UnblendedCost?.Amount;
    return sum + (amount ? parseFloat(amount) : 0);
  }, 0) || 0;
  return total;
}

async function getCostForecast(
  startDate: string,
  endDate: string,
  filter?: Record<string, unknown>
): Promise<number> {
  if (startDate >= endDate) return 0;
  const command = new GetCostForecastCommand({
    TimePeriod: { Start: startDate, End: endDate },
    Metric: "UNBLENDED_COST",
    Granularity: "MONTHLY",
    Filter: filter,
  });

  try {
    const response = await client.send(command);
    return response.Total?.Amount ? parseFloat(response.Total.Amount) : 0;
  } catch {
    return 0;
  }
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
    getCostAndUsage(monthStartStr, selectedDateStr),
    getCostForecast(selectedDateStr, nextMonthStartStr),
    getCostAndUsage(previousDayStr, selectedDateStr, bedrockFilter),
    getCostAndUsage(selectedDateStr, nextDayStr, bedrockFilter),
    getCostAndUsage(sevenDaysAgoStr, selectedDateStr, bedrockFilter),
    getCostAndUsage(monthStartStr, selectedDateStr, bedrockFilter),
    getCostForecast(selectedDateStr, nextMonthStartStr, bedrockFilter),
  ]);

  const infraPrevDay = totalPrevDay - bedrockPrevDay;
  const infraSelectedDay = totalSelectedDay - bedrockSelectedDay;
  const infra7Days = total7Days - bedrock7Days;
  const infraCurrentMonthActuals = totalCurrentMonthActuals - bedrockCurrentMonthActuals;
  const infraForecast = totalForecast - bedrockForecast;

  const infraAvgDaily = infra7Days / 7;
  const bedrockAvgDaily = bedrock7Days / 7;

  return [
    {
      platform: "AWS Infra",
      previousDayCost: infraPrevDay,
      billingDayCost: infraSelectedDay,
      avgDailyCost7Days: infraAvgDaily,
      currentMonthCost: infraCurrentMonthActuals + infraForecast,
      currency: "USD",
    },
    {
      platform: "AWS Bedrock",
      previousDayCost: bedrockPrevDay,
      billingDayCost: bedrockSelectedDay,
      avgDailyCost7Days: bedrockAvgDaily,
      currentMonthCost: bedrockCurrentMonthActuals + bedrockForecast,
      currency: "USD",
    },
  ];
}