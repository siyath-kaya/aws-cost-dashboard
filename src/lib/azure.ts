import { ClientSecretCredential } from "@azure/identity";
import { CostManagementClient, QueryDefinition } from "@azure/arm-costmanagement";
import { PlatformBilling } from "./types";

function formatDate(date: Date): string {
  return date.toISOString().split("T")[0];
}

function getDateRange(daysBack: number, endDate: Date): { start: Date; end: Date } {
  const end = new Date(endDate);
  const start = new Date(end);
  start.setDate(start.getDate() - daysBack + 1);
  return { start, end };
}

async function queryAzureCosts(
  client: CostManagementClient,
  subscriptionId: string,
  startDate: Date,
  endDate: Date
): Promise<number> {
  const query: QueryDefinition = {
    type: "ActualCost",
    timeframe: "Custom",
    timePeriod: {
      from: startDate,
      to: endDate,
    },
    dataset: {
      granularity: "Daily",
      aggregation: {
        totalCost: {
          name: "Cost",
          function: "Sum",
        },
      },
    },
  };

  try {
    const scope = `/subscriptions/${subscriptionId}`;
    const response = await client.query.usage(scope, query);
    if (!response) return 0;
    const rows = response.rows ?? [];
    return rows.reduce((sum, row) => sum + ((row[0] as number) || 0), 0);
  } catch {
    return 0;
  }
}

async function queryAzureForecast(
  client: CostManagementClient,
  subscriptionId: string,
  startDate: Date,
  endDate: Date
): Promise<number> {
  const query: QueryDefinition = {
    type: "Forecast",
    timeframe: "Custom",
    timePeriod: {
      from: startDate,
      to: endDate,
    },
    dataset: {
      granularity: "Monthly",
      aggregation: {
        totalCost: {
          name: "Cost",
          function: "Sum",
        },
      },
    },
  };

  try {
    const scope = `/subscriptions/${subscriptionId}`;
    const response = await client.query.usage(scope, query);
    if (!response) return 0;
    const rows = response.rows ?? [];
    return rows.reduce((sum, row) => sum + ((row[0] as number) || 0), 0);
  } catch {
    return 0;
  }
}

export async function fetchAzureBilling(selectedDate: string): Promise<PlatformBilling> {
  const credential = new ClientSecretCredential(
    process.env.AZURE_TENANT_ID || "",
    process.env.AZURE_CLIENT_ID || "",
    process.env.AZURE_CLIENT_SECRET || ""
  );

  const subscriptionId = process.env.AZURE_SUBSCRIPTION_ID || "";
  const client = new CostManagementClient(credential, { baseUrl: `https://management.azure.com/subscriptions/${subscriptionId}` });

  const selected = new Date(selectedDate);
  const previousDay = new Date(selected);
  previousDay.setDate(previousDay.getDate() - 1);
  
  const { start: sevenDaysAgoStart, end: sevenDaysAgoEnd } = getDateRange(7, previousDay);
  const monthStart = new Date(selected.getFullYear(), selected.getMonth(), 1);
  const monthEnd = new Date(selected.getFullYear(), selected.getMonth() + 1, 0);

  const [
    prevDayCost,
    selectedDayCost,
    sevenDaysCost,
    currentMonthActuals,
    forecast,
  ] = await Promise.all([
    queryAzureCosts(client, subscriptionId, previousDay, selected),
    queryAzureCosts(client, subscriptionId, selected, selected),
    queryAzureCosts(client, subscriptionId, sevenDaysAgoStart, sevenDaysAgoEnd),
    queryAzureCosts(client, subscriptionId, monthStart, previousDay),
    queryAzureForecast(client, subscriptionId, previousDay, monthEnd),
  ]);

  return {
    platform: "Azure",
    previousDayCost: prevDayCost,
    billingDayCost: selectedDayCost,
    avgDailyCost7Days: sevenDaysCost / 7,
    currentMonthCost: currentMonthActuals + forecast,
    currency: "USD",
  };
}