// Must be the FIRST import of server.ts: it runs before any module that reads process.env
// (src/lib/aws.ts builds its Cost Explorer client at import time).
import path from "node:path";
import { loadEnvConfig } from "@next/env";

// With stdio transport stdout carries the MCP protocol, so a stray console.log would corrupt it.
console.log = console.error;
console.info = console.error;
console.debug = console.error;

// Claude may launch the server from any directory.
export const PROJECT_ROOT = path.resolve(__dirname, "../..");
process.chdir(PROJECT_ROOT);

// Same files, same precedence as `next dev` (.env.local etc.), so AWS credentials resolve identically.
loadEnvConfig(PROJECT_ROOT, false, { info: () => {}, error: console.error });
