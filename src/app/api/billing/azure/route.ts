import { NextRequest, NextResponse } from "next/server";
import { fetchAzureBilling } from "@/lib/azure";

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const date = searchParams.get("date") || new Date().toISOString().split("T")[0];

  try {
    const data = await fetchAzureBilling(date);
    return NextResponse.json({
      data: [data],
      lastUpdated: new Date().toISOString(),
      selectedDate: date,
    });
  } catch (error) {
    console.error("Azure billing error:", error);
    return NextResponse.json(
      { error: "Failed to fetch Azure billing data" },
      { status: 500 }
    );
  }
}