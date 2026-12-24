# AWS Cost Analysis Dashboard

A Next.js dashboard for monitoring daily AWS spend, with light and dark themes. It reads from AWS Cost Explorer, CloudWatch Logs and S3, and has four pages:

- **Dashboard** (`/`, home): radial gauges for the day's infra and Bedrock cost, and a **Pod status** card showing whether the Kubernetes pods you chose are up (see below).
- **Infra Costs** (`/infra`): for a chosen billing day, a summary table for infra (total AWS minus Bedrock) and Bedrock: previous day, selected day, cost so far (the month to date, through the selected day) and projected month. Below it are:
  - two gauges comparing the day's cost to configurable limits;
  - cards for the 15 highest-cost services, each with a daily trend line (45 days by default, adjustable in Settings) (click a card to enlarge it);
  - a bar chart of each service's month-to-date cost against its 4-month average.

  A **Create a report** button exports all of this, plus Bedrock usage per user, as a PDF.
- **Bedrock Usage**: Amazon Bedrock usage per user (calls, tokens, cost) for a date range, with costs calibrated to Cost Explorer actuals.
- **Settings**: the lower and higher cost limits used by the gauges, entered either per day or per month (monthly limits are divided by the number of days in the billed month), the sparkline history length, and the list of Kubernetes pods to monitor, all saved in the browser.

Data loaded on a page stays cached while you move between pages until you refresh it.

## Kubernetes pod monitors

On **Settings**, add resources one at a time with a kubeconfig **context**, a **namespace** and a **label selector** (plus an optional display name). The Dashboard's **Pod status** card then checks each one, using the kubeconfig on the machine running the dashboard. Monitors are answered from one call per context and namespace, not one per monitor:

```bash
kubectl get pods -n <namespace> --context <context> -o json
```

The label selectors (`app=x`, `app in (a,b)`, `!key`, comma-joined, ...) are applied to that list by the dashboard. The answer is cached on the server for 20 seconds (10 for a failure) and shared, so several monitors in a namespace, and several open tabs, cost one kubectl run per interval. The card sends its monitors one request at a time and shows each tile as soon as its answer arrives.

- No pod matching the selector means the resource is **Down** (`No resources found in <namespace> namespace.`).
- Otherwise each pod's status and age are shown, worked out the way kubectl does (CrashLoopBackOff, Init:..., Terminating, ...). **Up** means every pod is `Running` and fully ready; anything else is **Degraded**. If kubectl itself fails (unknown context, unreachable cluster, not installed) the card shows **Unavailable** with kubectl's message.
- It refreshes every minute while the tab is visible (and straight away when you come back to a stale tab). The refresh button skips the cache. The context field suggests the contexts found in your kubeconfig.

`kubectl` must be on the PATH of the machine running `npm run dev`, and its kubeconfig (`KUBECONFIG` or `~/.kube/config`) must have the contexts you use. For EKS this also needs the AWS CLI and credentials available to that process. Only a few read-only commands (`get pods`, `get deploy`, `config get-contexts`) are ever run, with arguments validated and passed without a shell; the API refuses cross-origin requests. Run the dashboard only on a machine you trust (not a shared or public host), since it uses your cluster credentials.

## HTTP health checks

On **Settings**, the **Monitors** card has a toggle between **Kubernetes pods** and **HTTP health check**. In HTTP mode, add web links one at a time (with an optional display name and the HTTP status you expect, 200 by default). The Dashboard's **HTTP health** section, below Pod status, then runs for each link:

```bash
curl -sIL <weblink>
```

`-L` follows redirects, so the output has one header block per hop. The status line of the final response (for example `HTTP/1.1 200 OK`, after any 301/302) is compared with the expected status:

- **Up**: the status matches. **Degraded**: the server answered with a different status (`HTTP/1.1 503 Service Unavailable`). **Down**: no answer (connection refused, DNS failure, timeout, empty reply), with the reason shown. **Unavailable**: curl is not installed.
- curl is started directly, without a shell, so the last `HTTP/` status line is picked in code. Added to the plain command: `--max-time 10`, `--max-redirs 10`, and `--proto =http,https` / `--proto-redir =http,https` so only http(s) links are ever used. Links must start with `http://` or `https://` and may not contain credentials.
- Like the pod card, links are checked one request at a time, each tile updates as its answer arrives, answers are cached on the server for 15 seconds (10 for a failure), and checks run every minute while the tab is visible. The refresh button skips the cache.

