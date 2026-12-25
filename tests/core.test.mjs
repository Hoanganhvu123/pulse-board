import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "node:test";

import {
  DEFAULT_DAILY_CAP_USD,
  canExecuteRun,
  canonicalJsonStringify,
  computeHmacSha256Signature,
  computeRunMetrics,
  createLocalWebhookDryRun,
  createSeedRuns,
  createSimulatedRun,
  estimateRunCostUsd,
  evaluateSpendCap,
  exportRunsToCSV,
  exportRunsToJSON,
  filterRuns,
  normalizeRunRecord,
  roundUsd,
  serializeRunForPyForge,
} from "../src/core.js";
import { DEFAULT_PYFORGE_URL, resolvePyForgeUrl } from "../src/pyforge.js";
import {
  escapeXml,
  renderLatencySparklineSvg,
  renderPassRateRingSvg,
  renderSpendByModelSvg,
} from "../src/telemetry_svg.js";

describe("Spend Cap Circuit-Breaker", () => {
  it("evaluates OK (<80%), WARN (80%-99.9%), and HALT (>=100%) accurately", () => {
    const okState = evaluateSpendCap([{ cost_usd: 0.79 }, { cost_usd: 0.0 }], 1.0);
    assert.equal(okState.state, "OK");
    assert.equal(okState.blocked, false);
    assert.equal(okState.utilizationPct, 79);
    assert.equal(okState.remainingUsd, 0.21);

    const warnState = evaluateSpendCap([{ cost_usd: 0.8 }], 1.0);
    assert.equal(warnState.state, "WARN");
    assert.equal(warnState.blocked, false);
    assert.equal(warnState.utilizationPct, 80);

    const highWarn = evaluateSpendCap([{ cost_usd: 0.995 }], 1.0);
    assert.equal(highWarn.state, "WARN");
    assert.equal(highWarn.blocked, false);

    const haltExact = evaluateSpendCap([{ cost_usd: 1.0 }], 1.0);
    assert.equal(haltExact.state, "HALT");
    assert.equal(haltExact.blocked, true);
    assert.equal(haltExact.remainingUsd, 0);
    assert.equal(haltExact.barPct, 100);

    const haltOver = evaluateSpendCap([{ cost_usd: 1.45 }], 1.0);
    assert.equal(haltOver.state, "HALT");
    assert.equal(haltOver.blocked, true);
    assert.equal(haltOver.utilizationPct, 145);
    assert.equal(haltOver.barPct, 100);
  });

  it("blocks simulated paid runs when HALTED, unblocks on cap raise or ledger reset, and permits free local runs", () => {
    const runs = [{ cost_usd: 1.6 }, { cost_usd: 0.95 }]; // $2.55 total

    // Cap = $2.50 -> HALTED
    const blockedPaid = canExecuteRun(runs, 2.5, 0.22);
    assert.equal(blockedPaid.allowed, false);
    assert.equal(blockedPaid.reason, "HALT_ACTIVE");
    assert.equal(blockedPaid.circuit.state, "HALT");

    // Zero-cost local model remains permitted
    const allowedFree = canExecuteRun(runs, 2.5, 0);
    assert.equal(allowedFree.allowed, true);
    assert.equal(allowedFree.reason, "FREE_MODEL_BYPASS");

    // Raising cap to $3.00 -> WARN (85%), paid runs permitted again
    const raisedCap = canExecuteRun(runs, 3.0, 0.22);
    assert.equal(raisedCap.allowed, true);
    assert.equal(raisedCap.circuit.state, "WARN");

    // Resetting ledger to [] -> OK (0%), paid runs permitted again
    const resetLedger = canExecuteRun([], 2.5, 0.22);
    assert.equal(resetLedger.allowed, true);
    assert.equal(resetLedger.circuit.state, "OK");
    assert.equal(resetLedger.circuit.totalSpendUsd, 0);
  });

  it("starts seed runs safely in OK state under default $2.50 cap", () => {
    const seeds = createSeedRuns();
    assert.equal(seeds.length, 10);
    const circuit = evaluateSpendCap(seeds, DEFAULT_DAILY_CAP_USD);
    assert.equal(circuit.state, "OK");
    assert.equal(circuit.blocked, false);
    assert.ok(circuit.totalSpendUsd > 1.5 && circuit.totalSpendUsd < 2.0);
  });
});

