import { GaugeSettings, GaugeLimits, gaugeMax } from "./gaugeSettings";
import { BedrockUsage, PlatformBilling, ServiceCost } from "./types";

export interface ReportInput {
  date: string; // YYYY-MM-DD, the billing day
  billing: PlatformBilling[];
  topServices: ServiceCost[];
  gauges: GaugeSettings;
  bedrockUsage: BedrockUsage | null;
  bedrockError?: string;
}

type RGB = [number, number, number];

// Light-theme versions of the dashboard palette (Tailwind 600s), so the PDF prints well.
const EMERALD: RGB = [5, 150, 105];
const AMBER: RGB = [217, 119, 6];
const RED: RGB = [220, 38, 38];
const INK: RGB = [15, 23, 42];
const MUTED: RGB = [100, 116, 139];
const RULE: RGB = [226, 232, 240];
const ACCENTS: RGB[] = [
  [2, 132, 199],
  [147, 51, 234],
  [13, 148, 136],
  [101, 163, 13],
  [225, 29, 72],
];

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const num = new Intl.NumberFormat("en-US");

const PAGE_MARGIN = 40;

// Totals-row cells: first (label) column left-aligned, the rest right-aligned like the numbers above.
const footRow = (cells: string[]) =>
  cells.map((content, i) => ({ content, styles: { halign: i === 0 ? ("left" as const) : ("right" as const) } }));

// Blend a color toward white (used for the dimmed part of each gauge zone).
const tint = (c: RGB, amount: number): RGB => c.map((v) => Math.round(v + (255 - v) * amount)) as RGB;

// "Over / under the higher limit" wording for a day's cost.
export function limitDifference(cost: number, high: number) {
  const diff = high - cost;
  return {
    diff,
    text: diff >= 0 ? `${usd.format(diff)} below higher limit` : `${usd.format(-diff)} over higher limit`,
    color: diff >= 0 ? EMERALD : RED,
  };
}