`curl` must be on the PATH of the machine running the dashboard (it ships with Windows 10+, macOS and most Linux). The server makes these requests from your machine, so only add links you trust, and run the dashboard only on a machine you trust.

## MCP server (Claude integration)

`scripts/mcp/` is a read-only [MCP](https://modelcontextprotocol.io) server that lets Claude (Claude Code or the Claude desktop app) query this dashboard's AWS cost data, look for savings, and write findings into the PDF report. The dashboard never calls Claude and needs no Anthropic API key: Claude connects to the dashboard, using your own Claude subscription.

**Tools**

| Area | Tools |
|---|---|
| Costs | `get_cost_summary`, `get_cost_breakdown`, `get_cost_trend`, `get_top_movers`, `get_dashboard_snapshot` (the exact figures on the Infra Costs page, for checking numbers against the UI) |
| Bedrock | `get_bedrock_usage` (cost by model / usage type / region, input vs output vs cache cost, top users) |
| Optimization | `get_rightsizing_recommendations`, `get_savings_plan_coverage`, `get_savings_plan_recommendations`, `get_reservation_coverage`, `get_cost_anomalies` |
| Report | `add_finding`, `list_findings`, `update_finding`, `remove_finding`, `set_executive_summary`, `generate_report`, `clear_findings` |

Date arguments are `YYYY-MM-DD` and **`end` is exclusive**; leave both out for the last full month. Responses are summaries (rounded USD, capped lists), and Cost Explorer responses are cached while the server runs.

**Setup**

1. `npm install` (in the same environment Claude Code runs in, e.g. WSL if you use it there).
2. AWS credentials come from `.env.local`, loaded exactly as `next dev` does. No separate configuration.
3. Claude Code picks up the project's `.mcp.json` automatically (approve it when prompted). Or add it by hand:
   ```bash
   claude mcp add aws-cost-dashboard -- npx tsx scripts/mcp/server.ts
   ```
   For the Claude desktop app, add to `claude_desktop_config.json` (use absolute paths):
   ```json
   {
     "mcpServers": {
       "aws-cost-dashboard": {
         "command": "npx",
         "args": ["tsx", "/absolute/path/to/aws-cost-dashboard/scripts/mcp/server.ts"]
       }
     }
   }
   ```
4. Try it with the inspector: `npx @modelcontextprotocol/inspector npx tsx scripts/mcp/server.ts`.

**Running a review.** In Claude Code run `/cost-review` (optionally `/cost-review 2026-11-01 2026-12-01`). Claude gathers the data, records findings, and calls `generate_report`. Then click **Create a report** on the dashboard: the PDF gets a "Cost Optimization Insights" section (executive summary, estimated savings, findings table and a block per finding). Findings are stored in `.mcp-data/findings.json` and a Markdown copy is written to `reports/` (both gitignored). With no findings the report is unchanged.

**IAM policy (read-only)**

```json
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Action": [
      "ce:GetCostAndUsage",
      "ce:GetCostForecast",
      "ce:GetDimensionValues",
      "ce:GetRightsizingRecommendation",
      "ce:GetSavingsPlansCoverage",
      "ce:GetSavingsPlansPurchaseRecommendation",
      "ce:GetReservationCoverage",
      "ce:GetAnomalies"
    ],
    "Resource": "*"
  }]
}
```

`get_bedrock_usage` per-user data also needs the CloudWatch Logs, S3 and IAM read access the Bedrock Usage page already uses; without it the tool still returns the Cost Explorer figures and says the user data is unavailable.

**Cost.** Cost Explorer charges about $0.01 per API request. Each tool makes a handful of requests; repeated identical calls are served from the cache. `npm run test` runs the unit tests (no AWS calls).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.