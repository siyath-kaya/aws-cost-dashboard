import type { MonitorState } from "./k8s";

// HTTP health checks: what to check (a web link and the status it should answer with) and how to read the
// status line curl prints. Isomorphic: the settings form validates with the same rules the server enforces
// before running curl.

export interface HttpMonitor {
  id: string;
  name: string; // optional display name; empty means "use the host name"
  url: string;
  expectedStatus: number; // the HTTP status that counts as healthy, 200 unless changed
}

// up: the status matches. degraded: the server answered with another status. down: no answer at all
// (refused, timed out, DNS failure, ...). error: the check itself could not run (curl missing, bad input).
export interface HttpResult {
  id: string;
  state: MonitorState;
  statusLine?: string; // the first line of the response, e.g. "HTTP/1.1 200 OK"
  code?: number;
  ms?: number; // how long curl took
  message?: string;
  checkedAt: string;
}

export const MAX_HTTP_MONITORS = 20;
export const DEFAULT_EXPECTED_STATUS = 200;

export interface HttpMonitorInput {
  url: string;
  expectedStatus: number;
}

// The URL goes to curl as a separate argument (never through a shell). Only plain http(s) links are accepted,
// which also keeps the value from looking like a command-line flag or another curl protocol (file://, ftp://, ...).
export function validateHttpMonitorInput(m: HttpMonitorInput): string | null {
  if (!m.url || m.url.length > 2000 || /\s/.test(m.url)) return "Enter a web link such as https://example.com/health.";
  let parsed: URL;
  try {
    parsed = new URL(m.url);
  } catch {
    return "Enter a web link such as https://example.com/health.";
  }
  if (!/^https?:\/\//i.test(m.url) || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) return "The link must start with http:// or https://.";
  if (parsed.username || parsed.password) return "Leave credentials out of the link.";
  if (!Number.isInteger(m.expectedStatus) || m.expectedStatus < 100 || m.expectedStatus > 599) return "The expected status must be a number from 100 to 599.";
  return null;
}

export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

// "HTTP/1.1 200 OK" -> { version: "1.1", code: 200, reason: "OK" }. HTTP/2 and HTTP/3 have no reason phrase.
export function parseStatusLine(line: string): { version: string; code: number; reason: string } | null {
  const m = /^HTTP\/(\d(?:\.\d)?)\s+(\d{3})(?:\s+(.*))?$/i.exec(line.trim());
  return m ? { version: m[1], code: Number(m[2]), reason: (m[3] ?? "").trim() } : null;
}

// The state for the final status line of a response (the last `HTTP/` line of `curl -sIL`).
export function interpretStatusLine(line: string, expectedStatus: number): Pick<HttpResult, "state" | "statusLine" | "code" | "message"> {
  const statusLine = line.trim();
  const parsed = parseStatusLine(statusLine);
  if (!parsed) return { state: "down", statusLine: statusLine.slice(0, 200), message: "The reply was not an HTTP status line." };
  if (parsed.code === expectedStatus) return { state: "up", statusLine, code: parsed.code };
  return { state: "degraded", statusLine, code: parsed.code, message: `Expected ${expectedStatus}, got ${parsed.code}.` };
}
