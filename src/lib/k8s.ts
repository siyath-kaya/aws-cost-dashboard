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

// ── Label selectors ─────────────────────────────────────────────────────────────
// One `kubectl get pods -o json` per namespace serves every monitor in it, so the monitors' label selectors
// are applied here instead of by kubectl (-l). Supports what kubectl does: key=value, key==value, key!=value,
// key, !key, key in (a,b), key notin (a,b), joined with commas.

type Requirement = { key: string; op: "eq" | "neq" | "in" | "notin" | "exists" | "absent"; values: string[] };

// Splits on commas that are not inside parentheses.
function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of text) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      parts.push(current);
      current = "";
    } else current += ch;
  }
  parts.push(current);
  return parts.map((p) => p.trim()).filter(Boolean);
}

export function parseSelector(selector: string): Requirement[] | null {
  const out: Requirement[] = [];
  for (const part of splitTopLevel(selector)) {
    let m: RegExpExecArray | null;
    if ((m = /^([^\s!=()]+)\s+(in|notin)\s*\(([^)]*)\)$/.exec(part))) {
      out.push({ key: m[1], op: m[2] as "in" | "notin", values: m[3].split(",").map((v) => v.trim()).filter(Boolean) });
    } else if ((m = /^([^\s!=()]+)\s*(==|=|!=)\s*([^\s!=()]*)$/.exec(part))) {
      out.push({ key: m[1], op: m[2] === "!=" ? "neq" : "eq", values: [m[3]] });
    } else if ((m = /^!\s*([^\s!=()]+)$/.exec(part))) {
      out.push({ key: m[1], op: "absent", values: [] });
    } else if ((m = /^([^\s!=()]+)$/.exec(part))) {
      out.push({ key: m[1], op: "exists", values: [] });
    } else return null;
  }
  return out.length > 0 ? out : null;
}

export function matchesSelector(labels: Record<string, string> | undefined, requirements: Requirement[]): boolean {
  const l = labels ?? {};
  return requirements.every((r) => {
    const has = Object.prototype.hasOwnProperty.call(l, r.key);
    switch (r.op) {
      case "eq": return has && l[r.key] === r.values[0];
      case "neq": return !has || l[r.key] !== r.values[0];
      case "in": return has && r.values.includes(l[r.key]);
      case "notin": return !has || !r.values.includes(l[r.key]);
      case "exists": return has;
      case "absent": return !has;
    }
  });
}

// ── Reading `kubectl get pods -o json` ──────────────────────────────────────────

export interface PodJson {
  metadata?: { name?: string; labels?: Record<string, string>; creationTimestamp?: string; deletionTimestamp?: string };
  spec?: { containers?: unknown[] };
  status?: {
    phase?: string;
    reason?: string;
    initContainerStatuses?: ContainerStatusJson[];
    containerStatuses?: ContainerStatusJson[];
  };
}
interface ContainerStatusJson {
  ready?: boolean;
  restartCount?: number;
  state?: { running?: object; waiting?: { reason?: string }; terminated?: { reason?: string; exitCode?: number; signal?: number } };
}

// "118m", "2d3h", "45s": the same shapes kubectl prints, which formatUptime/ageToSeconds read.
export function formatAge(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d${h}h`;
  if (h > 0) return `${h}h${m}m`;
  if (m > 0) return `${m}m${s % 60}s`;
  return `${s}s`;
}

// The STATUS column the way kubectl works it out (pkg/printers): the pod phase, overridden by a failing
// init container or container, and by Terminating when the pod is being deleted.
function podStatus(p: PodJson): string {
  let reason = p.status?.reason || p.status?.phase || "Unknown";
  const init = p.status?.initContainerStatuses ?? [];
  let initializing = false;
  init.forEach((c, i) => {
    if (initializing) return;
    const t = c.state?.terminated;
    if (t && t.exitCode === 0) return;
    initializing = true;
    if (t) reason = `Init:${t.reason || (t.signal ? `Signal:${t.signal}` : `ExitCode:${t.exitCode}`)}`;
    else if (c.state?.waiting?.reason && c.state.waiting.reason !== "PodInitializing") reason = `Init:${c.state.waiting.reason}`;
    else reason = `Init:${i}/${init.length}`;
  });
  if (!initializing) {
    for (const c of [...(p.status?.containerStatuses ?? [])].reverse()) {
      if (c.state?.waiting?.reason) reason = c.state.waiting.reason;
      else if (c.state?.terminated?.reason) reason = c.state.terminated.reason;
      else if (c.state?.terminated) reason = c.state.terminated.signal ? `Signal:${c.state.terminated.signal}` : `ExitCode:${c.state.terminated.exitCode}`;
    }
  }
  if (p.metadata?.deletionTimestamp) reason = p.status?.reason === "NodeLost" ? "Unknown" : "Terminating";
  return reason;
}

export function podInfoFromJson(p: PodJson, now: number = Date.now()): PodInfo {
  const statuses = p.status?.containerStatuses ?? [];
  const total = p.spec?.containers?.length ?? statuses.length;
  const created = p.metadata?.creationTimestamp ? Date.parse(p.metadata.creationTimestamp) : NaN;
  return {
    name: p.metadata?.name ?? "",
    ready: `${statuses.filter((c) => c.ready).length}/${total}`,
    status: podStatus(p),
    restarts: String(statuses.reduce((n, c) => n + (c.restartCount ?? 0), 0)),
    age: Number.isNaN(created) ? "" : formatAge((now - created) / 1000),
  };
}

// The result for one monitor, from the pods of its whole namespace: keep the pods its selector matches.
// No match is "down" (the same wording kubectl uses for an empty answer).
export function interpretPods(items: PodJson[], monitor: MonitorInput, now: number = Date.now()): { state: MonitorState; pods: PodInfo[]; message?: string } {
  const requirements = parseSelector(monitor.label);
  if (!requirements) return { state: "error", pods: [], message: "Label must be a label selector such as app=my-service." };
  const pods = items.filter((p) => matchesSelector(p.metadata?.labels, requirements)).map((p) => podInfoFromJson(p, now));
  if (pods.length === 0) return { state: "down", pods: [], message: `No resources found in ${monitor.namespace} namespace.` };
  return { state: pods.every(isHealthy) ? "up" : "degraded", pods };
}
