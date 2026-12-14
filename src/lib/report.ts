import { GaugeSettings, GaugeLimits, dailyLimits, daysInMonth, gaugeMax } from "./gaugeSettings";
import { Insights, bySavingsDesc, totalSavings } from "./insights";
import { BedrockUsage, DailyCost, MONTHLY_HISTORY_MONTHS, MonthlyComparison, PlatformBilling, ServiceCost } from "./types";

export interface ReportInput {
  date: string; // YYYY-MM-DD, the billing day
  billing: PlatformBilling[];
  topServices: ServiceCost[];
  monthly: MonthlyComparison | null;
  insights?: Insights | null; // findings recorded by Claude via the MCP server; the section is skipped when empty
  gauges: GaugeSettings;
  monthDaily?: DailyCost[]; // daily infra + Bedrock cost, 1st of the month through the billing day (stacked bar chart under the gauges)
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
const CARD_BORDER: RGB = [100, 116, 139]; // slate-500: the service cards' outline, much darker than the hairline rules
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

// jsPDF's built-in Helvetica only has Latin-1; map common typographic characters so AI-written text doesn't turn into garbage.
const pdfSafe = (s: string) =>
  s
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u2192/g, "->")
    .replace(/\u2022/g, "-")
    .replace(/[^\x00-\xFF]/g, "?");
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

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
  if (input.gauges.mode === "monthly") {
    const m = input.gauges.monthly;
    const pair = (l: GaugeLimits) => `${usd.format(l.low)} / ${usd.format(l.high)}`;
    text(
      `Daily limits are the monthly limits (infra ${pair(m.infra)}, Bedrock ${pair(m.bedrock)}) divided by the ${daysInMonth(input.date)} days of the billing month.`,
      PAGE_MARGIN, y + 2, { size: 8, color: MUTED },
    );
    y += 14;
  }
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
  drawGauge("Infra cost", dayCost("AWS Infra"), dailyLimits(input.gauges, "infra", input.date));
  drawGauge("Bedrock cost", dayCost("AWS Bedrock"), dailyLimits(input.gauges, "bedrock", input.date));
  y += 4;

  // ── Daily cost bars (infra + Bedrock stacked) for the whole month, with the combined daily higher limit ──
  if (input.monthDaily && input.monthDaily.length > 0) {
    const [yy, mm] = input.date.split("-").map(Number);
    const nDays = daysInMonth(input.date);
    const limit = dailyLimits(input.gauges, "infra", input.date).high + dailyLimits(input.gauges, "bedrock", input.date).high;
    const byDay = new Map(input.monthDaily.map((d) => [Number(d.date.slice(8, 10)), d]));
    const totalOf = (d: DailyCost) => d.cost + (d.bedrock ?? 0);
    const maxVal = Math.max(limit, ...input.monthDaily.map(totalOf)) * 1.2 || 1; // headroom for the value labels above the bars

    const chartH = 150;
    ensure(chartH + 60);
    text(`Daily cost, ${MONTH_NAMES[mm - 1]} ${yy}`, PAGE_MARGIN, y + 10, { size: 11, bold: true });
    // legend, right-aligned on the title line
    const INFRA_BAR: RGB = [249, 115, 22]; // orange-500
    const BEDROCK: RGB = [16, 185, 129]; // emerald-500
    let lx = pageW - PAGE_MARGIN;
    for (const [label, color] of [["Bedrock", BEDROCK], ["Infra", INFRA_BAR]] as [string, RGB][]) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      const w = doc.getTextWidth(label);
      text(label, lx, y + 9, { size: 8, color: MUTED, align: "right" });
      doc.setFillColor(...color);
      doc.rect(lx - w - 10, y + 3, 7, 7, "F");
      lx -= w + 10 + 12;
    }
    y += 18;
    const left = PAGE_MARGIN + 34; // room for the y-axis labels
    const plotW = pageW - PAGE_MARGIN - left;
    const top = y + 4;
    const base = top + chartH;
    const yOf = (v: number) => base - (v / maxVal) * chartH;

    // gridlines + y labels
    doc.setLineWidth(0.3);
    for (let k = 0; k <= 4; k++) {
      const v = (maxVal / 4) * k;
      doc.setDrawColor(...RULE);
      doc.line(left, yOf(v), left + plotW, yOf(v));
      text(`$${Math.round(v)}`, left - 4, yOf(v) + 2.5, { size: 7, color: MUTED, align: "right" });
    }
    // stacked bars: infra at the bottom, Bedrock on top; the total above is red when over the limit
    const slot = plotW / nDays;
    const barW = Math.max(2, slot * 0.7);
    for (let d = 1; d <= nDays; d++) {
      const day = byDay.get(d);
      const cx = left + (d - 0.5) * slot;
      const total = day ? totalOf(day) : 0;
      if (day && total > 0) {
        const infraTop = yOf(day.cost);
        doc.setFillColor(...INFRA_BAR);
        doc.rect(cx - barW / 2, infraTop, barW, base - infraTop, "F");
        if ((day.bedrock ?? 0) > 0) {
          doc.setFillColor(...BEDROCK);
          doc.rect(cx - barW / 2, yOf(total), barW, infraTop - yOf(total), "F");
        }
        // total above the bar, rotated 60 degrees (reads up and to the right)
        doc.setFont("helvetica", "bold");
        doc.setFontSize(6.5);
        doc.setTextColor(...(total > limit ? RED : INK));
        doc.text(`$${num.format(Math.round(total))}`, cx - 1, yOf(total) - 3, { angle: 60 });
      }
      if (d === 1 || d % 5 === 0 || d === nDays) text(String(d), cx, base + 10, { size: 7, color: MUTED, align: "center" });
    }
    // limit line (dashed)
    doc.setDrawColor(...RED);
    doc.setLineWidth(1);
    doc.setLineDashPattern([4, 3], 0);
    doc.line(left, yOf(limit), left + plotW, yOf(limit));
    doc.setLineDashPattern([], 0);
    doc.setLineWidth(0.2);
    text(`Daily limit (infra + Bedrock) ${usd.format(limit)}`, left + plotW, yOf(limit) - 3, { size: 7, bold: true, color: RED, align: "right" });
    y = base + 22;
  }
  // page break: everything from the top services on starts on a fresh page
  doc.addPage();
  y = PAGE_MARGIN;

  // ── Top services ────────────────────────────────────────────────────────────
  heading(`Top ${input.topServices.length || 15} AWS services (cost on ${input.date})`);
  if (input.topServices.length === 0) {
    text("No service data available.", PAGE_MARGIN, y + 10, { color: MUTED });
    y += 24;
  } else {
    const perRow = 3;
    const gap = 10;
    const cardW = (contentW - gap * (perRow - 1)) / perRow;
    const cardH = 56;
    input.topServices.forEach((s, i) => {
      const col = i % perRow;
      if (col === 0) ensure(cardH + gap);
      const x = PAGE_MARGIN + col * (cardW + gap);
      const color = ACCENTS[i % ACCENTS.length];

      doc.setDrawColor(...CARD_BORDER);
      doc.setLineWidth(0.8);
      doc.roundedRect(x, y, cardW, cardH, 4, 4, "S");
      doc.setLineWidth(0.2); // back to the default hairline for everything else
      doc.setFillColor(...color);
      doc.circle(x + 11, y + 13, 3, "F");

      // name: up to two lines, ellipsised if longer
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      const lines = doc.splitTextToSize(pdfSafe(s.service), cardW - 28) as string[];
      const shown = lines.slice(0, 2);
      if (lines.length > 2) shown[1] = `${shown[1].replace(/\s+\S*$/, "")}...`;
      shown.forEach((line, k) => text(line, x + 20, y + 15 + k * 10, { size: 8, bold: true }));

      text(usd.format(s.cost), x + 10, y + cardH - 9, { size: 12, bold: true });

      // change from the previous day (history ends on the billing day): red when cost went up, green when it went down
      const prev = s.history.length >= 2 ? s.history[s.history.length - 2].cost : null;
      if (prev !== null) {
        const diff = s.cost - prev;
        const flat = Math.abs(diff) < 0.005;
        const pct = prev > 0 && !flat ? ` (${diff >= 0 ? "+" : "-"}${Math.abs((diff / prev) * 100).toFixed(1)}%)` : "";
        const label = `${flat ? "" : diff > 0 ? "+" : "-"}${usd.format(Math.abs(diff))}${pct}`;
        doc.setFont("helvetica", "bold");
        doc.setFontSize(12);
        const costW = doc.getTextWidth(usd.format(s.cost));
        text(label, x + 10 + costW + 8, y + cardH - 9, { size: 8, bold: true, color: flat ? MUTED : diff > 0 ? RED : EMERALD });
      }

      if (col === perRow - 1 || i === input.topServices.length - 1) y += cardH + gap;
    });
  }
  y += 6;

  // ── Month-to-date vs. average ───────────────────────────────────────────────
  heading(`Month-to-date vs. ${MONTHLY_HISTORY_MONTHS}-month average`);
  const monthly = input.monthly;
  if (!monthly) {
    text("Monthly cost history is not available.", PAGE_MARGIN, y + 10, { color: MUTED });
    y += 24;
  } else {
    const [yr, mo, dayOfMonth] = input.date.split("-").map(Number);
    const daysInMonth = new Date(Date.UTC(yr, mo, 0)).getUTCDate();
    const factor = daysInMonth / dayOfMonth;
    const byName = new Map(monthly.services.map((s) => [s.service, s]));
    const rows = [
      monthly.total,
      ...input.topServices.flatMap((s) => {
        const item = byName.get(s.service);
        return item ? [item] : [];
      }),
    ].map((item) => {
      const projected = item.current * factor;
      return { item, projected, diff: projected - item.average, pct: item.average > 0 ? ((projected - item.average) / item.average) * 100 : null };
    });
    const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" });
    const monthHeads = monthly.total.months.map((m) => monthLabel(m.month));
    const signed = (n: number) => `${n >= 0 ? "+" : "-"}${usd.format(Math.abs(n))}`;
    const signedPct = (n: number | null) => (n === null ? "n/a" : `${n >= 0 ? "+" : "-"}${Math.abs(n).toFixed(1)}%`);

    text(
      `Through day ${dayOfMonth} of ${daysInMonth}. Projected = month-to-date x ${daysInMonth} / ${dayOfMonth} (current run rate). ` +
        `Average = mean of the previous ${MONTHLY_HISTORY_MONTHS} full months. Bedrock is excluded.`,
      PAGE_MARGIN, y + 8, { size: 8, color: MUTED },
    );
    y += 16;
    autoTable(doc, {
      startY: y,
      margin: { left: PAGE_MARGIN, right: PAGE_MARGIN },
      head: [["Service", ...monthHeads, "Average", "Current (MTD)", "Projected", "Proj. vs avg", "%"]],
      body: rows.map(({ item, projected, diff, pct }, i) => [
        i === 0 ? "Total (excl. Bedrock)" : item.service,
        ...item.months.map((m) => usd.format(m.cost)),
        usd.format(item.average),
        usd.format(item.current),
        usd.format(projected),
        signed(diff),
        signedPct(pct),
      ]),
      styles: { fontSize: 7, cellPadding: 3 },
      headStyles: { fillColor: INK },
      columnStyles: {
        0: { cellWidth: 92 },
        ...Object.fromEntries(Array.from({ length: monthHeads.length + 5 }, (_, k) => [k + 1, { halign: "right" as const }])),
      },
      didParseCell: (d) => {
        if (d.section === "body" && d.row.index === 0) {
          d.cell.styles.fontStyle = "bold";
          d.cell.styles.fillColor = [241, 245, 249];
        }
        // Colour the difference columns: red when projected is above the average, green when below.
        if (d.section === "body" && d.column.index >= monthHeads.length + 4) {
          const r = rows[d.row.index];
          d.cell.styles.textColor = r.diff > 0 ? RED : EMERALD;
          d.cell.styles.fontStyle = "bold";
        }
      },
    });
    y = lastTableY() + 18;

    // Bars: month-to-date (solid), projected month end (light extension), average (vertical line).
    ensure(40);
    text("Visual comparison (each row has its own scale)", PAGE_MARGIN, y + 8, { size: 9, bold: true });
    const legendY = y + 8;
    const lx = pageW - PAGE_MARGIN;
    doc.setFillColor(...INK);
    doc.rect(lx - 300, legendY - 6, 10, 6, "F");
    text(`${MONTH_NAMES[mo - 1]} so far`, lx - 287, legendY, { size: 7, color: MUTED });
    doc.setFillColor(...tint(INK, 0.75));
    doc.rect(lx - 215, legendY - 6, 10, 6, "F");
    text("projected month end", lx - 202, legendY, { size: 7, color: MUTED });
    doc.setFillColor(...RED);
    doc.rect(lx - 108, legendY - 8, 1.5, 10, "F");
    text(`${MONTHLY_HISTORY_MONTHS}-month average`, lx - 102, legendY, { size: 7, color: MUTED });
    y += 18;

    const nameW = 130;
    const valW = 150;
    const barX = PAGE_MARGIN + nameW + 6;
    const barW = contentW - nameW - valW - 12;
    const rowH = 22;
    rows.forEach(({ item, projected }, i) => {
      ensure(rowH);
      const color = i === 0 ? INK : ACCENTS[(i - 1) % ACCENTS.length];
      const scale = Math.max(item.current, projected, item.average) * 1.1 || 1;
      const w = (n: number) => Math.min(barW, (n / scale) * barW);
      const name = doc.splitTextToSize(i === 0 ? "Total (excl. Bedrock)" : item.service, nameW)[0] as string;
      text(name, PAGE_MARGIN, y + 11, { size: 8, bold: i === 0 });
      doc.setFillColor(...tint(color, 0.75));
      doc.rect(barX, y + 4, w(projected), 9, "F");
      doc.setFillColor(...color);
      doc.rect(barX, y + 4, w(item.current), 9, "F");
      doc.setFillColor(...RED);
      doc.rect(barX + w(item.average) - 0.75, y + 1, 1.5, 15, "F");
      text(`${usd.format(item.current)} / ${usd.format(projected)} / ${usd.format(item.average)}`, pageW - PAGE_MARGIN, y + 11, { size: 7.5, align: "right" });
      y += rowH;
    });
    text("Values: current / projected / average", pageW - PAGE_MARGIN, y + 8, { size: 7, color: MUTED, align: "right" });
    y += 20;
  }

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

  // ── Cost Optimization Insights (written by Claude through the MCP server) ──────
  const insights = input.insights;
  if (insights && insights.findings.length > 0) {
    const findings = [...insights.findings].sort(bySavingsDesc);
    const monthly = totalSavings(findings);
    const LINE = 12;

    // Paragraph that flows across pages; returns nothing, advances y.
    const paragraph = (s: string, x: number, width: number, opts: { size?: number; bold?: boolean; color?: RGB } = {}) => {
      const size = opts.size ?? 9;
      doc.setFont("helvetica", opts.bold ? "bold" : "normal");
      doc.setFontSize(size);
      for (const line of doc.splitTextToSize(pdfSafe(s), width) as string[]) {
        ensure(LINE);
        text(line, x, y + size, { size, bold: opts.bold, color: opts.color });
        y += LINE;
      }
    };

    doc.addPage();
    y = PAGE_MARGIN;
    heading("Cost Optimization Insights");
    if (insights.period) {
      text(`Period reviewed: ${insights.period.start} to ${insights.period.end} (end exclusive)`, PAGE_MARGIN, y + 8, { size: 8, color: MUTED });
      y += 16;
    }
    if (insights.executiveSummary) {
      paragraph(insights.executiveSummary, PAGE_MARGIN, contentW, { size: 10 });
      y += 8;
    }

    // Headline stat
    ensure(64);
    doc.setFillColor(241, 245, 249);
    doc.roundedRect(PAGE_MARGIN, y, contentW, 54, 4, 4, "F");
    text("ESTIMATED SAVINGS", PAGE_MARGIN + 14, y + 17, { size: 8, bold: true, color: MUTED });
    text(`${usd.format(monthly)} / month`, PAGE_MARGIN + 14, y + 40, { size: 20, bold: true, color: EMERALD });
    text(`about ${usd.format(monthly * 12)} / year`, pageW - PAGE_MARGIN - 14, y + 40, { size: 12, bold: true, color: INK, align: "right" });
    text("estimated; unquantified findings are not counted", pageW - PAGE_MARGIN - 14, y + 17, { size: 7.5, color: MUTED, align: "right" });
    y += 70;

    // Findings table
    autoTable(doc, {
      startY: y,
      margin: { left: PAGE_MARGIN, right: PAGE_MARGIN },
      head: [["#", "Finding", "Category", "Est. savings / mo", "Confidence", "Effort"]],
      body: findings.map((f, i) => [
        String(i + 1),
        pdfSafe(f.title),
        f.category.replace("_", " "),
        f.estMonthlySavingsUsd === null ? "not quantified" : usd.format(f.estMonthlySavingsUsd),
        f.confidence,
        f.effort,
      ]),
      styles: { fontSize: 8, cellPadding: 4 },
      headStyles: { fillColor: INK },
      columnStyles: { 0: { cellWidth: 20 }, 3: { halign: "right" } },
    });
    y = lastTableY() + 22;

    // One block per finding
    findings.forEach((f, i) => {
      ensure(70);
      doc.setDrawColor(...RULE);
      doc.line(PAGE_MARGIN, y, pageW - PAGE_MARGIN, y);
      y += 8;
      paragraph(`${i + 1}. ${f.title}`, PAGE_MARGIN, contentW, { size: 11, bold: true });
      paragraph(
        `${f.category.replace("_", " ")}  |  ${f.estMonthlySavingsUsd === null ? "savings not quantified" : `${usd.format(f.estMonthlySavingsUsd)}/month`}  |  confidence ${f.confidence}  |  effort ${f.effort}  |  risk ${f.risk}`,
        PAGE_MARGIN, contentW, { size: 8, color: MUTED },
      );
      y += 3;
      paragraph(f.summary, PAGE_MARGIN, contentW);
      y += 3;
      paragraph(`Evidence: ${f.evidence}`, PAGE_MARGIN, contentW, { size: 8.5, color: MUTED });
      y += 3;
      f.actionSteps.forEach((step, k) => paragraph(`${k + 1}. ${step}`, PAGE_MARGIN + 10, contentW - 10));
      if (f.affectedResources?.length) {
        y += 3;
        paragraph(`Affected resources: ${f.affectedResources.join(", ")}`, PAGE_MARGIN, contentW, { size: 8, color: MUTED });
      }
      y += 10;
    });

    ensure(20);
    text("Insights generated with AI assistance from Cost Explorer data. Verify before acting.", PAGE_MARGIN, y + 8, { size: 8, color: MUTED });
    y += 20;
  }

  // ── Footer page numbers ─────────────────────────────────────────────────────
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    text(`Page ${p} of ${pages}`, pageW / 2, pageH - 20, { size: 8, color: MUTED, align: "center" });
  }

  doc.save(`cloud-cost-report-${input.date}.pdf`);
}
