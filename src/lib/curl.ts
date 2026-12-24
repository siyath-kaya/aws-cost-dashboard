import { execFile } from "node:child_process";
import { HttpMonitor, HttpResult, MAX_HTTP_MONITORS, interpretStatusLine, validateHttpMonitorInput } from "./httpHealth";

// Node-only. HTTP health checks with the local `curl`, the equivalent of:
//
//   curl -sIL <weblink>
//
// -L follows redirects, so the output holds one header block per hop. The status line of the final block
// (e.g. "HTTP/1.1 200 OK", after any 301/302) is compared with the status the monitor expects. curl runs
// without a shell and takes the link as a separate argument, so nothing is interpolated into a command line.
// Added to the plain command: a time limit (--max-time), a redirect limit (--max-redirs), and --proto /
// --proto-redir so only http and https are ever used.

const TIMEOUT_S = 10;
const TTL_MS = 15_000; // how long an answer for a link is reused (shared by monitors and tabs)
const ERROR_TTL_MS = 10_000;

interface CurlOutput {
  code: number | string | null;
  stdout: string;
  ms: number;
}

function runCurl(url: string): Promise<CurlOutput> {
  const started = Date.now();
  return new Promise((resolve) => {
    execFile(
      "curl",
      ["-sIL", "--max-redirs", "10", "--max-time", String(TIMEOUT_S), "--proto", "=http,https", "--proto-redir", "=http,https", "--url", url],
      { timeout: (TIMEOUT_S + 5) * 1000, maxBuffer: 1024 * 1024, windowsHide: true },
      (err, stdout) => {
        const e = err as (NodeJS.ErrnoException & { killed?: boolean }) | null;
        resolve({ code: e ? (e.killed ? 28 : (e.code ?? 1)) : 0, stdout: String(stdout), ms: Date.now() - started });
      },
    );
  });
}

// What curl's exit codes mean, for the ones a health check runs into.
function explainExit(code: number | string | null): string {
  switch (code) {
    case 6: return "Could not resolve the host name.";
    case 7: return "Connection refused.";
    case 28: return `No answer within ${TIMEOUT_S}s.`;
    case 35: case 51: case 58: case 60: return "TLS/certificate error.";
    case 52: return "The server sent an empty reply.";
    case 56: return "The connection was reset.";
    default: return `curl failed (exit code ${code}).`;
  }
}

type RawAnswer = { kind: "line"; line: string; ms: number } | { kind: "none"; message: string; ms: number } | { kind: "missing" };
interface CacheEntry {
  at: number;
  answer?: RawAnswer;
  pending?: Promise<RawAnswer>;
}

// On globalThis so the cache survives hot reloads in `next dev`.
const g = globalThis as unknown as { __httpCache?: Map<string, CacheEntry> };
const httpCache = (g.__httpCache ??= new Map<string, CacheEntry>());

// With -L the output has a header block per redirect hop; the last status line is the final response.
export function finalStatusLine(stdout: string): string | undefined {
  const lines = stdout.split(/\r?\n/).map((l) => l.trim()).filter((l) => /^HTTP\//i.test(l));
  return lines[lines.length - 1];
}

async function fetchFinalLine(url: string): Promise<RawAnswer> {
  const out = await runCurl(url);
  if (out.code === "ENOENT") return { kind: "missing" };
  const line = finalStatusLine(out.stdout);
  if (out.code !== 0 && !line) return { kind: "none", message: explainExit(out.code), ms: out.ms };
  if (!line) return { kind: "none", message: "The server sent an empty reply.", ms: out.ms };
  return { kind: "line", line, ms: out.ms };
}

function getAnswer(url: string, fresh: boolean): Promise<RawAnswer> {
  const entry = httpCache.get(url);
  if (entry?.pending) return entry.pending;
  if (!fresh && entry?.answer && Date.now() - entry.at < (entry.answer.kind === "line" ? TTL_MS : ERROR_TTL_MS)) return Promise.resolve(entry.answer);
  const pending = fetchFinalLine(url).then((answer) => {
    httpCache.set(url, { at: Date.now(), answer });
    return answer;
  });
  httpCache.set(url, { at: entry?.at ?? 0, answer: entry?.answer, pending });
  return pending;
}

// The state of one monitor. `fresh` skips the cache (the dashboard's refresh button).
export async function checkHttp(monitor: HttpMonitor, opts: { fresh?: boolean } = {}): Promise<HttpResult> {
  const checkedAt = new Date().toISOString();
  const problem = validateHttpMonitorInput(monitor);
  if (problem) return { id: monitor.id, state: "error", message: problem, checkedAt };

  const answer = await getAnswer(monitor.url, opts.fresh === true);
  if (answer.kind === "missing") return { id: monitor.id, state: "error", message: "curl was not found on the PATH of the machine running the dashboard.", checkedAt };
  if (answer.kind === "none") return { id: monitor.id, state: "down", message: answer.message, ms: answer.ms, checkedAt };
  return { id: monitor.id, ...interpretStatusLine(answer.line, monitor.expectedStatus), ms: answer.ms, checkedAt };
}

export async function checkAllHttp(monitors: HttpMonitor[], opts: { fresh?: boolean } = {}): Promise<HttpResult[]> {
  return Promise.all(monitors.slice(0, MAX_HTTP_MONITORS).map((m) => checkHttp(m, opts)));
}