describe("Run Metrics Aggregation & Filtering", () => {
  it("computes cost, tokens, latency avg/p95, pass rate, and sorted spend-by-model", () => {
    const sample = [
      {
        id: "r1",
        agent_name: "agent-a",
        model: "claude-3.7-sonnet",
        tokens_in: 10000,
        tokens_out: 5000,
        cost_usd: 0.5,
        latency_ms: 1200,
        status: "pass",
        created_at: "2026-12-25T08:00:00Z",
      },
      {
        id: "r2",
        agent_name: "agent-b",
        model: "gpt-4.1",
        tokens_in: 8000,
        tokens_out: 2000,
        cost_usd: 0.25,
        latency_ms: 800,
        status: "warn",
        created_at: "2026-12-25T08:05:00Z",
      },
      {
        id: "r3",
        agent_name: "agent-c",
        model: "claude-3.7-sonnet",
        tokens_in: 12000,
        tokens_out: 4000,
        cost_usd: 0.25,
        latency_ms: 2000,
        status: "fail",
        created_at: "2026-12-25T08:10:00Z",
      },
      {
        id: "r4",
        agent_name: "agent-d",
        model: "pyforge-local",
        tokens_in: 4000,
        tokens_out: 1000,
        cost_usd: 0.0,
        latency_ms: 60,
        status: "pass",
        created_at: "2026-12-25T08:15:00Z",
      },
    ];

    const m = computeRunMetrics(sample);
    assert.equal(m.totalRuns, 4);
    assert.equal(m.totalCostUsd, 1.0);
    assert.equal(m.avgCostUsd, 0.25);
    assert.equal(m.totalTokensIn, 34000);
    assert.equal(m.totalTokensOut, 12000);
    assert.equal(m.totalTokens, 46000);
    assert.equal(m.passCount, 2);
    assert.equal(m.warnCount, 1);
    assert.equal(m.failCount, 1);
    assert.equal(m.passRatePct, 50);
    assert.equal(m.avgLatencyMs, 1015);
    assert.equal(m.p95LatencyMs, 2000);
    assert.equal(m.spendByModel[0].model, "claude-3.7-sonnet");
    assert.equal(m.spendByModel[0].costUsd, 0.75);
    assert.equal(m.spendByModel[0].sharePct, 75);
    assert.equal(m.latencySeries[0].id, "r1");
    assert.equal(m.latencySeries[3].id, "r4");
  });

  it("filters runs by status and free-text query and round-trips PyForge payload_json", () => {
    const seeds = createSeedRuns();
    assert.equal(filterRuns(seeds, { status: "fail" }).length, 1);
    assert.equal(filterRuns(seeds, { query: "redis" }).length, 1);
    assert.equal(filterRuns(seeds, { status: "pass", model: "pyforge-local" }).length, 1);

    const sim = createSimulatedRun({ sequence: 3, model: "gpt-4.1" });
    assert.equal(sim.model, "gpt-4.1");
    assert.equal(sim.cost_usd, estimateRunCostUsd("gpt-4.1", sim.tokens_in, sim.tokens_out));

    const wire = serializeRunForPyForge(sim);
    assert.equal(typeof wire.payload_json, "string");
    const restored = normalizeRunRecord(wire);
    assert.equal(restored.id, sim.id);
    assert.equal(restored.tokens_in, sim.tokens_in);
    assert.equal(restored.latency_ms, sim.latency_ms);
    assert.equal(roundUsd(restored.cost_usd), sim.cost_usd);
  });
});

describe("CSV & JSON Export", () => {
  it("exports RFC-4180 escaped CSV and structured JSON with circuit summary", () => {
    const runs = [
      {
        id: "run_csv_1",
        created_at: "2026-12-25T09:00:00.000Z",
        agent_name: "audit-bot",
        model: "claude-3.7-sonnet",
        status: "pass",
        tokens_in: 12000,
        tokens_out: 4500,
        cost_usd: 0.1035,
        latency_ms: 910,
        trace_id: "tr_csv01",
        task_summary: 'Checked "strict", comma-separated SQL rules',
      },
    ];

    const csv = exportRunsToCSV(runs);
    const lines = csv.split("\n");
    assert.equal(lines.length, 2);
    assert.ok(lines[0].startsWith("id,created_at,agent_name,model,status,"));
    assert.ok(lines[1].includes('"Checked ""strict"", comma-separated SQL rules"'));

    const jsonText = exportRunsToJSON(runs, { dailyCapUsd: 2.5, exportedAt: "2026-12-25T10:00:00Z" });
    const parsed = JSON.parse(jsonText);
    assert.equal(parsed.schema, "pulseboard.ledger.v1");
    assert.equal(parsed.summary.total_runs, 1);
    assert.equal(parsed.circuit_breaker.state, "OK");
    assert.equal(parsed.runs[0].id, "run_csv_1");
  });
});

