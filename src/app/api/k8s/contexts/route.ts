import { NextRequest, NextResponse } from "next/server";
import { isSameOrigin, listContexts } from "@/lib/kubectl";

export const dynamic = "force-dynamic";

// Context names from the local kubeconfig, so the settings form can suggest them.
export async function GET(request: NextRequest) {
  if (!isSameOrigin(request)) return NextResponse.json({ error: "Cross-origin requests are not allowed" }, { status: 403 });
  return NextResponse.json(await listContexts());
}
