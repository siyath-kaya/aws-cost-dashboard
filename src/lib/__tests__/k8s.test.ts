import { describe, expect, it } from "vitest";
import { ageToSeconds, formatUptime, interpretKubectl, parsePodTable, validateMonitorInput } from "../k8s";

const TABLE = `NAME                         READY   STATUS    RESTARTS   AGE
web-7d9f8b6c5-abcde          1/1     Running   0          118m
web-7d9f8b6c5-fghij          1/1     Running   2 (5m ago) 2d3h
`;

describe("parsePodTable", () => {
  it("reads status and age per pod", () => {
    const pods = parsePodTable(TABLE);
    expect(pods).toHaveLength(2);
    expect(pods[0]).toEqual({ name: "web-7d9f8b6c5-abcde", ready: "1/1", status: "Running", restarts: "0", age: "118m" });
    expect(pods[1]).toMatchObject({ restarts: "2 (5m ago)", age: "2d3h" });
  });
  it("returns [] when there is no table", () => {
    expect(parsePodTable("")).toEqual([]);
    expect(parsePodTable("No resources found in prod namespace.")).toEqual([]);
  });
  it("handles Windows line endings", () => expect(parsePodTable(TABLE.replace(/\n/g, "\r\n"))).toHaveLength(2));
});

describe("interpretKubectl", () => {
  it("is down when kubectl says no resources were found (it prints this on stderr)", () => {
    const r = interpretKubectl("", "No resources found in prod namespace.\n");
    expect(r.state).toBe("down");
    expect(r.message).toBe("No resources found in prod namespace.");
  });
  it("is up when every pod is Running and ready", () => expect(interpretKubectl(TABLE, "").state).toBe("up"));
  it("is degraded when a pod is not healthy", () => {
    const bad = TABLE.replace("Running   2 (5m ago)", "CrashLoopBackOff   2 (5m ago)");
    expect(interpretKubectl(bad, "").state).toBe("degraded");
    const notReady = TABLE.replace("1/1     Running   0 ", "0/1     Running   0 ");
    expect(interpretKubectl(notReady, "").state).toBe("degraded");
  });
  it("is an error when the output is something else", () => expect(interpretKubectl("garbage", "").state).toBe("error"));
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
