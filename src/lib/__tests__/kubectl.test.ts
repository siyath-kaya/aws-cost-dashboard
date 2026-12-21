import { beforeEach, describe, expect, it, vi } from "vitest";

type Callback = (err: (Error & { code?: number | string; killed?: boolean }) | null, stdout: string, stderr: string) => void;
const execFile = vi.fn<(cmd: string, args: string[], opts: unknown, cb: Callback) => void>();
vi.mock("node:child_process", () => ({ execFile: (...a: Parameters<typeof execFile>) => execFile(...a) }));

import { checkPods, isSameOrigin, listContexts } from "../kubectl";

const monitor = { id: "m1", namespace: "prod", context: "my-ctx", label: "app=web" };
const reply = (err: Parameters<Callback>[0], stdout = "", stderr = "") => execFile.mockImplementationOnce((_c, _a, _o, cb) => cb(err, stdout, stderr));

const podsJson = (...pods: { name: string; app: string; ready?: boolean }[]) =>
  JSON.stringify({
    items: pods.map((p) => ({
      metadata: { name: p.name, labels: { app: p.app }, creationTimestamp: new Date(Date.now() - 118 * 60_000).toISOString() },
      spec: { containers: [{ name: "c" }] },
      status: { phase: "Running", containerStatuses: [{ ready: p.ready ?? true, restartCount: 0 }] },
    })),
  });

beforeEach(() => {
  execFile.mockReset();
  (globalThis as unknown as { __podCache?: Map<string, unknown> }).__podCache?.clear();
});

describe("checkPods", () => {
  it("runs one kubectl get pods -n <ns> --context <ctx> -o json for the namespace (the label is applied locally)", async () => {
    reply(null, podsJson({ name: "web-1", app: "web" }));
    await checkPods(monitor);
    expect(execFile.mock.calls[0][0]).toBe("kubectl");
    expect(execFile.mock.calls[0][1]).toEqual(["get", "pods", "-n", "prod", "--context", "my-ctx", "-o", "json"]);
  });
  it("reports up with status and age for the pods the label selects", async () => {
    reply(null, podsJson({ name: "web-1", app: "web" }, { name: "api-1", app: "api" }));
    const r = await checkPods(monitor);
    expect(r.state).toBe("up");
    expect(r.pods).toHaveLength(1);
    expect(r.pods[0]).toMatchObject({ name: "web-1", status: "Running", age: "1h58m" });
  });
  it("reports degraded when a selected pod is not ready", async () => {
    reply(null, podsJson({ name: "web-1", app: "web", ready: false }));
    expect((await checkPods(monitor)).state).toBe("degraded");
  });
  it("reports down when no pod matches the label", async () => {
    reply(null, podsJson({ name: "api-1", app: "api" }));
    const r = await checkPods(monitor);
    expect(r.state).toBe("down");
    expect(r.message).toBe("No resources found in prod namespace.");
  });
  it("answers several monitors of a namespace, and repeat checks, from a single kubectl run", async () => {
    reply(null, podsJson({ name: "web-1", app: "web" }, { name: "api-1", app: "api" }));
    const [web, api] = await Promise.all([checkPods(monitor), checkPods({ ...monitor, id: "m2", label: "app=api" })]);
    expect(web.pods[0].name).toBe("web-1");
    expect(api.pods[0].name).toBe("api-1");
    await checkPods(monitor); // within the cache window
    expect(execFile).toHaveBeenCalledTimes(1);
  });
  it("uses a separate run per namespace and per context", async () => {
    reply(null, podsJson({ name: "web-1", app: "web" }));
    reply(null, podsJson({ name: "web-1", app: "web" }));
    reply(null, podsJson({ name: "web-1", app: "web" }));
    await checkPods(monitor);
    await checkPods({ ...monitor, namespace: "staging" });
    await checkPods({ ...monitor, context: "other" });
    expect(execFile).toHaveBeenCalledTimes(3);
  });
  it("skips the cache when asked for a fresh check", async () => {
    reply(null, podsJson({ name: "web-1", app: "web" }));
    reply(null, podsJson({ name: "web-1", app: "web" }));
    await checkPods(monitor);
    await checkPods(monitor, { fresh: true });
    expect(execFile).toHaveBeenCalledTimes(2);
  });
  it("explains a missing kubectl, a timeout, a kubectl failure and bad output", async () => {
    reply(Object.assign(new Error("spawn"), { code: "ENOENT" }));
    expect((await checkPods(monitor)).message).toMatch(/not found on the PATH/);
    reply(Object.assign(new Error("t"), { code: 1, killed: true }));
    expect((await checkPods(monitor, { fresh: true })).message).toMatch(/did not answer/);
    reply(Object.assign(new Error("x"), { code: 1 }), "", 'error: context "my-ctx" does not exist\n');
    const r = await checkPods(monitor, { fresh: true });
    expect(r.state).toBe("error");
    expect(r.message).toBe('error: context "my-ctx" does not exist');
    reply(null, "not json");
    expect((await checkPods(monitor, { fresh: true })).message).toMatch(/not valid JSON/);
  });
  it("refuses unsafe input without running kubectl", async () => {
    const r = await checkPods({ ...monitor, context: "--kubeconfig=/etc/passwd" });
    expect(r.state).toBe("error");
    expect(execFile).not.toHaveBeenCalled();
  });
});

describe("listContexts", () => {
  it("returns one name per line", async () => {
    reply(null, "dev\r\nprod\n\n");
    expect((await listContexts()).contexts).toEqual(["dev", "prod"]);
  });
});

describe("isSameOrigin", () => {
  const req = (origin: string | null) => new Request("http://localhost:3000/api/k8s/pods", { headers: { host: "localhost:3000", ...(origin ? { origin } : {}) } });
  it("allows this app and header-less callers, rejects other sites", () => {
    expect(isSameOrigin(req("http://localhost:3000"))).toBe(true);
    expect(isSameOrigin(req(null))).toBe(true);
    expect(isSameOrigin(req("https://evil.example"))).toBe(false);
  });
});
