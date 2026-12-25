/**
 * PulseBoard v1.0.0 — Pure Domain Logic (Agent Run Ledger, Spend Cap Circuit-Breaker,
 * Telemetry Aggregation, CSV/JSON Export, Canonical Web Crypto HMAC-SHA256).
 *
 * Zero external dependencies; runs identically in Node ESM tests and modern browsers.
 */

export const DEFAULT_DAILY_CAP_USD = 2.5;
export const WARN_THRESHOLD_RATIO = 0.8;
export const HALT_THRESHOLD_RATIO = 1.0;

export const MODEL_CATALOG = Object.freeze([
  {
    id: "claude-3.7-sonnet",
    provider: "Anthropic",
    inputPer1M: 3.0,
    outputPer1M: 15.0,
    typicalLatencyMs: [780, 1650],
  },
  {
    id: "gpt-4.1",
    provider: "OpenAI",
    inputPer1M: 2.0,
    outputPer1M: 8.0,
    typicalLatencyMs: [640, 1480],
  },
  {
    id: "gemini-2.5-pro",
    provider: "Google",
    inputPer1M: 1.25,
    outputPer1M: 10.0,
    typicalLatencyMs: [590, 1320],
  },
  {
    id: "deepseek-r1",
    provider: "DeepSeek",
    inputPer1M: 0.55,
    outputPer1M: 2.19,
    typicalLatencyMs: [920, 2150],
  },
  {
    id: "gpt-4.1-mini",
    provider: "OpenAI",
    inputPer1M: 0.4,
    outputPer1M: 1.6,
    typicalLatencyMs: [280, 690],
  },
  {
    id: "pyforge-local",
    provider: "PyForge Local",
    inputPer1M: 0.0,
    outputPer1M: 0.0,
    typicalLatencyMs: [28, 95],
  },
]);

const MODEL_MAP = new Map(MODEL_CATALOG.map((item) => [item.id, item]));

const SIM_PROFILES = Object.freeze([
  {
    agent_name: "incident-triage-agent",
    model: "claude-3.7-sonnet",
    tokens_in: 24800,
    tokens_out: 8900,
    latency_ms: 1240,
    status: "pass",
    task_summary: "Correlated p99 spike to connection pool exhaustion in worker-east",
  },
  {
    agent_name: "pr-security-auditor",
    model: "gpt-4.1",
    tokens_in: 32500,
    tokens_out: 11200,
    latency_ms: 1080,
    status: "pass",
    task_summary: "Verified parameterized SQL guards across 7 migration handlers",
  },
  {
    agent_name: "billing-reconciler",
    model: "gemini-2.5-pro",
    tokens_in: 28400,
    tokens_out: 9600,
    latency_ms: 1390,
    status: "warn",
    task_summary: "Detected 2 unbilled metering rows; queued retry webhook",
  },
  {
    agent_name: "rag-contract-checker",
    model: "claude-3.7-sonnet",
    tokens_in: 41200,
    tokens_out: 14500,
    latency_ms: 1710,
    status: "pass",
    task_summary: "Cross-checked SLA penalty clause against Q4 MSA baseline",
  },
  {
    agent_name: "schema-drift-watcher",
    model: "deepseek-r1",
    tokens_in: 36000,
    tokens_out: 16400,
    latency_ms: 1940,
    status: "fail",
    task_summary: "Blocked unsafe DROP COLUMN diff on production ledger table",
  },
  {
    agent_name: "support-classifier",
    model: "gpt-4.1-mini",
    tokens_in: 19600,
    tokens_out: 4800,
    latency_ms: 410,
    status: "pass",
    task_summary: "Routed 38 ticket summaries into P1/P2 escalation queues",
  },
]);

export function roundUsd(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 10000) / 10000;
}

export function estimateRunCostUsd(modelId, tokensIn, tokensOut) {
  const spec = MODEL_MAP.get(modelId) || MODEL_CATALOG[0];
  const safeIn = Math.max(0, Number(tokensIn) || 0);
  const safeOut = Math.max(0, Number(tokensOut) || 0);
  const cost = (safeIn / 1_000_000) * spec.inputPer1M + (safeOut / 1_000_000) * spec.outputPer1M;
  return roundUsd(cost);
}

