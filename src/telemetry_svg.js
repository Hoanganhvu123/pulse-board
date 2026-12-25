/**
 * PulseBoard v1.0.0 — Subtractive SVG Telemetry Renderers.
 *
 * Pure string-returning SVG generators with strict XML escaping, crisp tabular figures,
 * zero chartjunk, and responsive viewBox geometry (safe on 1440px Desktop & 390px Mobile).
 */

export function escapeXml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmtUsd(value) {
  const num = Number(value) || 0;
  return num >= 1 ? `$${num.toFixed(2)}` : `$${num.toFixed(3)}`;
}

function truncateLabel(text, maxLen = 19) {
  const str = String(text || "");
  if (str.length <= maxLen) return str;
  return `${str.slice(0, maxLen - 1)}…`;
}

/**
 * 1. Spend-by-Model Horizontal Bar Chart (Subtractive Grammar: direct labels, zero grid clutter).
 */
export function renderSpendByModelSvg(spendByModel, { circuitState = "OK" } = {}) {
  const items = Array.isArray(spendByModel) ? spendByModel.slice(0, 6) : [];
  const width = 420;
  const rowHeight = 32;
  const padTop = 10;
  const padBottom = 10;
  const height = Math.max(164, padTop + items.length * rowHeight + padBottom);

  if (!items.length) {
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 164" role="img" aria-label="Spend by model chart empty" class="telemetry-svg">`,
      `<rect x="0" y="0" width="${width}" height="164" fill="#FFFFFF" />`,
      `<text x="${width / 2}" y="86" text-anchor="middle" fill="#71717A" font-size="12" font-family="system-ui, sans-serif">No runs recorded yet</text>`,
      `</svg>`,
    ].join("");
  }

  const labelWidth = 128;
  const valueColWidth = 96;
  const barX = labelWidth + 8;
  const maxBarWidth = width - barX - valueColWidth - 8;
  const maxCost = Math.max(...items.map((item) => Number(item.costUsd) || 0), 0.0001);

  const primaryBarFill =
    circuitState === "HALT" ? "#DC2626" : circuitState === "WARN" ? "#D97706" : "#09090B";

  const rowsSvg = items
    .map((item, idx) => {
      const y = padTop + idx * rowHeight;
      const cost = Math.max(0, Number(item.costUsd) || 0);
      const ratio = cost / maxCost;
      const barW = cost === 0 ? 4 : Math.max(8, Math.round(ratio * maxBarWidth));
      const fill = idx === 0 && cost > 0 ? primaryBarFill : cost === 0 ? "#D4D4D8" : "#52525B";
      const label = escapeXml(truncateLabel(item.model, 18));
      const valueText = escapeXml(
        cost === 0 ? "$0.00 · free" : `${fmtUsd(cost)} · ${Math.round(item.sharePct)}%`
      );

      return [
        `<g transform="translate(0, ${y})">`,
        `<text x="${labelWidth}" y="17" text-anchor="end" fill="#09090B" font-size="11.5" font-weight="${idx === 0 ? "600" : "500"}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${label}</text>`,
        `<rect x="${barX}" y="6" width="${maxBarWidth}" height="14" rx="3" fill="#F4F4F5" />`,
        `<rect x="${barX}" y="6" width="${barW}" height="14" rx="3" fill="${fill}" />`,
        `<text x="${width - 4}" y="17" text-anchor="end" fill="#27272A" font-size="11" font-variant-numeric="tabular-nums" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${valueText}</text>`,
        `</g>`,
      ].join("");
    })
    .join("");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Spend by model horizontal bar chart" class="telemetry-svg">`,
    `<line x1="${barX}" y1="${padTop}" x2="${barX}" y2="${height - padBottom}" stroke="#E4E4E7" stroke-width="1" />`,
    rowsSvg,
    `</svg>`,
  ].join("");
}

/**
 * 2. Latency Sparkline with P95 threshold line and status-colored run nodes.
 */
