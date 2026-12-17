import { isValidContext } from "./k8s";
import { runKubectl } from "./kubectl";

// Node-only. The "cluster images" service: lists every container image used by the deployments of a cluster.
// It runs `kubectl get deploy -A --context <context> -o json` for the chosen context (read-only, arguments passed as an array, no
// shell) when asked to, and reduces the output to one row per (namespace, deployment, container, image).

// Used when no context is chosen.
export const CLUSTER_CONTEXT = "kaya-dev";
const TIMEOUT_MS = 60_000;
const MAX_BUFFER = 64 * 1024 * 1024; // `-o json` for a whole cluster is large

export interface ImageRow {
  namespace: string;
  deployment: string;
  container: string;
  image: string;
}

export interface ClusterImagesResult {
  context: string;
  rows: ImageRow[];
  fetchedAt: string;
}

interface DeploymentList {
  items?: {
    metadata?: { namespace?: string; name?: string };
    spec?: { template?: { spec?: { initContainers?: { name?: string; image?: string }[]; containers?: { name?: string; image?: string }[] } } };
  }[];
}

// Port of the original Python script:
//   rows = set()
//   for d in json["items"]:
//       ns, dep = d["metadata"]["namespace"], d["metadata"]["name"]
//       sp = d["spec"]["template"]["spec"]
//       for c in sp.get("initContainers", []) + sp["containers"]: rows.add((ns, dep, c["name"], c["image"]))
//   out = [{"namespace": n, "deployment": d, "container": c, "image": i} for n, d, c, i in sorted(rows)]
// Duplicates are dropped and rows are sorted by namespace, deployment, container, image (plain string
// comparison, like Python). Entries missing a field are skipped rather than failing the whole run.
export function extractImages(list: DeploymentList): ImageRow[] {
  const unique = new Map<string, ImageRow>();
  for (const d of list.items ?? []) {
    const namespace = d.metadata?.namespace;
    const deployment = d.metadata?.name;
    const spec = d.spec?.template?.spec;
    if (!namespace || !deployment || !spec) continue;
    for (const c of [...(spec.initContainers ?? []), ...(spec.containers ?? [])]) {
      if (!c.name || !c.image) continue;
      unique.set(JSON.stringify([namespace, deployment, c.name, c.image]), { namespace, deployment, container: c.name, image: c.image });
    }
  }
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return [...unique.values()].sort(
    (a, b) => cmp(a.namespace, b.namespace) || cmp(a.deployment, b.deployment) || cmp(a.container, b.container) || cmp(a.image, b.image),
  );
}

const firstLine = (s: string) => s.split("\n").find((l) => l.trim())?.trim().slice(0, 300) ?? "";

export async function fetchClusterImages(context: string = CLUSTER_CONTEXT): Promise<ClusterImagesResult> {
  if (!isValidContext(context)) throw new Error("Context name contains characters a kubeconfig context can't have.");
  const out = await runKubectl(["get", "deploy", "-A", "--context", context, "-o", "json"], { timeoutMs: TIMEOUT_MS, maxBuffer: MAX_BUFFER });

  if (out.code === "ENOENT") throw new Error("kubectl was not found on the PATH of the machine running the dashboard.");
  if (out.timedOut) throw new Error(`kubectl did not answer within ${TIMEOUT_MS / 1000}s (cluster unreachable?).`);
  if (out.code !== 0) throw new Error(firstLine(out.stderr) || `kubectl exited with code ${out.code}.`);

  let parsed: DeploymentList;
  try {
    parsed = JSON.parse(out.stdout);
  } catch {
    throw new Error("kubectl returned output that is not valid JSON.");
  }
  return { context, rows: extractImages(parsed), fetchedAt: new Date().toISOString() };
}
