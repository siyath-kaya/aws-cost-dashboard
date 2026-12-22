import { describe, expect, it } from "vitest";
import { hostOf, interpretStatusLine, parseStatusLine, validateHttpMonitorInput } from "../httpHealth";

describe("parseStatusLine", () => {
  it("reads HTTP/1.1, HTTP/1.0 and HTTP/2 status lines", () => {
    expect(parseStatusLine("HTTP/1.1 200 OK")).toEqual({ version: "1.1", code: 200, reason: "OK" });
    expect(parseStatusLine("HTTP/1.0 503 Service Unavailable\r")).toEqual({ version: "1.0", code: 503, reason: "Service Unavailable" });
    expect(parseStatusLine("HTTP/2 204")).toEqual({ version: "2", code: 204, reason: "" });
  });
  it("rejects anything else", () => {
    expect(parseStatusLine("<html>")).toBeNull();
    expect(parseStatusLine("")).toBeNull();
    expect(parseStatusLine("HTTP/1.1 20 OK")).toBeNull();
  });
});

describe("interpretStatusLine", () => {
  it("is up when the status matches the expected one", () => {
    expect(interpretStatusLine("HTTP/1.1 200 OK", 200)).toEqual({ state: "up", statusLine: "HTTP/1.1 200 OK", code: 200 });
    expect(interpretStatusLine("HTTP/2 204", 204).state).toBe("up");
  });
  it("is degraded when the server answers with another status", () => {
    const r = interpretStatusLine("HTTP/1.1 503 Service Unavailable", 200);
    expect(r.state).toBe("degraded");
    expect(r.message).toBe("Expected 200, got 503.");
    expect(interpretStatusLine("HTTP/1.1 301 Moved Permanently", 200).state).toBe("degraded");
  });
  it("is down when the reply is not an HTTP status line", () => expect(interpretStatusLine("SSH-2.0-OpenSSH", 200).state).toBe("down"));
});

describe("validateHttpMonitorInput", () => {
  const ok = { url: "https://example.com/health?x=1", expectedStatus: 200 };
  it("accepts http and https links", () => {
    expect(validateHttpMonitorInput(ok)).toBeNull();
    expect(validateHttpMonitorInput({ ...ok, url: "http://localhost:3000" })).toBeNull();
  });
  it("rejects other protocols, flags, credentials and junk", () => {
    for (const url of ["file:///etc/passwd", "ftp://example.com", "gopher://x", "--output=/tmp/x", "-I https://x.io", "example.com", "", "https://a b.com", "https://user:pw@example.com"]) {
      expect(validateHttpMonitorInput({ ...ok, url }), url).not.toBeNull();
    }
  });
  it("needs a status from 100 to 599", () => {
    for (const expectedStatus of [99, 600, 200.5, NaN]) expect(validateHttpMonitorInput({ ...ok, expectedStatus })).not.toBeNull();
    expect(validateHttpMonitorInput({ ...ok, expectedStatus: 404 })).toBeNull();
  });
});

describe("hostOf", () => {
  it("returns the host, or the text itself when it is not a link", () => {
    expect(hostOf("https://example.com:8443/a")).toBe("example.com:8443");
    expect(hostOf("nope")).toBe("nope");
  });
});
