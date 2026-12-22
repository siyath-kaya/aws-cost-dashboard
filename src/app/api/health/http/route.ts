import { NextRequest, NextResponse } from "next/server";
import { checkAllHttp } from "@/lib/curl";
import { MAX_HTTP_MONITORS } from "@/lib/httpHealth";
import { isSameOrigin } from "@/lib/kubectl";

export const dynamic = "force-dynamic";

// Runs `curl -sI <weblink>` for each monitor (first line of the response only) and compares the HTTP status
// with the one the monitor expects. Answers are cached for a few seconds; `fresh: true` skips the cache.
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Cross-origin requests are not allowed" }, { status: 403 });
  // Requiring JSON forces a CORS preflight for other sites, which this app never answers.
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return NextResponse.json({ error: "Send application/json" }, { status: 415 });
  }

  let body: { monitors?: unknown; fresh?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const list = body.monitors;
  if (!Array.isArray(list) || list.length > MAX_HTTP_MONITORS) {
    return NextResponse.json({ error: `Send up to ${MAX_HTTP_MONITORS} monitors` }, { status: 400 });
  }
  const monitors = list.map((m) => ({
    id: String(m?.id ?? ""),
    name: String(m?.name ?? ""),
    url: String(m?.url ?? ""),
    expectedStatus: Number(m?.expectedStatus),
  }));

  const data = await checkAllHttp(monitors, { fresh: body.fresh === true });
  return NextResponse.json({ data });
}
