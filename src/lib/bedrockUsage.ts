import { execFile } from "node:child_process";
import path from "node:path";
import { BedrockUsage } from "./types";

const SCRIPT_PATH = path.join(process.cwd(), "script", "bedrock_usage_terminal.py");
const PYTHON_BIN =
  process.env.PYTHON_BIN || (process.platform === "win32" ? "python" : "python3");
const TIMEOUT_MS = 5 * 60 * 1000;

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// Runs script/bedrock_usage_terminal.py for an inclusive date range and parses its JSON stdout.
// The script reads AWS credentials from the environment (inherited from this process).
export function fetchBedrockUsage(from: string, to: string): Promise<BedrockUsage> {
  const args = [SCRIPT_PATH, "--from", from, "--to", to];
  return new Promise((resolve, reject) => {
    execFile(
      PYTHON_BIN,
      args,
      {
        timeout: TIMEOUT_MS,
        maxBuffer: 64 * 1024 * 1024,
        env: { ...process.env, PYTHONIOENCODING: "utf-8" },
      },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error(`bedrock script failed: ${error.message}\n${stderr}`));
          return;
        }
        try {
          resolve(JSON.parse(stdout) as BedrockUsage);
        } catch {
          reject(new Error(`bedrock script returned invalid JSON\n${stderr}`));
        }
      }
    );
  });
}
