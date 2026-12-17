// Pod monitors: what to check (namespace + kubeconfig context + label) and how to read kubectl's answer.
// Isomorphic: the settings form validates with the same rules the server enforces before running kubectl.

export interface PodMonitor {
  id: string;
  name: string; // optional display name; empty means "use the label"
  namespace: string;
  context: string; // kubeconfig context name on the machine running the dashboard
  label: string; // label selector, e.g. app=my-service
}

export interface PodInfo {
  name: string;
  ready: string; // "1/1"
  status: string; // "Running", "CrashLoopBackOff", "Pending", ...
  restarts: string;
  age: string; // "118m", "2d3h"
}

// up: every pod Running and ready. degraded: pods exist but something is not healthy.
// down: kubectl found no pods. error: kubectl itself failed (bad context, unreachable cluster, ...).
export type MonitorState = "up" | "degraded" | "down" | "error";

export interface MonitorResult {
  id: string;
  state: MonitorState;
  pods: PodInfo[];
  message?: string;
  checkedAt: string;
}

export const MAX_MONITORS = 20;

// The values go to kubectl as separate arguments (never through a shell), and these patterns also keep
// them from looking like command-line flags: each must start with a letter or digit.
const NAMESPACE_RE = /^[a-z0-9]([-a-z0-9]{0,61}[a-z0-9])?$/;
const CONTEXT_RE = /^[A-Za-z0-9][A-Za-z0-9._:/@+=,-]{0,252}$/; // covers EKS ARNs, gke_proj_zone_name, user@cluster
const LABEL_RE = /^[A-Za-z0-9][A-Za-z0-9._/=!,() -]{0,252}$/; // label selectors: app=x,tier in (a,b)

export interface MonitorInput {
  namespace: string;
  context: string;
  label: string;
}

// Returns a human-readable problem, or null when the input is acceptable.
export const isValidContext = (context: string) => CONTEXT_RE.test(context);

export function validateMonitorInput(m: MonitorInput): string | null {
  if (!NAMESPACE_RE.test(m.namespace)) return "Namespace must be lowercase letters, digits and dashes (e.g. production).";
  if (!CONTEXT_RE.test(m.context)) return "Context name contains characters a kubeconfig context can't have.";
  if (!LABEL_RE.test(m.label)) return "Label must be a label selector such as app=my-service.";
  return null;
}

// Splits the table kubectl prints by the column positions in its header line, so "1 (5m ago)" in the
// RESTARTS column stays in one piece. Returns [] when there is no table (e.g. "No resources found").
export function parsePodTable(stdout: string): PodInfo[] {
  const lines = stdout.split(/\r?\n/).filter((l) => l.trim() !== "");
  const header = lines[0];
  if (!header || !header.startsWith("NAME")) return [];

  const cols = ["NAME", "READY", "STATUS", "RESTARTS", "AGE"].map((c) => ({ c, at: header.indexOf(c) }));
  if (cols.some((c) => c.at < 0)) return [];

  const slice = (line: string, i: number) => line.slice(cols[i].at, i + 1 < cols.length ? cols[i + 1].at : undefined).trim();
  return lines.slice(1).map((line) => ({
    name: slice(line, 0),
    ready: slice(line, 1),
    status: slice(line, 2),
    restarts: slice(line, 3),
    age: slice(line, 4).split(/\s+/)[0] ?? "",
  }));
}

const UNIT_SECONDS: Record<string, number> = { y: 365 * 86400, d: 86400, h: 3600, m: 60, s: 1 };

// kubectl prints ages like "45s", "5m30s", "118m", "5h30m", "3d4h", "2y100d".
export function ageToSeconds(age: string): number | null {
  const parts = [...age.matchAll(/(\d+)([ydhms])/g)];
  if (parts.length === 0) return null;
  return parts.reduce((sum, [, n, unit]) => sum + Number(n) * UNIT_SECONDS[unit], 0);
}

// "118m" -> "1h 58m", "2d3h" -> "51h 0m", "45s" -> "<1m". Falls back to the raw text if it can't be read.
export function formatUptime(age: string): string {
  const seconds = ageToSeconds(age);
  if (seconds === null) return age;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours === 0) return minutes === 0 ? "<1m" : `${minutes}m`;
  return `${hours}h ${minutes}m`;
}

const isHealthy = (p: PodInfo) => {
  const [have, want] = p.ready.split("/");
  return p.status === "Running" && have !== undefined && have === want;
};

// Decides the state from kubectl's output. The "No resources found" message goes to stderr, so both
// streams are checked.
export function interpretKubectl(stdout: string, stderr: string): { state: MonitorState; pods: PodInfo[]; message?: string } {
  const pods = parsePodTable(stdout);
  if (pods.length === 0) {
    const text = `${stdout}\n${stderr}`;
    const none = /No resources found/i.exec(text);
    if (none) return { state: "down", pods: [], message: text.split("\n").find((l) => /No resources found/i.test(l))?.trim() };
    return { state: "error", pods: [], message: "kubectl returned no pod table." };
  }
  return { state: pods.every(isHealthy) ? "up" : "degraded", pods };
}
