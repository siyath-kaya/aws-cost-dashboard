import fs from "node:fs";
import path from "node:path";
import { EMPTY_INSIGHTS, Insights } from "./insights";

// Findings live in a JSON file so they survive MCP server restarts and the Next.js app can read them.
// Node-only: used by the MCP server and the /api/insights route, never by client code.

export const dataDir = () => process.env.MCP_DATA_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), ".mcp-data");
const file = () => path.join(dataDir(), "findings.json");

export function readInsights(): Insights {
  try {
    const parsed = JSON.parse(fs.readFileSync(file(), "utf8")) as Partial<Insights>;
    return {
      ...EMPTY_INSIGHTS,
      ...parsed,
      findings: Array.isArray(parsed.findings) ? parsed.findings : [],
    };
  } catch {
    return { ...EMPTY_INSIGHTS, findings: [] };
  }
}

// Empties the store: findings, summary and period. Used by the dashboard button and the MCP clear_findings tool.
export const clearInsights = (): Insights => writeInsights({ ...EMPTY_INSIGHTS, findings: [] });

export function writeInsights(insights: Insights): Insights {
  const next = { ...insights, updatedAt: new Date().toISOString() };
  fs.mkdirSync(dataDir(), { recursive: true });
  const tmp = `${file()}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2));
  fs.renameSync(tmp, file()); // atomic, so a concurrent reader never sees half a file
  return next;
}