export function renderLatencySparklineSvg(latencySeries, { p95LatencyMs = 0, avgLatencyMs = 0 } = {}) {
  const points = Array.isArray(latencySeries) ? latencySeries : [];
  const width = 420;
  const height = 164;
  const padLeft = 14;
  const padRight = 14;
  const padTop = 26;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  if (!points.length) {
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Latency sparkline empty" class="telemetry-svg">`,
      `<rect x="0" y="0" width="${width}" height="${height}" fill="#FFFFFF" />`,
      `<text x="${width / 2}" y="86" text-anchor="middle" fill="#71717A" font-size="12" font-family="system-ui, sans-serif">No latency samples yet</text>`,
      `</svg>`,
    ].join("");
  }

  const values = points.map((p) => Math.max(0, Number(p.latencyMs) || 0));
  const maxVal = Math.max(...values, p95LatencyMs, 100);
  const yCeiling = Math.ceil((maxVal * 1.12) / 50) * 50;

  const coords = points.map((pt, idx) => {
    const x =
      points.length === 1
        ? padLeft + plotW / 2
        : padLeft + (idx / (points.length - 1)) * plotW;
    const val = Math.max(0, Number(pt.latencyMs) || 0);
    const y = padTop + plotH - (val / yCeiling) * plotH;
    return {
      x: Math.round(x * 10) / 10,
      y: Math.round(y * 10) / 10,
      val,
      status: pt.status || "pass",
      model: pt.model || "",
    };
  });

  const linePath = coords.map((c, idx) => `${idx === 0 ? "M" : "L"}${c.x},${c.y}`).join(" ");
  const baselineY = padTop + plotH;
  const areaPath =
    coords.length > 1
      ? `${linePath} L${coords[coords.length - 1].x},${baselineY} L${coords[0].x},${baselineY} Z`
      : "";

  const p95Y = Math.round((padTop + plotH - (Math.min(p95LatencyMs, yCeiling) / yCeiling) * plotH) * 10) / 10;

  const statusColor = (status) => {
    if (status === "fail") return "#DC2626";
    if (status === "warn") return "#D97706";
    return "#059669";
  };

  const dotsSvg = coords
    .map(
      (c) =>
        `<circle cx="${c.x}" cy="${c.y}" r="3.6" fill="${statusColor(c.status)}" stroke="#FFFFFF" stroke-width="1.5"><title>${escapeXml(`${c.model}: ${c.val} ms (${c.status})`)}</title></circle>`
    )
    .join("");

  const minVal = Math.min(...values);
  const latestVal = values[values.length - 1];

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Agent latency sparkline" class="telemetry-svg">`,
    `<line x1="${padLeft}" y1="${baselineY}" x2="${width - padRight}" y2="${baselineY}" stroke="#E4E4E7" stroke-width="1" />`,
    p95LatencyMs > 0
      ? `<line x1="${padLeft}" y1="${p95Y}" x2="${width - padRight}" y2="${p95Y}" stroke="#D97706" stroke-width="1" stroke-dasharray="4 3" />`
      : "",
    p95LatencyMs > 0
      ? `<text x="${width - padRight}" y="${Math.max(14, p95Y - 5)}" text-anchor="end" fill="#B45309" font-size="10.5" font-weight="600" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">P95 ${escapeXml(p95LatencyMs)} ms</text>`
      : "",
    areaPath ? `<path d="${areaPath}" fill="#09090B" fill-opacity="0.045" />` : "",
    `<path d="${linePath}" fill="none" stroke="#09090B" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" />`,
    dotsSvg,
    `<text x="${padLeft}" y="${height - 8}" fill="#71717A" font-size="10.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">MIN ${escapeXml(minVal)}ms</text>`,
    `<text x="${width / 2}" y="${height - 8}" text-anchor="middle" fill="#52525B" font-size="10.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">AVG ${escapeXml(avgLatencyMs)}ms</text>`,
    `<text x="${width - padRight}" y="${height - 8}" text-anchor="end" fill="#09090B" font-size="10.5" font-weight="600" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">LAST ${escapeXml(latestVal)}ms</text>`,
    `</svg>`,
  ].join("");
}

/**
 * 3. Pass Rate Segmented Ring Chart (Pass / Warn / Fail proportions with central KPI).
 */
export function renderPassRateRingSvg(metrics) {
  const total = Math.max(0, Number(metrics?.totalRuns) || 0);
  const pass = Math.max(0, Number(metrics?.passCount) || 0);
  const warn = Math.max(0, Number(metrics?.warnCount) || 0);
  const fail = Math.max(0, Number(metrics?.failCount) || 0);
  const passRatePct = total > 0 ? Math.round((pass / total) * 1000) / 10 : 0;

  const width = 320;
  const height = 164;
  const cx = 82;
  const cy = 82;
  const r = 52;
  const strokeWidth = 12;
  const circumference = 2 * Math.PI * r;

  const segments = [];
  if (total > 0) {
    const parts = [
      { count: pass, color: "#059669" },
      { count: warn, color: "#D97706" },
      { count: fail, color: "#DC2626" },
    ];
    let offset = 0;
    for (const part of parts) {
      if (part.count <= 0) continue;
      const segLen = (part.count / total) * circumference;
      segments.push(
        `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${part.color}" stroke-width="${strokeWidth}" stroke-dasharray="${segLen.toFixed(2)} ${(circumference - segLen).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 ${cx} ${cy})" />`
      );
      offset += segLen;
    }
  }

  const legendX = 166;
  const legendRows = [
    { label: "PASS", count: pass, color: "#059669", y: 56 },
    { label: "WARN", count: warn, color: "#D97706", y: 86 },
    { label: "FAIL", count: fail, color: "#DC2626", y: 116 },
  ]
    .map((row) => {
      const pct = total > 0 ? Math.round((row.count / total) * 100) : 0;
      return [
        `<rect x="${legendX}" y="${row.y - 9}" width="8" height="8" rx="2" fill="${row.color}" />`,
        `<text x="${legendX + 15}" y="${row.y - 1}" fill="#09090B" font-size="11.5" font-weight="600" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${row.label}</text>`,
        `<text x="${width - 10}" y="${row.y - 1}" text-anchor="end" fill="#52525B" font-size="11.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${escapeXml(row.count)} (${escapeXml(pct)}%)</text>`,
      ].join("");
    })
    .join("");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Pass rate ring chart ${escapeXml(passRatePct)} percent" class="telemetry-svg">`,
    `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#F4F4F5" stroke-width="${strokeWidth}" />`,
    segments.join(""),
    `<text x="${cx}" y="${cy + 3}" text-anchor="middle" fill="#09090B" font-size="22" font-weight="700" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${escapeXml(passRatePct.toFixed(0))}%</text>`,
    `<text x="${cx}" y="${cy + 19}" text-anchor="middle" fill="#71717A" font-size="9.5" font-weight="600" letter-spacing="0.06em" font-family="system-ui, sans-serif">PASS RATE</text>`,
    legendRows,
    `</svg>`,
  ].join("");
}
