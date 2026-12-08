import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { DATE_RE } from "../lib/period";
import { describeError, fail } from "../lib/result";

export const dateField = (what: string) => z.string().regex(DATE_RE, "Use YYYY-MM-DD").describe(what);

// start/end shared by most tools. `end` is exclusive, like Cost Explorer.
export const periodShape = {
  start: dateField("Period start, inclusive. Omit both start and end for the last full calendar month.").optional(),
  end: dateField("Period end, EXCLUSIVE (the day after the last day you want).").optional(),
};

interface ToolConfig<S extends z.ZodRawShape> {
  title: string;
  description: string;
  inputSchema: S;
  readOnly?: boolean; // default true: every AWS-facing tool is read-only
  destructive?: boolean; // deletes findings
}

// Registers a tool whose errors always come back as a readable tool error instead of an unhandled throw.
export function defineTool<S extends z.ZodRawShape>(
  server: McpServer,
  name: string,
  config: ToolConfig<S>,
  handler: (args: z.infer<z.ZodObject<S>>) => Promise<CallToolResult>,
) {
  const readOnly = config.readOnly ?? true;
  server.registerTool(
    name,
    {
      title: config.title,
      description: config.description,
      inputSchema: config.inputSchema,
      annotations: { readOnlyHint: readOnly, destructiveHint: config.destructive ?? false, idempotentHint: readOnly, openWorldHint: readOnly },
    },
    (async (args: unknown) => {
      try {
        return await handler(args as z.infer<z.ZodObject<S>>);
      } catch (err) {
        console.error(`[${name}]`, err);
        return fail(describeError(err));
      }
    }) as never,
  );
}