export function createSeedRuns() {
  const baseTs = Date.parse("2026-12-25T08:15:00.000Z");
  const seeds = [
    {
      id: "run_pb_1001",
      agent_name: "incident-triage-agent",
      model: "claude-3.7-sonnet",
      tokens_in: 28400,
      tokens_out: 11200,
      cost_usd: 0.2532,
      latency_ms: 1180,
      status: "pass",
      trace_id: "tr_88a1f02c",
      task_summary: "Triaged Redis timeout cascade and drafted mitigation patch",
      created_at: new Date(baseTs + 0 * 600_000).toISOString(),
    },
    {
      id: "run_pb_1002",
      agent_name: "pr-security-auditor",
      model: "gpt-4.1",
      tokens_in: 34200,
      tokens_out: 13800,
      cost_usd: 0.1788,
      latency_ms: 940,
      status: "pass",
      trace_id: "tr_88a1f19e",
      task_summary: "Audited JWT rotation and HMAC header verification paths",
      created_at: new Date(baseTs + 1 * 600_000).toISOString(),
    },
    {
      id: "run_pb_1003",
      agent_name: "rag-contract-checker",
      model: "claude-3.7-sonnet",
      tokens_in: 36500,
      tokens_out: 14100,
      cost_usd: 0.321,
      latency_ms: 1520,
      status: "pass",
      trace_id: "tr_88a1f31a",
      task_summary: "Extracted indemnity limits across 14 vendor addenda",
      created_at: new Date(baseTs + 2 * 600_000).toISOString(),
    },
    {
      id: "run_pb_1004",
      agent_name: "billing-reconciler",
      model: "gemini-2.5-pro",
      tokens_in: 31000,
      tokens_out: 12400,
      cost_usd: 0.1628,
      latency_ms: 1120,
      status: "warn",
      trace_id: "tr_88a1f47d",
      task_summary: "Flagged 3.4% token metering variance on batch worker #4",
      created_at: new Date(baseTs + 3 * 600_000).toISOString(),
    },
    {
      id: "run_pb_1005",
      agent_name: "schema-drift-watcher",
      model: "deepseek-r1",
      tokens_in: 42000,
      tokens_out: 18500,
      cost_usd: 0.0636,
      latency_ms: 1840,
      status: "fail",
      trace_id: "tr_88a1f62b",
      task_summary: "Rejected non-nullable column migration missing backfill default",
      created_at: new Date(baseTs + 4 * 600_000).toISOString(),
    },
    {
      id: "run_pb_1006",
      agent_name: "support-classifier",
      model: "gpt-4.1-mini",
      tokens_in: 29800,
      tokens_out: 8200,
      cost_usd: 0.025,
      latency_ms: 360,
      status: "pass",
      trace_id: "tr_88a1f79f",
      task_summary: "Classified 52 inbound webhook support tickets with 98% precision",
      created_at: new Date(baseTs + 5 * 600_000).toISOString(),
    },
    {
      id: "run_pb_1007",
      agent_name: "release-notes-drafter",
      model: "gpt-4.1",
      tokens_in: 38900,
      tokens_out: 16200,
      cost_usd: 0.2074,
      latency_ms: 1030,
      status: "pass",
      trace_id: "tr_88a1f94c",
      task_summary: "Compiled changelog from 29 merged commits and test artifacts",
      created_at: new Date(baseTs + 6 * 600_000).toISOString(),
    },
    {
      id: "run_pb_1008",
      agent_name: "eval-rubric-judge",
      model: "claude-3.7-sonnet",
      tokens_in: 35200,
      tokens_out: 15800,
      cost_usd: 0.3426,
      latency_ms: 1390,
      status: "pass",
      trace_id: "tr_88a1fb08",
      task_summary: "Graded 24 prompt regressions against grounding rubric v3",
      created_at: new Date(baseTs + 7 * 600_000).toISOString(),
    },
    {
      id: "run_pb_1009",
      agent_name: "canary-health-probe",
      model: "gemini-2.5-pro",
      tokens_in: 24500,
      tokens_out: 10900,
      cost_usd: 0.1396,
      latency_ms: 810,
      status: "pass",
      trace_id: "tr_88a1fc60",
      task_summary: "Verified zero-downtime blue/green failover telemetry",
      created_at: new Date(baseTs + 8 * 600_000).toISOString(),
    },
    {
      id: "run_pb_1010",
      agent_name: "local-policy-guard",
      model: "pyforge-local",
      tokens_in: 9400,
      tokens_out: 3100,
      cost_usd: 0.0,
      latency_ms: 54,
      status: "pass",
      trace_id: "tr_88a1fdd1",
      task_summary: "Validated local PII redaction filter with zero external spend",
      created_at: new Date(baseTs + 9 * 600_000).toISOString(),
    },
  ];
  // Return newest-first so ledger renders latest activity at the top
  return seeds.reverse().map((r) => ({ ...r }));
}

