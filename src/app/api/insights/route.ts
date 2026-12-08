import { NextResponse } from "next/server";
import { clearInsights, readInsights } from "@/lib/findingsStore";

export const dynamic = "force-dynamic";

// Findings Claude recorded through the MCP server. The Insights card shows them all; the report
// button only adds them to the PDF when `includeInReport` is set.
export async function GET() {
  return NextResponse.json({ data: readInsights() });
}

// Removes all stored findings, so the card empties and the next PDF report has no insights section.
export async function DELETE() {
  try {
    return NextResponse.json({ data: clearInsights() });
  } catch (error) {
    console.error("Clearing insights failed:", error);
    return NextResponse.json({ error: "Failed to clear insights" }, { status: 500 });
  }
}
