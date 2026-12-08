---
description: Review AWS costs through the aws-cost-dashboard MCP server and write the findings into the dashboard report
argument-hint: "[start end]  (YYYY-MM-DD, end exclusive; default: last full month)"
---

Run a cost-optimization review using the `aws-cost-dashboard` MCP tools. Period: `$ARGUMENTS` (if empty, use the last full calendar month; the tools default to it when you omit `start` and `end`). `end` is exclusive.

Rules:
- Only use numbers that came back from tool results. Never estimate a saving yourself: when it can't be quantified from tool output, set `estMonthlySavingsUsd` to `null`.
- All tools are read-only. Do not suggest you changed anything in AWS.
- Cost Explorer calls cost about $0.01 each; don't repeat a query you already have.

Steps:
1. Call `clear_findings`.
2. Gather the picture: `get_cost_summary`, `get_cost_breakdown` (group_by SERVICE, then REGION), `get_top_movers`, `get_bedrock_usage`.
3. Gather opportunities: `get_rightsizing_recommendations`, `get_savings_plan_coverage`, `get_savings_plan_recommendations`, `get_reservation_coverage`, `get_cost_anomalies`.
4. Dig in where it matters: for any service above 10% of spend, or growing more than 20% vs the previous period, call `get_cost_trend` (for that service) and `get_cost_breakdown` (group_by USAGE_TYPE with the `service` filter) to find out why.
5. Bedrock checks, from `get_bedrock_usage` (use group_by MODEL and USAGE_TYPE):
   - Model mix: is an expensive model carrying volume that a cheaper one could handle?
   - Prompt caching: are cache read/write costs near zero while input cost is large?
   - Batch inference: could non-real-time work move to batch (compare `batch` vs `input`/`output` cost)?
   - Provisioned throughput vs on-demand: is provisioned cost significant, and is it justified?
   - Cross-region usage: is spend spread across regions without reason?
6. Record each opportunity with `add_finding` (category, summary, evidence quoting the figures, savings or null, confidence, effort, risk, concrete action steps, affected resources).
7. Call `set_executive_summary` (150 words max), then `generate_report` for the same period.
8. Reply with the Markdown file path, the dashboard URL (tell me to click "Create a report" there for the PDF), and the top 3 findings with their estimated monthly savings.
