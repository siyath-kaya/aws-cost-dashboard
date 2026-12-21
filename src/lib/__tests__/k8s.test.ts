import { describe, expect, it } from "vitest";
import { ageToSeconds, formatAge, formatUptime, interpretPods, matchesSelector, parseSelector, podInfoFromJson, validateMonitorInput } from "../k8s";

const NOW = Date.parse("2026-12-01T12:00:00Z");
const pod = (name: string, labels: Record<string, string>, extra: Record<string, unknown> = {}) => ({
  metadata: { name, labels, creationTimestamp: "2026-12-01T10:02:00Z" }, // 118 minutes before NOW
  spec: { containers: [{ name: "app" }] },
  status: { phase: "Running", containerStatuses: [{ ready: true, restartCount: 0, state: { running: {} } }] },
  ...extra,
});
const monitor = { namespace: "prod", context: "c", label: "app=web" };

describe("parseSelector / matchesSelector", () => {
  const labels = { app: "web", tier: "frontend", env: "prod" };
  const match = (selector: string) => matchesSelector(labels, parseSelector(selector)!);
  it("supports equality, inequality, existence and set selectors", () => {
    expect(match("app=web")).toBe(true);
    expect(match("app==web")).toBe(true);
    expect(match("app=api")).toBe(false);
    expect(match("app!=api")).toBe(true);
    expect(match("app!=web")).toBe(false);
    expect(match("tier")).toBe(true);
    expect(match("nope")).toBe(false);
    expect(match("!nope")).toBe(true);
    expect(match("!tier")).toBe(false);
    expect(match("app in (web,api)")).toBe(true);
    expect(match("app in (api,db)")).toBe(false);
    expect(match("app notin (api,db)")).toBe(true);
    expect(match("app notin (web)")).toBe(false);
  });
  it("needs every comma-separated requirement, commas inside parentheses stay together", () => {
    expect(match("app=web,tier=frontend")).toBe(true);
    expect(match("app=web,tier=backend")).toBe(false);
    expect(match("app in (web,api),env=prod")).toBe(true);
  });
  it("rejects selectors it can't read", () => {
    expect(parseSelector("app = = web")).toBeNull();
    expect(parseSelector("")).toBeNull();
  });
});

describe("formatAge", () => {
  it.each([[45, "45s"], [330, "5m30s"], [7080, "1h58m"], [183600, "2d3h"]])("%s seconds -> %s", (sec, text) => expect(formatAge(sec)).toBe(text));
  it("works with formatUptime", () => expect(formatUptime(formatAge(7080))).toBe("1h 58m"));
});

describe("podInfoFromJson", () => {
  it("reads name, readiness, status, restarts and age", () => {
    const p = pod("web-1", { app: "web" }, { status: { phase: "Running", containerStatuses: [{ ready: true, restartCount: 2 }, { ready: false, restartCount: 1 }] }, spec: { containers: [{}, {}] } });
    expect(podInfoFromJson(p, NOW)).toEqual({ name: "web-1", ready: "1/2", status: "Running", restarts: "3", age: "1h58m" });
  });
  it("shows what kubectl shows for failing and ending pods", () => {
    const crash = pod("a", {}, { status: { phase: "Running", containerStatuses: [{ ready: false, restartCount: 5, state: { waiting: { reason: "CrashLoopBackOff" } } }] } });
    expect(podInfoFromJson(crash, NOW).status).toBe("CrashLoopBackOff");
    const initWaiting = pod("b", {}, { status: { phase: "Pending", initContainerStatuses: [{ state: { waiting: { reason: "ImagePullBackOff" } } }] } });
    expect(podInfoFromJson(initWaiting, NOW).status).toBe("Init:ImagePullBackOff");
    const ending = pod("c", {}, { metadata: { name: "c", deletionTimestamp: "2026-12-01T11:59:00Z", creationTimestamp: "2026-12-01T10:02:00Z" } });
    expect(podInfoFromJson(ending, NOW).status).toBe("Terminating");
    expect(podInfoFromJson(pod("d", {}, { status: { phase: "Pending" } }), NOW).status).toBe("Pending");
  });
});

describe("interpretPods", () => {
  it("keeps only the pods the selector matches", () => {
    const r = interpretPods([pod("web-1", { app: "web" }), pod("api-1", { app: "api" })], monitor, NOW);
    expect(r.state).toBe("up");
    expect(r.pods.map((p) => p.name)).toEqual(["web-1"]);
  });
  it("is down, in kubectl's words, when nothing matches", () => {
    const r = interpretPods([pod("api-1", { app: "api" })], monitor, NOW);
    expect(r.state).toBe("down");
    expect(r.message).toBe("No resources found in prod namespace.");
    expect(interpretPods([], monitor, NOW).state).toBe("down");
  });
  it("is degraded when a matching pod is not running and ready", () => {
    const bad = pod("web-2", { app: "web" }, { status: { phase: "Running", containerStatuses: [{ ready: false, restartCount: 0, state: { waiting: { reason: "CrashLoopBackOff" } } }] } });
    expect(interpretPods([pod("web-1", { app: "web" }), bad], monitor, NOW).state).toBe("degraded");
    const notReady = pod("web-3", { app: "web" }, { status: { phase: "Running", containerStatuses: [{ ready: false, restartCount: 0 }] } });
    expect(interpretPods([notReady], monitor, NOW).state).toBe("degraded");
  });
  it("reports an unreadable selector as an error", () => expect(interpretPods([], { ...monitor, label: "a = = b" }, NOW).state).toBe("error"));
});

describe("validateMonitorInput", () => {
  const ok = { namespace: "production", context: "arn:aws:eks:us-east-1:123456789012:cluster/prod", label: "app=my-service" };
  it("accepts typical values", () => {
    expect(validateMonitorInput(ok)).toBeNull();
    expect(validateMonitorInput({ ...ok, context: "gke_proj_us-central1-a_cluster", label: "app in (a,b),tier!=db" })).toBeNull();
  });
  it("rejects anything that could be read as a flag or break out", () => {
    expect(validateMonitorInput({ ...ok, context: "--kubeconfig=/etc/passwd" })).not.toBeNull();
    expect(validateMonitorInput({ ...ok, label: "-o=json" })).not.toBeNull();
    expect(validateMonitorInput({ ...ok, namespace: "-A" })).not.toBeNull();
    expect(validateMonitorInput({ ...ok, namespace: "Prod_NS" })).not.toBeNull();
    expect(validateMonitorInput({ ...ok, label: "app=x; rm -rf /" })).not.toBeNull();
    expect(validateMonitorInput({ ...ok, context: "ctx\nname" })).not.toBeNull();
  });
});

describe("formatUptime", () => {
  it.each([
    ["118m", "1h 58m"],
    ["45s", "<1m"],
    ["5m30s", "5m"],
    ["5h30m", "5h 30m"],
    ["20h", "20h 0m"],
    ["2d3h", "51h 0m"],
    ["1y2d", "8808h 0m"],
  ])("%s -> %s", (age, text) => expect(formatUptime(age)).toBe(text));
  it("leaves unreadable values alone", () => {
    expect(formatUptime("<unknown>")).toBe("<unknown>");
    expect(ageToSeconds("")).toBeNull();
  });
});
