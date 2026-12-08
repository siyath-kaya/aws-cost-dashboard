import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { ToolInputError } from "./period";

// Every tool answers with JSON text whose first key is a one-line `summary`.
export function ok(summary: string, data: Record<string, unknown> = {}): CallToolResult {
  return { content: [{ type: "text", text: JSON.stringify({ summary, ...data }) }] };
}

export function fail(message: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text: message }] };
}

// IAM actions each Cost Explorer call needs, to name the missing permission in errors.
const ACTIONS: Record<string, string> = {
  GetCostAndUsage: "ce:GetCostAndUsage",
  GetCostForecast: "ce:GetCostForecast",
  GetDimensionValues: "ce:GetDimensionValues",
  GetRightsizingRecommendation: "ce:GetRightsizingRecommendation",
  GetSavingsPlansCoverage: "ce:GetSavingsPlansCoverage",
  GetSavingsPlansPurchaseRecommendation: "ce:GetSavingsPlansPurchaseRecommendation",
  GetReservationCoverage: "ce:GetReservationCoverage",
  GetAnomalies: "ce:GetAnomalies",
};

export class AwsCallError extends Error {
  constructor(public operation: string, public cause: unknown) {
    super(operation);
  }
}

export function describeError(err: unknown): string {
  if (err instanceof ToolInputError) return err.message;
  const op = err instanceof AwsCallError ? err.operation : undefined;
  const inner = err instanceof AwsCallError ? err.cause : err;
  const name = (inner as { name?: string })?.name ?? "Error";
  const message = (inner as { message?: string })?.message ?? String(inner);
  const action = op ? ACTIONS[op] : undefined;

  if (name === "AccessDeniedException") {
    return `AccessDeniedException: the AWS credentials lack ${action ?? "a required permission"}${op ? ` (needed for ${op})` : ""}. Add it to the IAM policy (see README) and retry. ${message}`;
  }
  if (name === "DataUnavailableException") {
    return `DataUnavailableException${op ? ` from ${op}` : ""}: Cost Explorer has no data for this request (outside the retention window, or the feature has no history yet). ${message}`;
  }
  if (/Throttl|LimitExceeded|TooManyRequests/i.test(name)) {
    return `${name}: Cost Explorer is throttling requests. Wait a few seconds and retry; avoid repeating wide queries.`;
  }
  if (/UnrecognizedClient|InvalidClientTokenId|SignatureDoesNotMatch|CredentialsProviderError|ExpiredToken/i.test(name + message)) {
    return `AWS credentials were rejected (${name}). Check AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY and AWS_REGION in .env.local. ${message}`;
  }
  return `${name}${op ? ` from ${op}` : ""}: ${message}`;
}
