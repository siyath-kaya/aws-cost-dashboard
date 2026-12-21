import { execFile } from "node:child_process";
import { MAX_MONITORS, MonitorInput, MonitorResult, PodJson, PodMonitor, interpretPods, validateMonitorInput } from "./k8s";

// Node-only. Runs the local `kubectl` with the local kubeconfig (KUBECONFIG, or ~/.kube/config).
// A few fixed read-only commands (pods, contexts, deployments); arguments are passed as an array, never through a shell.

const TIMEOUT_MS = 15_000;

export interface KubectlOutput {
  code: number | string | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export function runKubectl(args: string[], opts: { timeoutMs?: number; maxBuffer?: number } = {}): Promise<KubectlOutput> {
  return new Promise((resolve) => {
    execFile("kubectl", args, { timeout: opts.timeoutMs ?? TIMEOUT_MS, maxBuffer: opts.maxBuffer ?? 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      const e = err as (NodeJS.ErrnoException & { killed?: boolean }) | null;
      resolve({ code: e ? (e.code ?? 1) : 0, stdout: String(stdout), stderr: String(stderr), timedOut: !!e?.killed });
    });
  });
}

const firstLine = (s: string) => s.split("\n").find((l) => l.trim())?.trim().slice(0, 300) ?? "";

// ── Pod checks ───────────────────────────────────────────────────────────────
// Monitors are answered from one `kubectl get pods -n <namespace> --context <context> -o json` per
// (context, namespace), not one kubectl run per monitor: the label selectors are applied locally. The answer
// is kept for a short while and shared, so several monitors in a namespace, and several open tabs, cost one
// kubectl run per interval. Runs that are already in flight are shared too.

const PODS_TTL_MS = 20_000; // how long a namespace's pod list is reused
const PODS_ERROR_TTL_MS = 10_000; // a failure is remembered briefly so an unreachable cluster isn't hammered
const PODS_TIMEOUT_MS = 20_000;
const PODS_MAX_BUFFER = 32 * 1024 * 1024;

type NamespaceAnswer = { ok: true; items: PodJson[] } | { ok: false; message: string };
interface CacheEntry {
  at: number;
  answer?: NamespaceAnswer;
  pending?: Promise<NamespaceAnswer>;
}

// On globalThis so the cache survives hot reloads in `next dev`.
const g = globalThis as unknown as { __podCache?: Map<string, CacheEntry> };
const podCache = (g.__podCache ??= new Map<string, CacheEntry>());

async function runPodList(context: string, namespace: string): Promise<NamespaceAnswer> {
  const out = await runKubectl(["get", "pods", "-n", namespace, "--context", context, "-o", "json"], { timeoutMs: PODS_TIMEOUT_MS, maxBuffer: PODS_MAX_BUFFER });
  if (out.code === "ENOENT") return { ok: false, message: "kubectl was not found on the PATH of the machine running the dashboard." };
  if (out.timedOut) return { ok: false, message: `kubectl did not answer within ${PODS_TIMEOUT_MS / 1000}s (cluster unreachable?).` };
  if (out.code !== 0) return { ok: false, message: firstLine(out.stderr) || `kubectl exited with code ${out.code}.` };
  try {
    const parsed = JSON.parse(out.stdout) as { items?: PodJson[] };
    return { ok: true, items: parsed.items ?? [] };
  } catch {
    return { ok: false, message: "kubectl returned output that is not valid JSON." };
  }
}

export function getNamespacePods(context: string, namespace: string, fresh = false): Promise<NamespaceAnswer> {
  const key = `${context}\n${namespace}`;
  const entry = podCache.get(key);
  if (entry?.pending) return entry.pending; // already being fetched: share it
  if (!fresh && entry?.answer && Date.now() - entry.at < (entry.answer.ok ? PODS_TTL_MS : PODS_ERROR_TTL_MS)) return Promise.resolve(entry.answer);

  const pending = runPodList(context, namespace).then((answer) => {
    podCache.set(key, { at: Date.now(), answer });
    return answer;
  });
  podCache.set(key, { at: entry?.at ?? 0, answer: entry?.answer, pending });
  return pending;
}

// The state of one monitor. `fresh` skips the cache (the dashboard's refresh button).
export async function checkPods(monitor: Pick<PodMonitor, "id"> & MonitorInput, opts: { fresh?: boolean } = {}): Promise<MonitorResult> {
  const checkedAt = new Date().toISOString();
  const problem = validateMonitorInput(monitor);
  if (problem) return { id: monitor.id, state: "error", pods: [], message: problem, checkedAt };

  const answer = await getNamespacePods(monitor.context, monitor.namespace, opts.fresh);
  if (!answer.ok) return { id: monitor.id, state: "error", pods: [], message: answer.message, checkedAt };
  return { id: monitor.id, ...interpretPods(answer.items, monitor), checkedAt };
}

export async function checkAllPods(monitors: (Pick<PodMonitor, "id"> & MonitorInput)[], opts: { fresh?: boolean } = {}): Promise<MonitorResult[]> {
  return Promise.all(monitors.slice(0, MAX_MONITORS).map((m) => checkPods(m, opts)));
}

// Context names in the local kubeconfig, for the settings form's suggestions.
export async function listContexts(): Promise<{ contexts: string[]; error?: string }> {
  const out = await runKubectl(["config", "get-contexts", "-o", "name"]);
  if (out.code === "ENOENT") return { contexts: [], error: "kubectl was not found on the PATH of the machine running the dashboard." };
  if (out.code !== 0) return { contexts: [], error: firstLine(out.stderr) || "Could not read the kubeconfig." };
  return { contexts: out.stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean) };
}

// Browsers always send Origin on cross-site requests; refuse any that isn't this app. (Requests without
// an Origin, such as curl on this machine, are allowed.)
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === request.headers.get("host");
  } catch {
    return false;
  }
}