export function normalizeRunRecord(raw) {
  if (!raw || typeof raw !== "object") return null;
  let parsedPayload = {};
  if (typeof raw.payload_json === "string" && raw.payload_json.trim()) {
    try {
      const obj = JSON.parse(raw.payload_json);
      if (obj && typeof obj === "object") parsedPayload = obj;
    } catch {
      parsedPayload = {};
    }
  } else if (raw.payload_json && typeof raw.payload_json === "object") {
    parsedPayload = raw.payload_json;
  }

  const statusRaw = String(raw.status || parsedPayload.status || "pass").toLowerCase();
  const status = statusRaw === "warn" || statusRaw === "fail" ? statusRaw : "pass";

  return {
    id: String(raw.id || parsedPayload.id || `run_${Date.now()}`),
    agent_name: String(raw.agent_name || parsedPayload.agent_name || "unnamed-agent"),
    model: String(raw.model || parsedPayload.model || "gpt-4.1-mini"),
    tokens_in: Math.max(0, Math.round(Number(raw.tokens_in ?? parsedPayload.tokens_in ?? 0) || 0)),
    tokens_out: Math.max(0, Math.round(Number(raw.tokens_out ?? parsedPayload.tokens_out ?? 0) || 0)),
    cost_usd: roundUsd(raw.cost_usd ?? parsedPayload.cost_usd ?? 0),
    latency_ms: Math.max(0, Math.round(Number(raw.latency_ms ?? parsedPayload.latency_ms ?? 0) || 0)),
    status,
    trace_id: String(raw.trace_id || parsedPayload.trace_id || "tr_local"),
    task_summary: String(raw.task_summary || parsedPayload.task_summary || "Agent execution completed"),
    created_at: String(raw.created_at || parsedPayload.created_at || new Date().toISOString()),
  };
}

export function serializeRunForPyForge(run) {
  const norm = normalizeRunRecord(run);
  return {
    id: norm.id,
    agent_name: norm.agent_name,
    model: norm.model,
    cost_usd: norm.cost_usd,
    status: norm.status,
    payload_json: JSON.stringify({
      tokens_in: norm.tokens_in,
      tokens_out: norm.tokens_out,
      latency_ms: norm.latency_ms,
      trace_id: norm.trace_id,
      task_summary: norm.task_summary,
      created_at: norm.created_at,
    }),
  };
}

/**
 * Evaluate the Daily Spend Cap Circuit-Breaker state.
 * States:
 *   - "OK":   utilization < warnThreshold (default 0.80)
 *   - "WARN": warnThreshold <= utilization < 1.0
 *   - "HALT": utilization >= 1.0 (or capUsd <= 0)
 */
