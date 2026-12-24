export interface PlatformBilling {
  platform: 'AWS Infra' | 'AWS Bedrock';
  previousDayCost: number;
  billingDayCost: number;
  monthToDateCost: number; // cost from the 1st of the month through the selected day
  currentMonthCost: number;
  currency: string;
}

export interface BillingResponse {
  data: PlatformBilling[];
  lastUpdated: string;
  selectedDate: string;
}

export interface DateRange {
  startDate: string;
  endDate: string;
}

export interface BedrockMetrics {
  calls: number;
  input_tokens: number;
  output_tokens: number;
  cache_write_tokens: number;
  cache_read_tokens: number;
  cost: number;
}

export interface BedrockUserUsage extends BedrockMetrics {
  user: string;
  access: string;
}

export interface BedrockDayUsage {
  date: string;
  totals: BedrockMetrics;
}

export interface BedrockUsage {
  start_date: string;
  end_date: string;
  num_days: number;
  cost_mode: string;
  ce_actual_total: number | null;
  summary: {
    totals: BedrockMetrics;
    by_user: BedrockUserUsage[];
  };
  days: BedrockDayUsage[];
}


export interface DailyCost {
  date: string; // YYYY-MM-DD
  cost: number;
  bedrock?: number; // Bedrock cost for the day, when the source splits it out (month trend); `cost` then excludes it
}

export interface ServiceCost {
  service: string;
  cost: number; // cost on the selected day
  currency: string;
  history: DailyCost[]; // one entry per day, oldest first, ending on the selected day
}

// How many of the highest-costing services the Infra Costs page shows.
export const TOP_SERVICES_COUNT = 15;

// Cost of one service (or the AWS total) in the current month so far versus its recent monthly average.
export interface MonthlyCost {
  service: string;
  current: number; // month-to-date, through the selected day
  average: number; // mean of the previous MONTHLY_HISTORY_MONTHS full months
  months: { month: string; cost: number }[]; // YYYY-MM, oldest first
}

export interface MonthlyComparison {
  total: MonthlyCost; // all AWS cost except Bedrock
  services: MonthlyCost[]; // every non-Bedrock service
}

export const MONTHLY_HISTORY_MONTHS = 4;
