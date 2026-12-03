import { NextRequest, NextResponse } from "next/server";
import { fetchAWSTopServices } from "@/lib/aws";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const date = request.nextUrl.searchParams.get("date") ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: "Provide a valid 'date' (YYYY-MM-DD)" }, { status: 400 });
  }

  try {
    const data = await fetchAWSTopServices(date, 10);
    return NextResponse.json({ data, selectedDate: date, lastUpdated: new Date().toISOString() });
  } catch (error) {
    console.error("AWS top services error:", error);
    return NextResponse.json({ error: "Failed to fetch AWS service costs" }, { status: 500 });
  }
}
