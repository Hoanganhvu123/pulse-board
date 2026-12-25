/**
 * PulseBoard v1.0.0 — Main UI Controller.
 * Connects pure domain logic (core.js), Subtractive SVG telemetry (telemetry_svg.js),
 * and PyForge / Local Sandbox adapter (pyforge.js).
 */

import {
  DEFAULT_DAILY_CAP_USD,
  canExecuteRun,
  computeRunMetrics,
  createSeedRuns,
  createSimulatedRun,
  evaluateSpendCap,
  exportRunsToCSV,
  exportRunsToJSON,
  filterRuns,
  roundUsd,
} from "./core.js";
import { PyForgeClient, RUNS_TABLE_NAME } from "./pyforge.js";
import {
  renderLatencySparklineSvg,
  renderPassRateRingSvg,
  renderSpendByModelSvg,
} from "./telemetry_svg.js";

const LOCAL_RUNS_KEY = "pb_local_runs_v1";
const LOCAL_CAP_KEY = "pb_daily_cap_usd_v1";

const $ = (id) => document.getElementById(id);

function loadStoredRuns() {
  try {
    const raw = localStorage.getItem(LOCAL_RUNS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Fallback to seed runs
  }
  return createSeedRuns();
}

function saveStoredRuns(runs) {
  try {
    localStorage.setItem(LOCAL_RUNS_KEY, JSON.stringify(runs));
  } catch {
    // Ignore storage errors
  }
}

function loadStoredCap() {
  try {
    const raw = localStorage.getItem(LOCAL_CAP_KEY);
    if (raw !== null) {
      const num = Number(raw);
      if (Number.isFinite(num) && num >= 0.1) return roundUsd(num);
    }
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_DAILY_CAP_USD;
}

function saveStoredCap(capUsd) {
  try {
    localStorage.setItem(LOCAL_CAP_KEY, String(roundUsd(capUsd)));
  } catch {
    // Ignore storage errors
  }
}

function formatCompactTokens(total) {
  const num = Number(total) || 0;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return String(Math.round(num));
}

function formatShortTime(iso) {
  if (!iso) return "--:--:--";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 19);
  return d.toISOString().slice(11, 19) + "Z";
}

function triggerDownload(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const pyforge = new PyForgeClient({
  storage: globalThis.localStorage,
  search: globalThis.location?.search || "",
});

const state = {
  runs: loadStoredRuns(),
  dailyCapUsd: loadStoredCap(),
  searchQuery: "",
  statusFilter: "all",
  simModel: "auto",
  simSequence: 1,
  webhooks: [],
  auditLogs: [],
  auditFilter: "",
  lastWebhookTest: null,
  authMode: "login",
  pyforgeReachable: false,
  customBreakerNotice: "",
};

function setInlineStatus(id, message, kind = "") {
  const el = $(id);
  if (!el) return;
  el.textContent = message;
  el.className = `${el.id === "auth-status" ? "auth-status" : "inline-status"}${kind ? ` ${kind}` : ""}`;
}

function renderTopbar() {
  const connPill = $("connection-pill");
  const connLabel = $("connection-pill-label");
  const authBtn = $("auth-open-btn");
  const logoutBtn = $("logout-btn");

  if (pyforge.isSignedIn) {
    const name = pyforge.user?.display_name || pyforge.user?.email || "Authenticated";
    connPill.className = "conn-pill conn-live";
    connLabel.textContent = `PYFORGE LIVE · ${name}`;
    authBtn.textContent = "Account";
    logoutBtn.classList.remove("hidden");
  } else if (state.pyforgeReachable) {
    connPill.className = "conn-pill conn-ready";
    connLabel.textContent = "LOCAL SANDBOX · PYFORGE READY";
    authBtn.textContent = "Sign In";
    logoutBtn.classList.add("hidden");
  } else {
    connPill.className = "conn-pill conn-sandbox";
    connLabel.textContent = "LOCAL SANDBOX";
    authBtn.textContent = "Sign In";
    logoutBtn.classList.add("hidden");
  }

  const syncMeta = $("ledger-sync-meta");
  syncMeta.textContent = "";
  const tableCode = document.createElement("code");
  tableCode.textContent = RUNS_TABLE_NAME;
  if (pyforge.isSignedIn) {
    syncMeta.append("Synced live with PyForge table ", tableCode, ` (${pyforge.baseUrl})`);
  } else {
    syncMeta.append("Local Sandbox ledger · Sign in to PyForge to auto-sync ", tableCode);
  }

  $("webhook-mode-pill").textContent = pyforge.isSignedIn
    ? "LIVE PYFORGE HMAC"
    : "WEB CRYPTO SANDBOX";
}

function renderCircuitBreaker(circuit) {
  const banner = $("breaker-banner");
  const badge = $("breaker-state-badge");
  const readout = $("breaker-readout");
  const meter = $("breaker-meter");
  const fill = $("breaker-meter-fill");
  const msg = $("breaker-message");
  const remaining = $("breaker-remaining");
  const simBtn = $("simulate-run-btn");
  const capInput = $("cap-input");

  banner.classList.remove("state-ok", "state-warn", "state-halt");
  badge.classList.remove("badge-ok", "badge-warn", "badge-halt");

  if (circuit.state === "HALT") {
    banner.classList.add("state-halt");
    badge.classList.add("badge-halt");
    badge.textContent = "100% HALT — PAID RUNS BLOCKED";
    simBtn.classList.add("is-halted");
  } else if (circuit.state === "WARN") {
    banner.classList.add("state-warn");
    badge.classList.add("badge-warn");
    badge.textContent = "80% WARN — NEARING SPEND CAP";
    simBtn.classList.remove("is-halted");
  } else {
    banner.classList.add("state-ok");
    badge.classList.add("badge-ok");
    badge.textContent = "CIRCUIT OK";
    simBtn.classList.remove("is-halted");
  }

  readout.textContent = `$${circuit.totalSpendUsd.toFixed(4)} / $${circuit.capUsd.toFixed(2)} (${circuit.utilizationPct.toFixed(1)}%)`;
  fill.style.width = `${circuit.barPct}%`;
  meter.setAttribute("aria-valuenow", String(Math.round(circuit.barPct)));
  remaining.textContent = `Remaining: $${circuit.remainingUsd.toFixed(4)}`;

  if (document.activeElement !== capInput) {
    capInput.value = circuit.capUsd.toFixed(2);
  }

  document.querySelectorAll("[data-cap-preset]").forEach((btn) => {
    const presetVal = Number(btn.getAttribute("data-cap-preset"));
    btn.classList.toggle("is-active", Math.abs(presetVal - circuit.capUsd) < 0.005);
  });

  if (state.customBreakerNotice) {
    msg.textContent = state.customBreakerNotice;
  } else if (circuit.state === "HALT") {
    msg.textContent =
      "Daily Spend Cap reached (≥100%). Simulated paid runs are blocked until you raise the cap or reset the ledger (zero-cost pyforge-local remains permitted).";
  } else if (circuit.state === "WARN") {
    msg.textContent =
      "Spend has crossed the 80% WARN threshold. Review high-cost model calls or fire an HMAC-SHA256 budget webhook alert.";
  } else {
    msg.textContent =
      "Spend is within safe threshold (<80%). Automatic WARN triggers at 80%, automatic HALT of paid runs triggers at 100%.";
  }
}

function renderKpisAndTelemetry(metrics, circuit) {
  $("kpi-spend").textContent = `$${metrics.totalCostUsd.toFixed(4)}`;
  $("kpi-spend-sub").textContent = `Avg $${metrics.avgCostUsd.toFixed(4)} / run`;

  $("kpi-runs").textContent = String(metrics.totalRuns);
  $("kpi-runs-sub").textContent = `${metrics.passCount} pass · ${metrics.warnCount} warn · ${metrics.failCount} fail`;

  $("kpi-pass-rate").textContent = `${metrics.passRatePct.toFixed(1)}%`;
  $("kpi-pass-sub").textContent =
    metrics.passRatePct >= 80 ? "Healthy · SLA ≥ 80%" : "Attention · Below 80% SLA";

  $("kpi-latency").textContent = `${metrics.avgLatencyMs} ms`;
  $("kpi-latency-sub").textContent = `P95 ${metrics.p95LatencyMs} ms · ${formatCompactTokens(metrics.totalTokens)} tok`;

  $("chart-model-count").textContent = `${metrics.spendByModel.length} models`;
  $("chart-p95-badge").textContent = `P95 ${metrics.p95LatencyMs} ms`;
  $("chart-pass-badge").textContent = `${metrics.passRatePct.toFixed(0)}% pass`;

  $("svg-spend-by-model").innerHTML = renderSpendByModelSvg(metrics.spendByModel, {
    circuitState: circuit.state,
  });
  $("svg-latency-sparkline").innerHTML = renderLatencySparklineSvg(metrics.latencySeries, {
    p95LatencyMs: metrics.p95LatencyMs,
    avgLatencyMs: metrics.avgLatencyMs,
  });
  $("svg-pass-rate-ring").innerHTML = renderPassRateRingSvg(metrics);
}

function renderLedgerTable() {
  const tbody = $("ledger-tbody");
  const filtered = filterRuns(state.runs, {
    query: state.searchQuery,
    status: state.statusFilter,
  });

  tbody.innerHTML = "";
  if (!filtered.length) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = 6;
    td.className = "muted-text";
    td.style.textAlign = "center";
    td.style.padding = "24px 12px";
    td.textContent = state.runs.length
      ? "No runs match the current search/status filter."
      : "Ledger is empty ($0.00 spend). Click '+ Simulate Agent Run' or 'Load Seed'.";
    tr.appendChild(td);
    tbody.appendChild(tr);
  } else {
    for (const run of filtered) {
      const tr = document.createElement("tr");

      const agentTd = document.createElement("td");
      const nameEl = document.createElement("span");
      nameEl.className = "agent-name";
      nameEl.textContent = run.agent_name;
      const summaryEl = document.createElement("span");
      summaryEl.className = "agent-summary";
      summaryEl.textContent = run.task_summary;
      const traceEl = document.createElement("span");
      traceEl.className = "trace-line";
      traceEl.textContent = `${run.trace_id} · ${formatShortTime(run.created_at)}`;
      agentTd.append(nameEl, summaryEl, traceEl);

      const modelTd = document.createElement("td");
      const chip = document.createElement("span");
      chip.className = "model-chip";
      chip.textContent = run.model;
      modelTd.appendChild(chip);

      const tokTd = document.createElement("td");
      tokTd.className = "num-col tabular-nums";
      tokTd.textContent = `${formatCompactTokens(run.tokens_in)} / ${formatCompactTokens(run.tokens_out)}`;

      const costTd = document.createElement("td");
      costTd.className = "num-col tabular-nums";
      costTd.textContent = `$${roundUsd(run.cost_usd).toFixed(4)}`;

      const latTd = document.createElement("td");
      latTd.className = "num-col tabular-nums";
      latTd.textContent = `${run.latency_ms} ms`;

      const statusTd = document.createElement("td");
      const pill = document.createElement("span");
      pill.className =
        run.status === "fail"
          ? "badge badge-fail"
          : run.status === "warn"
          ? "badge badge-warn"
          : "badge badge-ok";
      pill.textContent = String(run.status || "pass").toUpperCase();
      statusTd.appendChild(pill);

      tr.append(agentTd, modelTd, tokTd, costTd, latTd, statusTd);
      tbody.appendChild(tr);
    }
  }

  $("ledger-count-label").textContent = `Showing ${filtered.length} of ${state.runs.length} runs`;
}

function renderWebhooks() {
  const list = $("webhook-list");
  list.innerHTML = "";

  if (!state.webhooks.length) {
    const empty = document.createElement("div");
    empty.className = "empty-callout";
    const text = document.createElement("span");
    text.textContent = pyforge.isSignedIn
      ? "No PyForge webhooks registered yet. Add one above or create & dry-run a spend-cap hook now."
      : "No webhooks configured. Add one above to test HMAC-SHA256 signing.";
    const quickBtn = document.createElement("button");
    quickBtn.type = "button";
    quickBtn.className = "btn btn-secondary btn-sm";
    quickBtn.textContent = "Create & Dry-Run Default Hook";
    quickBtn.setAttribute("data-testid", "quick-webhook-btn");
    quickBtn.addEventListener("click", handleQuickCreateAndTestWebhook);
    empty.append(text, quickBtn);
    list.appendChild(empty);
  } else {
    for (const wh of state.webhooks) {
      const card = document.createElement("div");
      card.className = "webhook-item";

      const top = document.createElement("div");
      top.className = "webhook-item-top";

      const info = document.createElement("div");
      info.style.minWidth = "0";
      const title = document.createElement("div");
      title.className = "webhook-title";
      title.textContent = wh.name || "PulseBoard Webhook";
      const url = document.createElement("div");
      url.className = "webhook-url";
      url.textContent = wh.url;
      info.append(title, url);

      const secretBadge = document.createElement("span");
      secretBadge.className = "meta-pill";
      secretBadge.textContent = wh.secret_preview || "whsec_***";

      top.append(info, secretBadge);

      const metaRow = document.createElement("div");
      metaRow.className = "webhook-meta-row";

      const eventsWrap = document.createElement("div");
      eventsWrap.className = "webhook-events";
      const events = Array.isArray(wh.events) ? wh.events : ["*"];
      for (const ev of events.slice(0, 3)) {
        const badge = document.createElement("span");
        badge.className = "badge badge-neutral";
        badge.textContent = ev;
        eventsWrap.appendChild(badge);
      }

      const actions = document.createElement("div");
      actions.className = "webhook-item-actions";

      const testBtn = document.createElement("button");
      testBtn.type = "button";
      testBtn.className = "btn btn-secondary btn-xs";
      testBtn.textContent = "Dry-Run Test";
      testBtn.setAttribute("data-action", "test-webhook");
      testBtn.setAttribute("data-webhook-id", wh.id);
      testBtn.addEventListener("click", () => handleTestWebhook(wh));

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-ghost btn-xs";
      delBtn.textContent = "Delete";
      delBtn.setAttribute("data-action", "delete-webhook");
      delBtn.setAttribute("data-webhook-id", wh.id);
      delBtn.addEventListener("click", () => handleDeleteWebhook(wh.id));

      actions.append(testBtn, delBtn);
      metaRow.append(eventsWrap, actions);

      card.append(top, metaRow);
      list.appendChild(card);
    }
  }

  const output = $("webhook-test-output");
  if (!state.lastWebhookTest) {
    output.classList.add("hidden");
  } else {
    output.classList.remove("hidden");
    const sig = state.lastWebhookTest.signature || state.lastWebhookTest.headers?.["X-PyForge-Signature"] || "";
    $("webhook-dryrun-badge").textContent = pyforge.isSignedIn
      ? "PYFORGE LIVE DRY-RUN · HMAC-SHA256"
      : "SANDBOX WEB CRYPTO · HMAC-SHA256";
    $("webhook-signature-value").textContent = `X-PyForge-Signature: ${sig}`;
    $("webhook-payload-pre").textContent = JSON.stringify(
      {
        event: state.lastWebhookTest.event,
        dry_run: state.lastWebhookTest.dry_run,
        headers: state.lastWebhookTest.headers,
        payload: state.lastWebhookTest.payload,
      },
      null,
      2
    );
  }
}

function renderAuditLogs() {
  const container = $("audit-log-list");
  container.innerHTML = "";
  $("audit-subtitle").innerHTML = pyforge.isSignedIn
    ? "Live stream from PyForge <code>GET /api/logs?limit=50</code>"
    : "Local Sandbox audit stream · Sign in for live PyForge <code>/api/logs</code>";

  if (!state.auditLogs.length) {
    const empty = document.createElement("div");
    empty.className = "empty-callout";
    empty.textContent = "No audit log entries match this filter yet.";
    container.appendChild(empty);
    return;
  }

  for (const log of state.auditLogs) {
    const row = document.createElement("div");
    row.className = "audit-row";

    const top = document.createElement("div");
    top.className = "audit-row-top";

    const left = document.createElement("div");
    left.style.display = "flex";
    left.style.alignItems = "center";
    left.style.gap = "6px";

    const statusBadge = document.createElement("span");
    const st = String(log.status || "ok").toLowerCase();
    statusBadge.className =
      st === "error" || st === "denied"
        ? "badge badge-fail"
        : st === "warn"
        ? "badge badge-warn"
        : "badge badge-ok";
    statusBadge.textContent = st.toUpperCase();

    const evName = document.createElement("span");
    evName.className = "audit-event";
    evName.textContent = log.event_type || "system.event";

    left.append(statusBadge, evName);

    const time = document.createElement("span");
    time.className = "audit-time tabular-nums";
    time.textContent = formatShortTime(log.created_at);

    top.append(left, time);

    const detail = document.createElement("div");
    detail.className = "audit-detail";
    const actor = log.actor_email ? `${log.actor_email} · ` : "";
    const resource = log.resource ? `${log.resource}` : log.action || "event";
    detail.textContent = `${actor}${resource}`;

    row.append(top, detail);
    container.appendChild(row);
  }
}

function renderAll() {
  const circuit = evaluateSpendCap(state.runs, state.dailyCapUsd);
  const metrics = computeRunMetrics(state.runs);
  renderTopbar();
  renderCircuitBreaker(circuit);
  renderKpisAndTelemetry(metrics, circuit);
  renderLedgerTable();
  renderWebhooks();
  renderAuditLogs();
}

async function refreshSidePanels() {
  try {
    state.webhooks = await pyforge.listWebhooks();
  } catch (err) {
    setInlineStatus("webhook-status", err.message, "err");
  }
  try {
    state.auditLogs = await pyforge.listAuditLogs({
      limit: 50,
      eventType: state.auditFilter,
    });
  } catch {
    // Keep existing logs on transient error
  }
  renderWebhooks();
  renderAuditLogs();
}

async function handleSimulateRun() {
  state.customBreakerNotice = "";
  const chosenModel = state.simModel === "auto" ? null : state.simModel;
  const candidate = createSimulatedRun({
    sequence: state.simSequence,
    model: chosenModel,
  });

  const guard = canExecuteRun(state.runs, state.dailyCapUsd, candidate.cost_usd);
  if (!guard.allowed) {
    state.customBreakerNotice = guard.message;
    pyforge.appendLocalLog("run.blocked_by_halt", {
      resource: `model:${candidate.model}`,
      action: "simulate",
      status: "denied",
      details: { projected_cost: candidate.cost_usd, cap: state.dailyCapUsd },
    });
    if (!pyforge.isSignedIn) {
      state.auditLogs = await pyforge.listAuditLogs({ limit: 50, eventType: state.auditFilter });
    }
    setInlineStatus("ledger-inline-status", "Blocked by 100% HALT circuit-breaker.", "err");
    renderAll();
    return;
  }

  state.simSequence += 1;
  state.runs = [candidate, ...state.runs];
  saveStoredRuns(state.runs);

  const nextCircuit = evaluateSpendCap(state.runs, state.dailyCapUsd);
  if (pyforge.isSignedIn) {
    try {
      await pyforge.insertRunToPyForge(candidate);
      state.auditLogs = await pyforge.listAuditLogs({ limit: 50, eventType: state.auditFilter });
      setInlineStatus("ledger-inline-status", `Synced ${candidate.id} to PyForge.`, "ok");
    } catch (err) {
      setInlineStatus("ledger-inline-status", `Saved locally (PyForge sync: ${err.message})`, "err");
    }
  } else {
    pyforge.appendLocalLog("run.simulated", {
      resource: `table:${RUNS_TABLE_NAME}/${candidate.id}`,
      action: "insert",
      status: candidate.status === "fail" ? "error" : "ok",
      details: { model: candidate.model, cost_usd: candidate.cost_usd },
    });
    if (nextCircuit.state === "HALT") {
      pyforge.appendLocalLog("budget.circuit_halt", {
        resource: "circuit_breaker",
        action: "halt",
        status: "denied",
        details: { spend: nextCircuit.totalSpendUsd, cap: nextCircuit.capUsd },
      });
    } else if (nextCircuit.state === "WARN") {
      pyforge.appendLocalLog("budget.circuit_warn", {
        resource: "circuit_breaker",
        action: "warn",
        status: "warn",
        details: { spend: nextCircuit.totalSpendUsd, cap: nextCircuit.capUsd },
      });
    }
    state.auditLogs = await pyforge.listAuditLogs({ limit: 50, eventType: state.auditFilter });
    setInlineStatus(
      "ledger-inline-status",
      `Added ${candidate.agent_name} ($${candidate.cost_usd.toFixed(4)}).`,
      "ok"
    );
  }

  renderAll();
}

async function applySpendCap(newCap) {
  const parsed = Number(newCap);
  if (!Number.isFinite(parsed) || parsed < 0.1) {
    setInlineStatus("ledger-inline-status", "Spend cap must be at least $0.10.", "err");
    return;
  }
  state.dailyCapUsd = roundUsd(parsed);
  state.customBreakerNotice = "";
  saveStoredCap(state.dailyCapUsd);
  pyforge.appendLocalLog("budget.cap_updated", {
    resource: "circuit_breaker",
    action: "update_cap",
    status: "ok",
    details: { daily_cap_usd: state.dailyCapUsd },
  });
  if (!pyforge.isSignedIn) {
    state.auditLogs = await pyforge.listAuditLogs({ limit: 50, eventType: state.auditFilter });
  }
  renderAll();
}

async function handleResetLedger() {
  state.customBreakerNotice = "";
  const existingIds = state.runs.map((r) => r.id);
  state.runs = [];
  saveStoredRuns(state.runs);

  if (pyforge.isSignedIn && existingIds.length) {
    for (const runId of existingIds) {
      try {
        await pyforge.deleteRunFromPyForge(runId);
      } catch {
        // Ignore missing row during bulk reset
      }
    }
    state.auditLogs = await pyforge.listAuditLogs({ limit: 50, eventType: state.auditFilter });
  } else {
    pyforge.appendLocalLog("ledger.reset", {
      resource: `table:${RUNS_TABLE_NAME}`,
      action: "reset",
      status: "ok",
    });
    state.auditLogs = await pyforge.listAuditLogs({ limit: 50, eventType: state.auditFilter });
  }
  setInlineStatus("ledger-inline-status", "Ledger reset to $0.00 — circuit-breaker cleared.", "ok");
  renderAll();
}

async function handleRestoreSeed() {
  state.customBreakerNotice = "";
  const seeds = createSeedRuns();
  state.runs = seeds;
  saveStoredRuns(state.runs);

  if (pyforge.isSignedIn) {
    try {
      const synced = await pyforge.syncSeedRunsIfEmpty(seeds);
      if (Array.isArray(synced) && synced.length) {
        state.runs = synced;
        saveStoredRuns(state.runs);
      }
      state.auditLogs = await pyforge.listAuditLogs({ limit: 50, eventType: state.auditFilter });
    } catch (err) {
      setInlineStatus("ledger-inline-status", err.message, "err");
    }
  } else {
    pyforge.appendLocalLog("ledger.seed_loaded", {
      resource: `table:${RUNS_TABLE_NAME}`,
      action: "seed",
      status: "ok",
      details: { count: seeds.length },
    });
    state.auditLogs = await pyforge.listAuditLogs({ limit: 50, eventType: state.auditFilter });
  }
  setInlineStatus("ledger-inline-status", `Loaded ${state.runs.length} baseline agent runs.`, "ok");
  renderAll();
}

async function handleCreateWebhook(event) {
  event.preventDefault();
  const name = $("webhook-name").value.trim();
  const url = $("webhook-url").value.trim();
  const ev = $("webhook-event").value;
  if (!name || !url) {
    setInlineStatus("webhook-status", "Name and target URL are required.", "err");
    return;
  }

  try {
    setInlineStatus("webhook-status", "Registering webhook...");
    const created = await pyforge.createWebhook({ name, url, events: [ev] });
    await refreshSidePanels();
    setInlineStatus("webhook-status", `Registered "${created.name}".`, "ok");
  } catch (err) {
    setInlineStatus("webhook-status", err.message, "err");
  }
}

async function handleTestWebhook(wh) {
  const circuit = evaluateSpendCap(state.runs, state.dailyCapUsd);
  const selectedEvent = $("webhook-event").value || (wh.events && wh.events[0]) || "budget.threshold.reached";
  const payload = {
    source: "pulseboard-v1.0.0",
    circuit_state: circuit.state,
    daily_spend_usd: circuit.totalSpendUsd,
    daily_cap_usd: circuit.capUsd,
    utilization_pct: circuit.utilizationPct,
    run_count: state.runs.length,
  };

  try {
    setInlineStatus("webhook-status", "Signing HMAC-SHA256 payload...");
    const result = await pyforge.testWebhookDryRun(wh.id, {
      event: selectedEvent,
      payload,
    });
    state.lastWebhookTest = result;
    await refreshSidePanels();
    setInlineStatus("webhook-status", "HMAC-SHA256 dry-run signature verified.", "ok");
  } catch (err) {
    setInlineStatus("webhook-status", err.message, "err");
  }
}

async function handleQuickCreateAndTestWebhook() {
  const name = $("webhook-name").value.trim() || "Spend Cap Alert Sink";
  const url = $("webhook-url").value.trim() || "https://ops.pulseboard.dev/hooks/spend-cap";
  const ev = $("webhook-event").value || "budget.threshold.reached";
  try {
    const created = await pyforge.createWebhook({ name, url, events: [ev] });
    await refreshSidePanels();
    await handleTestWebhook(created);
  } catch (err) {
    setInlineStatus("webhook-status", err.message, "err");
  }
}

async function handleDeleteWebhook(webhookId) {
  try {
    await pyforge.deleteWebhook(webhookId);
    if (state.lastWebhookTest?.webhook_id === webhookId) {
      state.lastWebhookTest = null;
    }
    await refreshSidePanels();
    setInlineStatus("webhook-status", "Webhook deleted.", "ok");
  } catch (err) {
    setInlineStatus("webhook-status", err.message, "err");
  }
}

/* Auth Modal Helpers */
function setAuthTab(mode) {
  state.authMode = mode === "register" ? "register" : "login";
  const isReg = state.authMode === "register";
  $("tab-login").classList.toggle("is-active", !isReg);
  $("tab-login").setAttribute("aria-selected", String(!isReg));
  $("tab-register").classList.toggle("is-active", isReg);
  $("tab-register").setAttribute("aria-selected", String(isReg));
  $("display-name-field").classList.toggle("hidden", !isReg);
  $("auth-submit-btn").textContent = isReg ? "Register & Connect PyForge" : "Sign In to PyForge";
}

function openAuthModal() {
  $("auth-url").value = pyforge.baseUrl;
  const signedIn = pyforge.isSignedIn;
  $("auth-signed-in-view").classList.toggle("hidden", !signedIn);
  $("auth-form-view").classList.toggle("hidden", signedIn);

  if (signedIn) {
    $("modal-user-name").textContent = pyforge.user?.display_name || "PyForge User";
    $("modal-user-email").textContent = pyforge.user?.email || "";
    $("modal-user-role").textContent = pyforge.user?.role || "user";
  } else {
    setAuthTab(state.authMode);
  }
  setInlineStatus("auth-status", "");
  $("auth-modal").classList.remove("hidden");
}

function closeAuthModal() {
  $("auth-modal").classList.add("hidden");
}

async function syncAfterAuth() {
  const syncedRuns = await pyforge.syncSeedRunsIfEmpty(state.runs);
  if (Array.isArray(syncedRuns)) {
    state.runs = syncedRuns;
    saveStoredRuns(state.runs);
  }
  await refreshSidePanels();
  renderAll();
}

async function handleAuthSubmit(event) {
  event.preventDefault();
  const baseUrl = pyforge.setBaseUrl($("auth-url").value);
  $("auth-url").value = baseUrl;

  const email = $("auth-email").value.trim();
  const password = $("auth-password").value;
  const displayName = $("auth-display-name").value.trim();

  if (!email || password.length < 6) {
    setInlineStatus("auth-status", "Enter a valid email and password (min 6 chars).", "err");
    return;
  }

  try {
    setInlineStatus("auth-status", state.authMode === "register" ? "Creating account..." : "Signing in...");
    if (state.authMode === "register") {
      await pyforge.register({ email, password, displayName });
    } else {
      await pyforge.login({ email, password });
    }
    state.pyforgeReachable = true;
    await syncAfterAuth();
    setInlineStatus("auth-status", `Connected as ${pyforge.user?.email}`, "ok");
    closeAuthModal();
  } catch (err) {
    setInlineStatus("auth-status", err.message, "err");
  }
}

async function handleLogout() {
  await pyforge.logout();
  state.lastWebhookTest = null;
  await refreshSidePanels();
  renderAll();
  closeAuthModal();
}

function bindEvents() {
  $("simulate-run-btn").addEventListener("click", handleSimulateRun);
  $("reset-ledger-btn").addEventListener("click", handleResetLedger);
  $("restore-seed-btn").addEventListener("click", handleRestoreSeed);

  $("cap-form").addEventListener("submit", (e) => {
    e.preventDefault();
    applySpendCap($("cap-input").value);
  });

  document.querySelectorAll("[data-cap-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      applySpendCap(btn.getAttribute("data-cap-preset"));
    });
  });

  $("ledger-search").addEventListener("input", (e) => {
    state.searchQuery = e.target.value;
    renderLedgerTable();
  });

  document.querySelectorAll("[data-status-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.statusFilter = btn.getAttribute("data-status-filter") || "all";
      document.querySelectorAll("[data-status-filter]").forEach((b) => {
        b.classList.toggle("is-active", b === btn);
      });
      renderLedgerTable();
    });
  });

  $("sim-model-select").addEventListener("change", (e) => {
    state.simModel = e.target.value;
  });

  $("export-csv-btn").addEventListener("click", () => {
    const csv = exportRunsToCSV(state.runs);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerDownload(`pulseboard-runs-${stamp}.csv`, csv, "text/csv;charset=utf-8");
    pyforge.appendLocalLog("export.csv", {
      resource: "ledger",
      action: "export_csv",
      details: { rows: state.runs.length },
    });
    if (!pyforge.isSignedIn) {
      pyforge.listAuditLogs({ limit: 50, eventType: state.auditFilter }).then((logs) => {
        state.auditLogs = logs;
        renderAuditLogs();
      });
    }
    setInlineStatus("ledger-inline-status", `Exported ${state.runs.length} runs to CSV.`, "ok");
  });

  $("export-json-btn").addEventListener("click", () => {
    const json = exportRunsToJSON(state.runs, { dailyCapUsd: state.dailyCapUsd });
    const stamp = new Date().toISOString().slice(0, 10);
    triggerDownload(`pulseboard-runs-${stamp}.json`, json, "application/json;charset=utf-8");
    pyforge.appendLocalLog("export.json", {
      resource: "ledger",
      action: "export_json",
      details: { rows: state.runs.length },
    });
    if (!pyforge.isSignedIn) {
      pyforge.listAuditLogs({ limit: 50, eventType: state.auditFilter }).then((logs) => {
        state.auditLogs = logs;
        renderAuditLogs();
      });
    }
    setInlineStatus("ledger-inline-status", `Exported ${state.runs.length} runs to JSON.`, "ok");
  });

  $("webhook-form").addEventListener("submit", handleCreateWebhook);

  $("copy-sig-btn").addEventListener("click", async () => {
    const text = $("webhook-signature-value").textContent || "";
    try {
      await navigator.clipboard.writeText(text);
      setInlineStatus("webhook-status", "Copied X-PyForge-Signature header.", "ok");
    } catch {
      setInlineStatus("webhook-status", "Signature ready to copy above.", "ok");
    }
  });

  $("audit-filter").addEventListener("change", async (e) => {
    state.auditFilter = e.target.value;
    await refreshSidePanels();
  });

  $("audit-refresh-btn").addEventListener("click", async () => {
    await refreshSidePanels();
  });

  // Auth modal bindings
  $("connection-pill").addEventListener("click", openAuthModal);
  $("auth-open-btn").addEventListener("click", openAuthModal);
  $("logout-btn").addEventListener("click", handleLogout);
  $("auth-close-btn").addEventListener("click", closeAuthModal);
  $("auth-sandbox-btn").addEventListener("click", closeAuthModal);
  $("modal-logout-btn").addEventListener("click", handleLogout);
  $("modal-sync-btn").addEventListener("click", async () => {
    try {
      setInlineStatus("auth-status", "Syncing pb_agent_runs...");
      await syncAfterAuth();
      setInlineStatus("auth-status", "Synced cleanly with PyForge.", "ok");
    } catch (err) {
      setInlineStatus("auth-status", err.message, "err");
    }
  });

  $("auth-modal").addEventListener("click", (e) => {
    if (e.target === $("auth-modal")) closeAuthModal();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("auth-modal").classList.contains("hidden")) {
      closeAuthModal();
    }
  });

  document.querySelectorAll("[data-auth-mode]").forEach((tab) => {
    tab.addEventListener("click", () => setAuthTab(tab.getAttribute("data-auth-mode")));
  });

  $("auth-check-health-btn").addEventListener("click", async () => {
    const url = pyforge.setBaseUrl($("auth-url").value);
    $("auth-url").value = url;
    try {
      setInlineStatus("auth-status", `Checking ${url}/api/health...`);
      const health = await pyforge.checkHealth();
      state.pyforgeReachable = true;
      renderTopbar();
      setInlineStatus(
        "auth-status",
        `PyForge healthy (${health?.status || "ok"} · ${health?.db_backend || "sqlite"}).`,
        "ok"
      );
    } catch (err) {
      state.pyforgeReachable = false;
      renderTopbar();
      setInlineStatus("auth-status", err.message, "err");
    }
  });

  $("auth-form").addEventListener("submit", handleAuthSubmit);
}

async function bootstrap() {
  bindEvents();
  renderAll();

  // Only probe PyForge automatically if a token is stored OR ?pyforge= was explicitly provided
  if (pyforge.accessToken) {
    const me = await pyforge.restoreSession();
    if (me) {
      state.pyforgeReachable = true;
      try {
        await syncAfterAuth();
      } catch {
        // Fallback to local runs if table sync fails
      }
      return;
    }
  } else if (pyforge.fromQuery) {
    try {
      await pyforge.checkHealth();
      state.pyforgeReachable = true;
    } catch {
      state.pyforgeReachable = false;
    }
  }

  await refreshSidePanels();
  renderAll();
}

bootstrap();