export function evaluateSpendCap(runs, dailyCapUsd = DEFAULT_DAILY_CAP_USD, options = {}) {
  const warnRatio = Number.isFinite(options.warnThreshold)
    ? options.warnThreshold
    : WARN_THRESHOLD_RATIO;
  const haltRatio = Number.isFinite(options.haltThreshold)
    ? options.haltThreshold
    : HALT_THRESHOLD_RATIO;

  const capUsd = Number.isFinite(Number(dailyCapUsd)) ? Math.max(0, roundUsd(dailyCapUsd)) : DEFAULT_DAILY_CAP_USD;
  const list = Array.isArray(runs) ? runs : [];
  const totalSpendUsd = roundUsd(
    list.reduce((sum, item) => sum + Math.max(0, Number(item?.cost_usd) || 0), 0)
  );

  const ratio = capUsd <= 0 ? (totalSpendUsd > 0 ? Infinity : 1) : totalSpendUsd / capUsd;
  const utilizationPct = Number.isFinite(ratio) ? Math.round(ratio * 1000) / 10 : 100;
  const remainingUsd = roundUsd(Math.max(0, capUsd - totalSpendUsd));

  let state = "OK";
  if (capUsd <= 0 || ratio >= haltRatio) {
    state = "HALT";
  } else if (ratio >= warnRatio) {
    state = "WARN";
  }

  return {
    state,
    blocked: state === "HALT",
    totalSpendUsd,
    capUsd,
    remainingUsd,
    ratio: Number.isFinite(ratio) ? Math.round(ratio * 10000) / 10000 : 1,
    utilizationPct,
    barPct: Math.min(100, Math.max(0, utilizationPct)),
    warnThresholdPct: Math.round(warnRatio * 100),
  };
}

/**
 * Check whether a new simulated run may execute under the Spend Cap Circuit-Breaker.
 * Paid runs (`projectedCostUsd > 0`) are strictly blocked once HALT is tripped;
 * zero-cost local runs (`pyforge-local`) remain permitted.
 */
export function canExecuteRun(runs, dailyCapUsd, projectedCostUsd = 0.01) {
  const circuit = evaluateSpendCap(runs, dailyCapUsd);
  const cost = Math.max(0, roundUsd(projectedCostUsd));

  if (circuit.blocked && cost > 0) {
    return {
      allowed: false,
      reason: "HALT_ACTIVE",
      message: `Circuit-Breaker HALTED at $${circuit.totalSpendUsd.toFixed(4)} / $${circuit.capUsd.toFixed(2)} (${circuit.utilizationPct.toFixed(1)}%). Raise Daily Spend Cap or Reset Ledger to execute paid runs.`,
      circuit,
    };
  }

  return {
    allowed: true,
    reason: cost === 0 && circuit.blocked ? "FREE_MODEL_BYPASS" : "OK",
    message:
      cost === 0 && circuit.blocked
        ? "Zero-cost local model permitted while paid circuit-breaker is HALTED."
        : "Run permitted within active spend cap.",
    circuit,
  };
}

export function createSimulatedRun({ sequence = 1, model = null, nowIso = null } = {}) {
  const idx = Math.abs(Math.floor(Number(sequence) || 0)) % SIM_PROFILES.length;
  const base = SIM_PROFILES[idx];
  const chosenModel = model && MODEL_MAP.has(model) ? model : base.model;
  const spec = MODEL_MAP.get(chosenModel) || MODEL_CATALOG[0];

  // Deterministic yet lively variance based on sequence
  const factor = 0.85 + ((Math.abs(sequence * 37) % 35) / 100);
  const tokensIn = Math.round(base.tokens_in * factor);
  const tokensOut = Math.round(base.tokens_out * factor);
  const costUsd = estimateRunCostUsd(chosenModel, tokensIn, tokensOut);

  const [minLat, maxLat] = spec.typicalLatencyMs;
  const latencySpread = (Math.abs(sequence * 53) % 100) / 100;
  const latencyMs = Math.round(minLat + (maxLat - minLat) * latencySpread);

  const suffix = String(Date.now()).slice(-5) + String(sequence % 100).padStart(2, "0");
  const status = chosenModel === "pyforge-local" ? "pass" : base.status;

  return {
    id: `run_pb_${suffix}`,
    agent_name: base.agent_name,
    model: chosenModel,
    tokens_in: tokensIn,
    tokens_out: tokensOut,
    cost_usd: costUsd,
    latency_ms: latencyMs,
    status,
    trace_id: `tr_${suffix.slice(-6)}${idx.toString(16)}`,
    task_summary:
      chosenModel === "pyforge-local"
        ? `Executed local deterministic policy check (${base.agent_name})`
        : base.task_summary,
    created_at: nowIso || new Date().toISOString(),
  };
}

