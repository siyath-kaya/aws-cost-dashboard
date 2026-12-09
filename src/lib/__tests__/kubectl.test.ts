import { beforeEach, describe, expect, it, vi } from "vitest";

type Callback = (err: (Error & { code?: number | string; killed?: boolean }) | null, stdout: string, stderr: string) => void;
const execFile = vi.fn<(cmd: string, args: string[], opts: unknown, cb: Callback) => void>();
vi.mock("node:child_process", () => ({ execFile: (...a: Parameters<typeof execFile>) => execFile(...a) }));

import { checkPods, isSameOrigin, listContexts } from "../kubectl";

const monitor = { id: "m1", namespace: "prod", context: "my-ctx", label: "app=web" };
const reply = (err: Parameters<Callback>[0], stdout = "", stderr = "") => execFile.mockImplementationOnce((_c, _a, _o, cb) => cb(err, stdout, stderr));

const TABLE = `NAME                READY   STATUS    RESTARTS   AGE
web-7d9f8b6c5-abcde 1/1     Running   0          118m
`;

beforeEach(() => execFile.mockReset());

describe("checkPods", () => {
  it("runs exactly: kubectl get pods -n <ns> --context <ctx> -l <label>", async () => {
    reply(null, TABLE);
    await checkPods(monitor);
    expect(execFile.mock.calls[0][0]).toBe("kubectl");
    expect(execFile.mock.calls[0][1]).toEqual(["get", "pods", "-n", "prod", "--context", "my-ctx", "-l", "app=web"]);
  });
  it("reports up with status and age", async () => {
    reply(null, TABLE);
    const r = await checkPods(monitor);
    expect(r.state).toBe("up");
    expect(r.pods[0]).toMatchObject({ status: "Running", age: "118m" });
  });
  it("reports down on 'No resources found' (stderr, exit 0)", async () => {
    reply(null, "", "No resources found in prod namespace.\n");
    const r = await checkPods(monitor);
    expect(r.state).toBe("down");
    expect(r.message).toContain("No resources found in prod namespace");
  });
  it("explains a missing kubectl, a timeout and a kubectl failure", async () => {
    reply(Object.assign(new Error("spawn"), { code: "ENOENT" }));
    expect((await checkPods(monitor)).message).toMatch(/not found on the PATH/);
    reply(Object.assign(new Error("t"), { code: 1, killed: true }));
    expect((await checkPods(monitor)).message).toMatch(/did not answer/);
    reply(Object.assign(new Error("x"), { code: 1 }), "", 'error: context "my-ctx" does not exist\n');
    const r = await checkPods(monitor);
    expect(r.state).toBe("error");
    expect(r.message).toBe('error: context "my-ctx" does not exist');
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
