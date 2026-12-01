import { NextRequest, NextResponse } from "next/server";
import { fetchAWSBilling } from "@/lib/aws";

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const date = searchParams.get("date") || new Date().toISOString().split("T")[0];

  try {
    const data = await fetchAWSBilling(date);
    return NextResponse.json({
      data,
      lastUpdated: new Date().toISOString(),
      selectedDate: date,
    });
  } catch (error) {
    console.error("AWS billing error:", error);
    return NextResponse.json(
      { error: "Failed to fetch AWS billing data" },
      { status: 500 }
    );
  }
}