import { beforeEach, describe, expect, it, vi } from "vitest";

type Callback = (err: (Error & { code?: number | string; killed?: boolean }) | null, stdout: string, stderr: string) => void;
const execFile = vi.fn<(cmd: string, args: string[], opts: unknown, cb: Callback) => void>();
vi.mock("node:child_process", () => ({ execFile: (...a: Parameters<typeof execFile>) => execFile(...a) }));

import { checkHttp } from "../curl";

const monitor = { id: "h1", name: "", url: "https://example.com/health", expectedStatus: 200 };
const reply = (err: Parameters<Callback>[0], stdout = "") => execFile.mockImplementationOnce((_c, _a, _o, cb) => cb(err, stdout, ""));
const HEADERS = "HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: 12\r\n\r\n";

beforeEach(() => {
  execFile.mockReset();
  (globalThis as unknown as { __httpCache?: Map<string, unknown> }).__httpCache?.clear();
});

describe("checkHttp", () => {
  it("runs curl -sIL on the link, without a shell, with time and redirect limits and only http(s)", async () => {
    reply(null, HEADERS);
    await checkHttp(monitor);
    const [cmd, args] = execFile.mock.calls[0];
    expect(cmd).toBe("curl");
    expect(args).toEqual(["-sIL", "--max-redirs", "10", "--max-time", "10", "--proto", "=http,https", "--proto-redir", "=http,https", "--url", "https://example.com/health"]);
  });
  it("reports up on the expected status", async () => {
    reply(null, HEADERS);
    const r = await checkHttp(monitor);
    expect(r).toMatchObject({ id: "h1", state: "up", statusLine: "HTTP/1.1 200 OK", code: 200 });
    expect(typeof r.ms).toBe("number");
  });
  it("follows redirects and judges the final response, not the 301/302 in the first line", async () => {
    reply(null, "HTTP/1.1 301 Moved Permanently\r\nLocation: /b\r\n\r\nHTTP/2 302\r\nLocation: /c\r\n\r\nHTTP/2 200\r\n\r\n");
    expect(await checkHttp(monitor)).toMatchObject({ state: "up", statusLine: "HTTP/2 200", code: 200 });
    reply(null, "HTTP/1.1 302 Found\r\n\r\nHTTP/1.1 503 Service Unavailable\r\n\r\n");
    expect(await checkHttp({ ...monitor, url: "https://example.com/r" })).toMatchObject({ state: "degraded", code: 503 });
  });
  it("is degraded on another status and honours a custom expected status", async () => {
    reply(null, "HTTP/1.1 503 Service Unavailable\r\n\r\n");
    expect((await checkHttp(monitor)).state).toBe("degraded");
    reply(null, "HTTP/1.1 404 Not Found\r\n\r\n");
    expect((await checkHttp({ ...monitor, url: "https://example.com/missing", expectedStatus: 404 })).state).toBe("up");
  });
  it("is down, with the reason, when curl gets no answer", async () => {
    reply(Object.assign(new Error("x"), { code: 7 }));
    expect(await checkHttp(monitor)).toMatchObject({ state: "down", message: "Connection refused." });
    reply(Object.assign(new Error("x"), { code: 6 }));
    expect((await checkHttp(monitor, { fresh: true })).message).toMatch(/resolve/);
    reply(Object.assign(new Error("x"), { code: 28 }));
    expect((await checkHttp(monitor, { fresh: true })).message).toMatch(/No answer within 10s/);
    reply(null, "");
    expect((await checkHttp(monitor, { fresh: true })).message).toMatch(/empty reply/);
  });
  it("reports a missing curl as an error", async () => {
    reply(Object.assign(new Error("spawn"), { code: "ENOENT" }));
    const r = await checkHttp(monitor);
    expect(r.state).toBe("error");
    expect(r.message).toMatch(/curl was not found/);
  });
  it("shares one curl run between monitors of the same link and repeat checks, until asked for a fresh one", async () => {
    reply(null, HEADERS);
    reply(null, HEADERS);
    await Promise.all([checkHttp(monitor), checkHttp({ ...monitor, id: "h2", expectedStatus: 204 })]);
    await checkHttp(monitor);
    expect(execFile).toHaveBeenCalledTimes(1);
    await checkHttp(monitor, { fresh: true });
    expect(execFile).toHaveBeenCalledTimes(2);
  });
  it("refuses an unsafe link without running curl", async () => {
    const r = await checkHttp({ ...monitor, url: "file:///etc/passwd" });
    expect(r.state).toBe("error");
    expect(execFile).not.toHaveBeenCalled();
  });
});