describe("Subtractive SVG Telemetry Renderers", () => {
  it("renders valid, XML-escaped SVGs for Spend-by-Model, Latency Sparkline, and Pass Rate Ring", () => {
    const runs = createSeedRuns();
    const metrics = computeRunMetrics(runs);

    const barSvg = renderSpendByModelSvg(
      [{ model: 'bad<model>"&', costUsd: 1.25, sharePct: 100 }],
      { circuitState: "HALT" }
    );
    assert.ok(barSvg.startsWith("<svg"));
    assert.ok(barSvg.endsWith("</svg>"));
    assert.ok(barSvg.includes("#DC2626"));
    assert.ok(!barSvg.includes("<model>"));
    assert.ok(barSvg.includes(escapeXml('bad<model>"&')));

    const sparkSvg = renderLatencySparklineSvg(metrics.latencySeries, {
      p95LatencyMs: metrics.p95LatencyMs,
      avgLatencyMs: metrics.avgLatencyMs,
    });
    assert.ok(sparkSvg.startsWith("<svg"));
    assert.ok(sparkSvg.includes(`P95 ${metrics.p95LatencyMs} ms`));
    assert.ok(sparkSvg.includes("<path"));

    const ringSvg = renderPassRateRingSvg(metrics);
    assert.ok(ringSvg.startsWith("<svg"));
    assert.ok(ringSvg.includes("PASS RATE"));
    assert.ok(ringSvg.includes(`${metrics.passRatePct.toFixed(0)}%`));

    // Empty states still emit clean SVG
    assert.ok(renderSpendByModelSvg([]).includes("No runs recorded yet"));
    assert.ok(renderLatencySparklineSvg([]).includes("No latency samples yet"));
  });
});

describe("PyForge HMAC-SHA256 Parity & URL Resolution", () => {
  it("matches Node crypto HMAC-SHA256 byte-for-byte over canonical sorted JSON", async () => {
    const secret = "whsec_pulseboard_test_secret_2026";
    const payload = { z: 2, a: "hello", nested: { b: true, a: 1 } };
    const canonical = canonicalJsonStringify(payload);
    assert.equal(canonical, '{"a":"hello","nested":{"a":1,"b":true},"z":2}');

    const expectedHex = crypto.createHmac("sha256", secret).update(canonical, "utf8").digest("hex");
    const webCryptoSig = await computeHmacSha256Signature(secret, canonical);
    assert.equal(webCryptoSig, `sha256=${expectedHex}`);

    const dryRun = await createLocalWebhookDryRun(
      { id: "wh_1", name: "Spend Hook", url: "https://example.com/hook", secret },
      { event: "budget.circuit_halt", payload: { spend: 2.55 } }
    );
    assert.equal(dryRun.dry_run, true);
    assert.match(dryRun.signature, /^sha256=[0-9a-f]{64}$/);
    assert.equal(dryRun.headers["X-PyForge-Signature"], dryRun.signature);
  });

  it("resolves ?pyforge= query parameter, persists in storage, and defaults to 127.0.0.1:7130", () => {
    const store = new Map();
    const fakeStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
    };

    assert.equal(resolvePyForgeUrl({ search: "", storage: fakeStorage }).url, DEFAULT_PYFORGE_URL);

    const fromQs = resolvePyForgeUrl({
      search: "?pyforge=http://127.0.0.1:7131/",
      storage: fakeStorage,
    });
    assert.equal(fromQs.url, "http://127.0.0.1:7131");
    assert.equal(fromQs.fromQuery, true);

    const fromStored = resolvePyForgeUrl({ search: "", storage: fakeStorage });
    assert.equal(fromStored.url, "http://127.0.0.1:7131");
    assert.equal(fromStored.fromQuery, false);
  });
});
