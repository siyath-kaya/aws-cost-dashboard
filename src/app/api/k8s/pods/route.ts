import { NextRequest, NextResponse } from "next/server";
import { checkAllPods, isSameOrigin } from "@/lib/kubectl";
import { MAX_MONITORS } from "@/lib/k8s";

export const dynamic = "force-dynamic";

// Reports the state, status and age of the pods each monitor selects, using the kubeconfig on this machine.
// One `kubectl get pods -n <namespace> --context <context> -o json` serves all monitors of a namespace and is
// cached for a few seconds; `fresh: true` (the refresh button) skips the cache.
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
  if (!Array.isArray(list) || list.length > MAX_MONITORS) {
    return NextResponse.json({ error: `Send up to ${MAX_MONITORS} monitors` }, { status: 400 });
  }
  const monitors = list.map((m) => ({
    id: String(m?.id ?? ""),
    namespace: String(m?.namespace ?? ""),
    context: String(m?.context ?? ""),
    label: String(m?.label ?? ""),
  }));

  const data = await checkAllPods(monitors, { fresh: body.fresh === true });
  return NextResponse.json({ data });
}
