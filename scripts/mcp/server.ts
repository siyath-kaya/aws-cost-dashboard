import "./bootstrap"; // must stay first: loads .env.local before src/lib/aws.ts reads credentials
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import pkg from "../../package.json";
import { registerBedrockTools } from "./tools/bedrock";
import { registerCostTools } from "./tools/costs";
import { registerOptimizationTools } from "./tools/optimization";
import { registerReportTools } from "./tools/report";

async function main() {
  const server = new McpServer({ name: "aws-cost-dashboard", version: pkg.version });
  registerCostTools(server);
  registerBedrockTools(server);
  registerOptimizationTools(server);
  registerReportTools(server);
  await server.connect(new StdioServerTransport());
  console.error("aws-cost-dashboard MCP server running on stdio"); // stderr only; stdout is the protocol
}

main().catch((err) => {
  console.error("MCP server failed to start:", err);
  process.exit(1);
});