export function filterRuns(runs, { query = "", status = "all", model = "all" } = {}) {
  const list = Array.isArray(runs) ? runs : [];
  const q = String(query || "").trim().toLowerCase();
  const statusFilter = String(status || "all").toLowerCase();
  const modelFilter = String(model || "all").toLowerCase();

  return list.filter((run) => {
    if (statusFilter !== "all" && String(run.status || "").toLowerCase() !== statusFilter) {
      return false;
    }
    if (modelFilter !== "all" && String(run.model || "").toLowerCase() !== modelFilter) {
      return false;
    }
    if (!q) return true;
    const haystack = [
      run.id,
      run.agent_name,
      run.model,
      run.status,
      run.trace_id,
      run.task_summary,
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(q);
  });
}

export function computePercentile(sortedAsc, p) {
  if (!sortedAsc.length) return 0;
  if (sortedAsc.length === 1) return sortedAsc[0];
  const rank = Math.ceil((p / 100) * sortedAsc.length) - 1;
  const clamped = Math.max(0, Math.min(sortedAsc.length - 1, rank));
  return sortedAsc[clamped];
}

export function computeRunMetrics(runs) {
  const list = Array.isArray(runs) ? runs : [];
  const totalRuns = list.length;

  let totalCostUsd = 0;
  let totalTokensIn = 0;
  let totalTokensOut = 0;
  let totalLatency = 0;
  let passCount = 0;
  let warnCount = 0;
  let failCount = 0;

  const modelBuckets = new Map();
  const latencies = [];

  for (const run of list) {
    const cost = Math.max(0, Number(run?.cost_usd) || 0);
    const tIn = Math.max(0, Number(run?.tokens_in) || 0);
    const tOut = Math.max(0, Number(run?.tokens_out) || 0);
    const lat = Math.max(0, Number(run?.latency_ms) || 0);
    const status = String(run?.status || "pass").toLowerCase();
    const model = String(run?.model || "unknown");

    totalCostUsd += cost;
    totalTokensIn += tIn;
    totalTokensOut += tOut;
    totalLatency += lat;
    latencies.push(lat);

    if (status === "fail") failCount += 1;
    else if (status === "warn") warnCount += 1;
    else passCount += 1;

    const bucket = modelBuckets.get(model) || { model, costUsd: 0, runs: 0, tokens: 0 };
    bucket.costUsd = roundUsd(bucket.costUsd + cost);
    bucket.runs += 1;
    bucket.tokens += tIn + tOut;
    modelBuckets.set(model, bucket);
  }

  totalCostUsd = roundUsd(totalCostUsd);
  const sortedLatencies = [...latencies].sort((a, b) => a - b);
  const avgLatencyMs = totalRuns ? Math.round(totalLatency / totalRuns) : 0;
  const p95LatencyMs = computePercentile(sortedLatencies, 95);
  const passRatePct = totalRuns ? Math.round((passCount / totalRuns) * 1000) / 10 : 0;

  const spendByModel = [...modelBuckets.values()]
    .map((entry) => ({
      ...entry,
      sharePct: totalCostUsd > 0 ? Math.round((entry.costUsd / totalCostUsd) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.costUsd - a.costUsd || b.runs - a.runs || a.model.localeCompare(b.model));

  // Chronological oldest -> newest for sparkline progression
  const latencySeries = [...list]
    .sort((a, b) => Date.parse(a.created_at || 0) - Date.parse(b.created_at || 0))
    .map((run, idx) => ({
      index: idx + 1,
      id: run.id,
      model: run.model,
      agent: run.agent_name,
      latencyMs: Math.max(0, Number(run.latency_ms) || 0),
      status: String(run.status || "pass").toLowerCase(),
    }));

  return {
    totalRuns,
    totalCostUsd,
    avgCostUsd: totalRuns ? roundUsd(totalCostUsd / totalRuns) : 0,
    totalTokensIn,
    totalTokensOut,
    totalTokens: totalTokensIn + totalTokensOut,
    avgLatencyMs,
    p95LatencyMs,
    minLatencyMs: sortedLatencies.length ? sortedLatencies[0] : 0,
    maxLatencyMs: sortedLatencies.length ? sortedLatencies[sortedLatencies.length - 1] : 0,
    passCount,
    warnCount,
    failCount,
    passRatePct,
    spendByModel,
    latencySeries,
  };
}

function escapeCsvCell(value) {
  const str = String(value ?? "");
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportRunsToCSV(runs) {
  const headers = [
    "id",
    "created_at",
    "agent_name",
    "model",
    "status",
    "tokens_in",
    "tokens_out",
    "cost_usd",
    "latency_ms",
    "trace_id",
    "task_summary",
  ];
  const list = Array.isArray(runs) ? runs : [];
  const lines = [headers.join(",")];
  for (const run of list) {
    const row = [
      run.id,
      run.created_at,
      run.agent_name,
      run.model,
      run.status,
      run.tokens_in,
      run.tokens_out,
      roundUsd(run.cost_usd).toFixed(4),
      run.latency_ms,
      run.trace_id,
      run.task_summary,
    ];
    lines.push(row.map(escapeCsvCell).join(","));
  }
  return lines.join("\n");
}

export function exportRunsToJSON(runs, { dailyCapUsd = DEFAULT_DAILY_CAP_USD, exportedAt = null } = {}) {
  const list = Array.isArray(runs) ? runs : [];
  const metrics = computeRunMetrics(list);
  const circuit = evaluateSpendCap(list, dailyCapUsd);
  return JSON.stringify(
    {
      schema: "pulseboard.ledger.v1",
      exported_at: exportedAt || new Date().toISOString(),
      circuit_breaker: circuit,
      summary: {
        total_runs: metrics.totalRuns,
        total_cost_usd: metrics.totalCostUsd,
        total_tokens: metrics.totalTokens,
        pass_rate_pct: metrics.passRatePct,
        avg_latency_ms: metrics.avgLatencyMs,
        p95_latency_ms: metrics.p95LatencyMs,
      },
      runs: list,
    },
    null,
    2
  );
}

/**
 * Canonical sorted-key compact JSON serialization matching PyForge's
 * `json.dumps(payload, separators=(",", ":"), sort_keys=True, ensure_ascii=False)`.
 */
export function canonicalJsonStringify(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonStringify(item)).join(",")}]`;
  }
  const keys = Object.keys(value).sort();
  const entries = keys
    .filter((key) => value[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${canonicalJsonStringify(value[key])}`);
  return `{${entries.join(",")}}`;
}

/**
 * Compute canonical `sha256=<64-char-hex>` HMAC-SHA256 signature via Web Crypto API.
 * Identical algorithm to PyForge `compute_webhook_signature()`.
 */
export async function computeHmacSha256Signature(secret, rawBody) {
  const enc = new TextEncoder();
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    enc.encode(String(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuffer = await globalThis.crypto.subtle.sign("HMAC", key, enc.encode(String(rawBody)));
  const hex = Array.from(new Uint8Array(sigBuffer), (b) => b.toString(16).padStart(2, "0")).join("");
  return `sha256=${hex}`;
}

export async function createLocalWebhookDryRun(webhook, { event = "budget.threshold.reached", payload = null } = {}) {
  const eventPayload = {
    id: `evt_${Date.now().toString(16)}_${Math.random().toString(16).slice(2, 10)}`,
    event: String(event || "webhook.test"),
    webhook_id: String(webhook.id),
    timestamp: new Date().toISOString(),
    data: payload || {
      message: "PulseBoard Local Sandbox HMAC-SHA256 webhook verification",
      webhook_name: webhook.name,
    },
  };
  const rawBody = canonicalJsonStringify(eventPayload);
  const signature = await computeHmacSha256Signature(
    webhook.secret || "whsec_sandbox_pulseboard_demo_2026",
    rawBody
  );
  const headers = {
    "Content-Type": "application/json",
    "X-PyForge-Event": eventPayload.event,
    "X-PyForge-Signature": signature,
    "X-PyForge-Webhook-Id": String(webhook.id),
  };
  return {
    webhook_id: String(webhook.id),
    url: String(webhook.url),
    event: eventPayload.event,
    dry_run: true,
    delivered: false,
    delivery_status: null,
    delivery_ok: null,
    signature,
    headers,
    payload: eventPayload,
    raw_body: rawBody,
  };
}
