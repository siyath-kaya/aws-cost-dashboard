import { execFile } from "node:child_process";
import { MAX_MONITORS, MonitorInput, MonitorResult, PodMonitor, interpretKubectl, validateMonitorInput } from "./k8s";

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

// kubectl get pods -n <namespace> --context <context> -l <label>
export async function checkPods(monitor: Pick<PodMonitor, "id"> & MonitorInput): Promise<MonitorResult> {
  const checkedAt = new Date().toISOString();
  const problem = validateMonitorInput(monitor);
  if (problem) return { id: monitor.id, state: "error", pods: [], message: problem, checkedAt };

  const out = await runKubectl(["get", "pods", "-n", monitor.namespace, "--context", monitor.context, "-l", monitor.label]);

  if (out.code === "ENOENT") {
    return { id: monitor.id, state: "error", pods: [], message: "kubectl was not found on the PATH of the machine running the dashboard.", checkedAt };
  }
  if (out.timedOut) {
    return { id: monitor.id, state: "error", pods: [], message: `kubectl did not answer within ${TIMEOUT_MS / 1000}s (cluster unreachable?).`, checkedAt };
  }
  if (out.code !== 0) {
    return { id: monitor.id, state: "error", pods: [], message: firstLine(out.stderr) || `kubectl exited with code ${out.code}.`, checkedAt };
  }
  return { id: monitor.id, ...interpretKubectl(out.stdout, out.stderr), checkedAt };
}

export async function checkAllPods(monitors: (Pick<PodMonitor, "id"> & MonitorInput)[]): Promise<MonitorResult[]> {
  return Promise.all(monitors.slice(0, MAX_MONITORS).map(checkPods));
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
