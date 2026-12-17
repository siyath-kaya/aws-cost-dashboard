import { NextRequest, NextResponse } from "next/server";
import { fetchClusterImages } from "@/lib/clusterImagesService";
import { isSameOrigin } from "@/lib/kubectl";

export const dynamic = "force-dynamic";

// Manual trigger: runs `kubectl get deploy -A --context <context> -o json` (context from the request body) with the kubeconfig on this machine
// and returns the container images per deployment. POST only, so nothing runs by merely visiting a URL.
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Cross-origin requests are not allowed" }, { status: 403 });
  // Requiring JSON forces a CORS preflight for other sites, which this app never answers.
  if (!request.headers.get("content-type")?.includes("application/json")) {
    return NextResponse.json({ error: "Send application/json" }, { status: 415 });
  }

  let body: { context?: unknown } = {};
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const context = typeof body.context === "string" && body.context ? body.context : undefined;

  try {
    return NextResponse.json({ data: await fetchClusterImages(context) });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not read the cluster." }, { status: 502 });
  }
}