export async function createReportPdf(input: ReportInput): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const contentW = pageW - PAGE_MARGIN * 2;
  let y = PAGE_MARGIN;

  const ensure = (height: number) => {
    if (y + height > pageH - PAGE_MARGIN) {
      doc.addPage();
      y = PAGE_MARGIN;
    }
  };
  const text = (s: string, x: number, yy: number, opts: { size?: number; bold?: boolean; color?: RGB; align?: "left" | "right" | "center" } = {}) => {
    doc.setFont("helvetica", opts.bold ? "bold" : "normal");
    doc.setFontSize(opts.size ?? 10);
    doc.setTextColor(...(opts.color ?? INK));
    doc.text(s, x, yy, { align: opts.align ?? "left" });
  };
  const heading = (s: string) => {
    ensure(40);
    text(s, PAGE_MARGIN, y + 12, { size: 14, bold: true });
    y += 18;
    doc.setDrawColor(...RULE);
    doc.line(PAGE_MARGIN, y, pageW - PAGE_MARGIN, y);
    y += 14;
  };
  const lastTableY = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

  // ── Title ───────────────────────────────────────────────────────────────────
  text("Cloud Cost Report", PAGE_MARGIN, y + 18, { size: 22, bold: true });
  text(`Billing date: ${input.date}`, PAGE_MARGIN, y + 36, { size: 11, color: MUTED });
  text(`Generated ${new Date().toLocaleString()}`, pageW - PAGE_MARGIN, y + 36, { size: 9, color: MUTED, align: "right" });
  y += 56;

  // ── Billing summary ─────────────────────────────────────────────────────────
  heading("Billing summary");
  const sum = (k: keyof Omit<PlatformBilling, "platform" | "currency">) => input.billing.reduce((s, r) => s + r[k], 0);
  autoTable(doc, {
    startY: y,
    margin: { left: PAGE_MARGIN, right: PAGE_MARGIN },
    head: [["Platform", "Prev day", "Selected day", "7d avg", "Month (forecast)"]],
    body: input.billing.map((r) => [
      r.platform,
      usd.format(r.previousDayCost),
      usd.format(r.billingDayCost),
      usd.format(r.avgDailyCost7Days),
      usd.format(r.currentMonthCost),
    ]),
    foot: [footRow(["Total", usd.format(sum("previousDayCost")), usd.format(sum("billingDayCost")), usd.format(sum("avgDailyCost7Days")), usd.format(sum("currentMonthCost"))])],
    styles: { fontSize: 9, cellPadding: 5 },
    headStyles: { fillColor: INK },
    footStyles: { fillColor: [241, 245, 249], textColor: INK },
    columnStyles: { 1: { halign: "right" }, 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" } },
  });
  y = lastTableY() + 24;

  // ── Gauges ──────────────────────────────────────────────────────────────────
  heading("Daily cost vs. limits");
  const dayCost = (platform: string) => input.billing.find((r) => r.platform === platform)?.billingDayCost ?? 0;
  const drawGauge = (label: string, value: number, limits: GaugeLimits) => {
    ensure(86);
    const max = gaugeMax(limits);
    const pct = (n: number) => Math.min(1, Math.max(0, n / max));
    const zoneColor = value < limits.low ? EMERALD : value <= limits.high ? AMBER : RED;
    const zoneLabel = value < limits.low ? "Below lower limit" : value <= limits.high ? "Between limits" : "Over higher limit";

    text(label, PAGE_MARGIN, y + 12, { size: 12, bold: true });
    text(zoneLabel, pageW - PAGE_MARGIN, y + 12, { size: 10, bold: true, color: zoneColor, align: "right" });
    const labelW = doc.getTextWidth(zoneLabel);
    text(usd.format(value), pageW - PAGE_MARGIN - labelW - 8, y + 12, { size: 12, bold: true, align: "right" });

    const barY = y + 24;
    const barH = 10;
    const zones: { from: number; to: number; color: RGB }[] = [
      { from: 0, to: pct(limits.low), color: EMERALD },
      { from: pct(limits.low), to: pct(limits.high), color: AMBER },
      { from: pct(limits.high), to: 1, color: RED },
    ];
    const vx = pct(value);
    for (const z of zones) {
      const x0 = PAGE_MARGIN + z.from * contentW;
      const w = (z.to - z.from) * contentW;
      doc.setFillColor(...tint(z.color, 0.75));
      doc.rect(x0, barY, w, barH, "F");
      const solidW = Math.min(w, Math.max(0, PAGE_MARGIN + vx * contentW - x0)); // part up to the value
      if (solidW > 0) {
        doc.setFillColor(...z.color);
        doc.rect(x0, barY, solidW, barH, "F");
      }
    }
    const mx = PAGE_MARGIN + vx * contentW;
    doc.setFillColor(...INK);
    doc.rect(mx - 1, barY - 3, 2, barH + 6, "F");

    const tickY = barY + barH + 11;
    text("$0", PAGE_MARGIN, tickY, { size: 8, color: MUTED });
    text(usd.format(limits.low), PAGE_MARGIN + pct(limits.low) * contentW, tickY, { size: 8, color: MUTED, align: "center" });
    text(usd.format(limits.high), PAGE_MARGIN + pct(limits.high) * contentW, tickY, { size: 8, color: MUTED, align: "center" });
    text(usd.format(max), pageW - PAGE_MARGIN, tickY, { size: 8, color: MUTED, align: "right" });

    const d = limitDifference(value, limits.high);
    text(`Difference to higher limit (${usd.format(limits.high)}):`, PAGE_MARGIN, tickY + 16, { size: 9, color: MUTED });
    text(`${d.diff >= 0 ? "+" : "-"}${usd.format(Math.abs(d.diff))}  (${d.text})`, PAGE_MARGIN + 190, tickY + 16, { size: 9, bold: true, color: d.color });
    y = tickY + 34;
  };
  drawGauge("Infra cost", dayCost("AWS Infra"), input.gauges.infra);
  drawGauge("Bedrock cost", dayCost("AWS Bedrock"), input.gauges.bedrock);
  y += 10;

  // ── Top services with sparklines ────────────────────────────────────────────
  heading(`Top ${input.topServices.length || 15} AWS services (45-day trend)`);
  if (input.topServices.length === 0) {
    text("No service data available.", PAGE_MARGIN, y + 10, { color: MUTED });
    y += 24;
  } else {
    const gap = 12;
    const cardW = (contentW - gap) / 2;
    const cardH = 76;
    input.topServices.forEach((s, i) => {
      const col = i % 2;
      if (col === 0) ensure(cardH + gap);
      const x = PAGE_MARGIN + col * (cardW + gap);
      const color = ACCENTS[i % ACCENTS.length];

      doc.setDrawColor(...RULE);
      doc.roundedRect(x, y, cardW, cardH, 4, 4, "S");
      doc.setFillColor(...color);
      doc.circle(x + 12, y + 14, 3, "F");
      const name = doc.splitTextToSize(s.service, cardW - 90)[0] as string;
      text(name, x + 22, y + 17, { size: 9, bold: true });
      text(usd.format(s.cost), x + cardW - 10, y + 17, { size: 11, bold: true, align: "right" });

      // sparkline: y-axis fits the series' own min/max
      const pts = s.history;
      if (pts.length >= 2) {
        const costs = pts.map((p) => p.cost);
        const min = Math.min(...costs);
        const max = Math.max(...costs);
        const span = max - min || 1;
        const sx = x + 10;
        const sy = y + 28;
        const sw = cardW - 20;
        const sh = cardH - 38;
        const px = (idx: number) => sx + (idx / (pts.length - 1)) * sw;
        const py = (c: number) => (max === min ? sy + sh / 2 : sy + sh - ((c - min) / span) * sh);
        // area
        const area: [number, number][] = [];
        for (let k = 1; k < pts.length; k++) area.push([px(k) - px(k - 1), py(pts[k].cost) - py(pts[k - 1].cost)]);
        area.push([0, sy + sh - py(pts[pts.length - 1].cost)], [px(0) - px(pts.length - 1), 0]);
        doc.setFillColor(...tint(color, 0.85));
        doc.lines(area, px(0), py(pts[0].cost), [1, 1], "F", true);
        // line
        doc.setDrawColor(...color);
        doc.setLineWidth(1.2);
        doc.lines(area.slice(0, pts.length - 1), px(0), py(pts[0].cost), [1, 1], "S", false);
        doc.setLineWidth(0.2);
        doc.setFillColor(...color);
        doc.circle(px(pts.length - 1), py(pts[pts.length - 1].cost), 2, "F");
        text(`${pts[0].date}`, sx, y + cardH - 3, { size: 6.5, color: MUTED });
        text(`low ${usd.format(min)} / high ${usd.format(max)}`, x + cardW / 2, y + cardH - 3, { size: 6.5, color: MUTED, align: "center" });
        text(`${pts[pts.length - 1].date}`, sx + sw, y + cardH - 3, { size: 6.5, color: MUTED, align: "right" });
      }
      if (col === 1 || i === input.topServices.length - 1) y += cardH + gap;
    });
  }
  y += 6;

  // ── Bedrock usage per user ──────────────────────────────────────────────────
  heading("Bedrock usage per user");
  const usage = input.bedrockUsage;
  if (!usage) {
    text(input.bedrockError ?? "Bedrock usage data is not available.", PAGE_MARGIN, y + 10, { color: MUTED });
  } else {
    const mode =
      usage.cost_mode === "ce_calibrated" ? "Calibrated to Cost Explorer" : usage.cost_mode === "mixed" ? "Partly estimated" : "Estimated (list price)";
    text(`${usage.start_date} to ${usage.end_date} (${usage.num_days} day${usage.num_days === 1 ? "" : "s"})  -  ${mode}`, PAGE_MARGIN, y + 8, { size: 9, color: MUTED });
    y += 18;
    const t = usage.summary.totals;
    autoTable(doc, {
      startY: y,
      margin: { left: PAGE_MARGIN, right: PAGE_MARGIN },
      head: [["User", "Access", "Calls", "Input", "Output", "Cache wr.", "Cache rd.", "Cost"]],
      body: usage.summary.by_user.map((u) => [
        u.user, u.access, num.format(u.calls), num.format(u.input_tokens), num.format(u.output_tokens),
        num.format(u.cache_write_tokens), num.format(u.cache_read_tokens), usd.format(u.cost),
      ]),
      foot: [footRow(["Total", "", num.format(t.calls), num.format(t.input_tokens), num.format(t.output_tokens), num.format(t.cache_write_tokens), num.format(t.cache_read_tokens), usd.format(t.cost)])],
      styles: { fontSize: 8, cellPadding: 4 },
      headStyles: { fillColor: INK },
      footStyles: { fillColor: [241, 245, 249], textColor: INK },
      columnStyles: Object.fromEntries([2, 3, 4, 5, 6, 7].map((c) => [c, { halign: "right" as const }])),
    });
    y = lastTableY() + 10;
  }

  // ── Footer page numbers ─────────────────────────────────────────────────────
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    text(`Page ${p} of ${pages}`, pageW / 2, pageH - 20, { size: 8, color: MUTED, align: "center" });
  }

  doc.save(`cloud-cost-report-${input.date}.pdf`);
}
