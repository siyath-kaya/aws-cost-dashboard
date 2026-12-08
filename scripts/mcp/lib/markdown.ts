import { Finding, Insights, bySavingsDesc, totalSavings } from "../../../src/lib/insights";

const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Plain-text copy of the insights, saved next to the PDF flow so the review can be read or shared without the dashboard.
export function insightsToMarkdown(i: Insights): string {
  const findings = [...i.findings].sort(bySavingsDesc);
  const total = totalSavings(findings);
  const block = (f: Finding, n: number) =>
    [
      `### ${n}. ${f.title}`,
      `*${f.category}* | savings: ${f.estMonthlySavingsUsd === null ? "not quantified" : `${usd(f.estMonthlySavingsUsd)}/month`} | confidence: ${f.confidence} | effort: ${f.effort} | risk: ${f.risk}`,
      "",
      f.summary,
      "",
      `**Evidence:** ${f.evidence}`,
      "",
      ...f.actionSteps.map((s, k) => `${k + 1}. ${s}`),
      ...(f.affectedResources?.length ? ["", `**Affected resources:** ${f.affectedResources.join(", ")}`] : []),
    ].join("\n");
  return [
    "# Cost Optimization Insights",
    i.period ? `Period reviewed: ${i.period.start} to ${i.period.end} (end exclusive)` : "",
    "",
    i.executiveSummary ?? "",
    "",
    `**Estimated monthly savings: ${usd(total)}** (about ${usd(total * 12)}/year, estimated)`,
    "",
    "## Findings",
    ...findings.map(block),
    "",
    "_Insights generated with AI assistance from Cost Explorer data. Verify before acting._",
    "",
  ].join("\n");
}
