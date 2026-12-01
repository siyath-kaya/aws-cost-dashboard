import { NextRequest, NextResponse } from "next/server";
import { fetchGCPBilling } from "@/lib/gcp";

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const date = searchParams.get("date") || new Date().toISOString().split("T")[0];

  try {
    const data = await fetchGCPBilling(date);
    return NextResponse.json({
      data: [data],
      lastUpdated: new Date().toISOString(),
      selectedDate: date,
    });
  } catch (error) {
    console.error("GCP billing error:", error);
    return NextResponse.json(
      { error: "Failed to fetch GCP billing data" },
      { status: 500 }
    );
  }
}