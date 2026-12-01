import { NextRequest, NextResponse } from "next/server";
import { DATE_RE, fetchBedrockUsage } from "@/lib/bedrockUsage";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";

  if (!DATE_RE.test(from) || !DATE_RE.test(to) || from > to) {
    return NextResponse.json(
      { error: "Provide valid 'from' and 'to' dates (YYYY-MM-DD) with from <= to" },
      { status: 400 }
    );
  }

  try {
    const data = await fetchBedrockUsage(from, to);
    return NextResponse.json({ data, lastUpdated: new Date().toISOString() });
  } catch (error) {
    console.error("Bedrock usage error:", error);
    return NextResponse.json(
      { error: "Failed to fetch Bedrock usage data" },
      { status: 500 }
    );
  }
}
