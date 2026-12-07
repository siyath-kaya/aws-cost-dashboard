import { NextRequest, NextResponse } from "next/server";
import { fetchAWSTopServices } from "@/lib/aws";
import { TOP_SERVICES_COUNT } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const date = request.nextUrl.searchParams.get("date") ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "Provide a valid 'date' (YYYY-MM-DD)" }, { status: 400 });
  }

  const days = Number(request.nextUrl.searchParams.get("days") ?? 45);
  if (!Number.isInteger(days) || days < 7 || days > 365) {
    return NextResponse.json({ error: "'days' must be a whole number from 7 to 365" }, { status: 400 });
  }

  try {
    const data = await fetchAWSTopServices(date, days, TOP_SERVICES_COUNT);
    return NextResponse.json({ data, selectedDate: date, lastUpdated: new Date().toISOString() });
  } catch (error) {
    console.error("AWS top services error:", error);
    return NextResponse.json({ error: "Failed to fetch AWS service costs" }, { status: 500 });
  }
}
