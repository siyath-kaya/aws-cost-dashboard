import { NextResponse } from "next/server";
import { readInsights } from "@/lib/findingsStore";

export const dynamic = "force-dynamic";

// Findings Claude recorded through the MCP server; the report button includes them in the PDF.
export async function GET() {
  const insights = readInsights();
  return NextResponse.json({ data: insights.includeInReport ? insights : null });
}
