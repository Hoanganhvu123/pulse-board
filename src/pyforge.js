/**
 * PulseBoard v1.0.0 — PyForge REST Integration + Instant Local Sandbox Adapter.
 *
 * Endpoints used:
 *   - Auth:     POST /api/auth/register, POST /api/auth/login, GET /api/auth/me, POST /api/auth/logout
 *   - Database: GET/POST /api/db/tables, GET/POST /api/db/records/pb_agent_runs, DELETE /api/db/records/pb_agent_runs/{id}
 *   - Webhooks: GET/POST/DELETE /api/webhooks, POST /api/webhooks/{id}/test
 *   - Logs:     GET /api/logs?limit=50
 *   - Health:   GET /api/health
 */

import {
  createLocalWebhookDryRun,
  normalizeRunRecord,
  serializeRunForPyForge,
} from "./core.js";

export const DEFAULT_PYFORGE_URL = "http://127.0.0.1:7130";
export const RUNS_TABLE_NAME = "pb_agent_runs";

const STORAGE_KEYS = Object.freeze({
  pyforgeUrl: "pb_pyforge_url",
  accessToken: "pb_access_token",
  refreshToken: "pb_refresh_token",
  user: "pb_user",
  sandboxWebhooks: "pb_sandbox_webhooks",
});

export function normalizeBaseUrl(rawUrl) {
  const cleaned = String(rawUrl || "").trim().replace(/\/+$/, "");
  if (!cleaned) return DEFAULT_PYFORGE_URL;
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return DEFAULT_PYFORGE_URL;
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, "");
  } catch {
    return DEFAULT_PYFORGE_URL;
  }
}

export function resolvePyForgeUrl({ search = "", storage = null } = {}) {
  let queryParam = "";
  if (typeof search === "string" && search.length > 1) {
    const params = new URLSearchParams(search);
    queryParam = params.get("pyforge") || "";
  }

  if (queryParam.trim()) {
    const normalized = normalizeBaseUrl(queryParam);
    if (storage) {
      try {
        storage.setItem(STORAGE_KEYS.pyforgeUrl, normalized);
      } catch {
        // Ignore storage quota / privacy restrictions
      }
    }
    return { url: normalized, fromQuery: true };
  }

  if (storage) {
    try {
      const saved = storage.getItem(STORAGE_KEYS.pyforgeUrl);
      if (saved && saved.trim()) {
        return { url: normalizeBaseUrl(saved), fromQuery: false };
      }
    } catch {
      // Ignore storage access errors
    }
  }

  return { url: DEFAULT_PYFORGE_URL, fromQuery: false };
}

function createDefaultSandboxWebhooks() {
  return [
    {
      id: "wh_sandbox_spend_cap",
      name: "Spend Cap Alert Sink",
      url: "https://ops.pulseboard.dev/hooks/spend-cap",
      events: ["budget.threshold.reached", "budget.circuit_halt"],
      enabled: true,
      secret: "whsec_sandbox_pulseboard_demo_2026",
      secret_preview: "whsec_sand...",
      created_at: new Date().toISOString(),
    },
  ];
}

export class PyForgeClient {
  constructor({ storage = globalThis.localStorage, search = globalThis.location?.search || "" } = {}) {
    this.storage = storage || null;
    const resolved = resolvePyForgeUrl({ search, storage: this.storage });
    this.baseUrl = resolved.url;
    this.fromQuery = resolved.fromQuery;
    this.accessToken = this._readStorage(STORAGE_KEYS.accessToken) || "";
    this.refreshToken = this._readStorage(STORAGE_KEYS.refreshToken) || "";
    this.user = this._readJsonStorage(STORAGE_KEYS.user, null);
    this.sandboxWebhooks = this._readJsonStorage(
      STORAGE_KEYS.sandboxWebhooks,
      createDefaultSandboxWebhooks()
    );
    this.localLogs = [
      {
        id: "log_local_boot",
        event_type: "sandbox.initialized",
        actor_email: "local-sandbox@pulseboard.dev",
        resource: "ledger:pb_agent_runs",
        action: "init",
        status: "ok",
        details: { mode: "local-sandbox" },
        created_at: new Date().toISOString(),
      },
    ];
  }

  _readStorage(key) {
    if (!this.storage) return null;
    try {
      return this.storage.getItem(key);
    } catch {
      return null;
    }
  }

  _writeStorage(key, value) {
    if (!this.storage) return;
    try {
      if (value === null || value === undefined || value === "") {
        this.storage.removeItem(key);
      } else {
        this.storage.setItem(key, String(value));
      }
    } catch {
      // Ignore storage errors
    }
  }

  _readJsonStorage(key, fallback) {
    const raw = this._readStorage(key);
    if (!raw) return fallback;
    try {
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  get isSignedIn() {
    return Boolean(this.accessToken && this.user);
  }

  setBaseUrl(url) {
    this.baseUrl = normalizeBaseUrl(url);
    this._writeStorage(STORAGE_KEYS.pyforgeUrl, this.baseUrl);
    return this.baseUrl;
  }

  appendLocalLog(eventType, { resource = "pulseboard", action = "event", status = "ok", details = {} } = {}) {
    const entry = {
      id: `log_local_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`,
      event_type: eventType,
      actor_email: this.user?.email || "local-sandbox@pulseboard.dev",
      resource,
      action,
      status,
      details,
      created_at: new Date().toISOString(),
    };
    this.localLogs = [entry, ...this.localLogs].slice(0, 50);
    return entry;
  }

  _saveSession({ access_token, refresh_token, user }) {
    this.accessToken = access_token || "";
    this.refreshToken = refresh_token || "";
    this.user = user || null;
    this._writeStorage(STORAGE_KEYS.accessToken, this.accessToken);
    this._writeStorage(STORAGE_KEYS.refreshToken, this.refreshToken);
    this._writeStorage(STORAGE_KEYS.user, this.user ? JSON.stringify(this.user) : "");
  }

  clearSession() {
    this.accessToken = "";
    this.refreshToken = "";
    this.user = null;
    this._writeStorage(STORAGE_KEYS.accessToken, "");
    this._writeStorage(STORAGE_KEYS.refreshToken, "");
    this._writeStorage(STORAGE_KEYS.user, "");
  }

  async request(path, { method = "GET", body = undefined, auth = true } = {}) {
    const headers = { Accept: "application/json" };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    if (auth && this.accessToken) {
      headers.Authorization = `Bearer ${this.accessToken}`;
    }

    let response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch (err) {
      throw new Error(`Cannot reach PyForge at ${this.baseUrl}: ${err?.message || "network error"}`);
    }

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail =
        typeof data?.detail === "string"
          ? data.detail
          : Array.isArray(data?.detail)
          ? data.detail.map((d) => d.msg || String(d)).join("; ")
          : `PyForge HTTP ${response.status}`;
      const error = new Error(detail);
      error.status = response.status;
      throw error;
    }
    return data;
  }

  async checkHealth() {
    return this.request("/api/health", { method: "GET", auth: false });
  }

  async restoreSession() {
    if (!this.accessToken) return null;
    try {
      const me = await this.request("/api/auth/me", { method: "GET", auth: true });
      this.user = me;
      this._writeStorage(STORAGE_KEYS.user, JSON.stringify(me));
      return me;
    } catch {
      this.clearSession();
      return null;
    }
  }

  async register({ email, password, displayName = "" }) {
    const data = await this.request("/api/auth/register", {
      method: "POST",
      auth: false,
      body: {
        email: String(email || "").trim(),
        password: String(password || ""),
        display_name: String(displayName || "").trim(),
      },
    });
    this._saveSession(data);
    return data;
  }

  async login({ email, password }) {
    const data = await this.request("/api/auth/login", {
      method: "POST",
      auth: false,
      body: {
        email: String(email || "").trim(),
        password: String(password || ""),
      },
    });
    this._saveSession(data);
    return data;
  }

  async logout() {
    if (this.accessToken || this.refreshToken) {
      try {
        await this.request("/api/auth/logout", {
          method: "POST",
          auth: true,
          body: { refresh_token: this.refreshToken || null },
        });
      } catch {
        // Always clear local session even if server is unreachable
      }
    }
    this.clearSession();
    this.appendLocalLog("auth.logout", {
      resource: "session",
      action: "logout",
      status: "ok",
    });
  }

  async ensureRunsTable() {
    if (!this.isSignedIn) return false;
    const listing = await this.request("/api/db/tables", { method: "GET" });
    const names = Array.isArray(listing?.table_names)
      ? listing.table_names
      : Array.isArray(listing?.tables)
      ? listing.tables.map((t) => (typeof t === "string" ? t : t?.name))
      : [];

    if (names.includes(RUNS_TABLE_NAME)) {
      return true;
    }

    await this.request("/api/db/tables", {
      method: "POST",
      body: {
        name: RUNS_TABLE_NAME,
        if_not_exists: true,
        columns: [
          { name: "id", type: "text", primary_key: true, nullable: false },
          { name: "agent_name", type: "text", nullable: false },
          { name: "model", type: "text", nullable: false },
          { name: "cost_usd", type: "real", nullable: false },
          { name: "status", type: "text", nullable: false },
          { name: "payload_json", type: "text", nullable: true },
        ],
      },
    });
    return true;
  }

  async fetchRunsFromPyForge() {
    if (!this.isSignedIn) return null;
    await this.ensureRunsTable();
    const res = await this.request(`/api/db/records/${RUNS_TABLE_NAME}?limit=200`, {
      method: "GET",
    });
    const rows = Array.isArray(res?.records) ? res.records : [];
    return rows
      .map(normalizeRunRecord)
      .filter(Boolean)
      .sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0));
  }

  async insertRunToPyForge(run) {
    if (!this.isSignedIn) return null;
    const record = serializeRunForPyForge(run);
    return this.request(`/api/db/records/${RUNS_TABLE_NAME}`, {
      method: "POST",
      body: record,
    });
  }

  async deleteRunFromPyForge(runId) {
    if (!this.isSignedIn) return false;
    await this.request(
      `/api/db/records/${RUNS_TABLE_NAME}/${encodeURIComponent(String(runId))}`,
      { method: "DELETE" }
    );
    return true;
  }

  async syncSeedRunsIfEmpty(localRuns) {
    const remoteRuns = await this.fetchRunsFromPyForge();
    if (!remoteRuns) return null;
    if (remoteRuns.length > 0) {
      return remoteRuns;
    }
    const seedBatch = Array.isArray(localRuns) ? [...localRuns].reverse() : [];
    for (const run of seedBatch) {
      await this.insertRunToPyForge(run);
    }
    return this.fetchRunsFromPyForge();
  }

  async listWebhooks() {
    if (this.isSignedIn) {
      const res = await this.request("/api/webhooks", { method: "GET" });
      return Array.isArray(res?.webhooks) ? res.webhooks : [];
    }
    return [...this.sandboxWebhooks];
  }

  async createWebhook({ name, url, events = ["budget.threshold.reached"], secret = "" }) {
    if (this.isSignedIn) {
      const payload = {
        name: String(name || "Spend Cap Webhook").trim(),
        url: String(url || "").trim(),
        events: Array.isArray(events) ? events : [String(events || "*")],
      };
      if (secret && secret.trim()) {
        payload.secret = secret.trim();
      }
      return this.request("/api/webhooks", { method: "POST", body: payload });
    }

    const cleanUrl = String(url || "").trim();
    if (!/^https?:\/\/\S+/.test(cleanUrl)) {
      throw new Error("Webhook URL must start with http:// or https://");
    }
    const sec = (secret || "").trim() || `whsec_sandbox_${Date.now().toString(16)}`;
    const item = {
      id: `wh_sandbox_${Date.now().toString(16)}`,
      name: String(name || "Sandbox Webhook").trim(),
      url: cleanUrl,
      events: Array.isArray(events) ? events : [String(events || "*")],
      enabled: true,
      secret: sec,
      secret_preview: `${sec.slice(0, 10)}...`,
      created_at: new Date().toISOString(),
    };
    this.sandboxWebhooks = [item, ...this.sandboxWebhooks];
    this._writeStorage(STORAGE_KEYS.sandboxWebhooks, JSON.stringify(this.sandboxWebhooks));
    this.appendLocalLog("webhook.created", {
      resource: `webhook:${item.id}`,
      action: "create",
      details: { name: item.name, url: item.url },
    });
    return item;
  }

  async deleteWebhook(webhookId) {
    if (this.isSignedIn) {
      return this.request(`/api/webhooks/${encodeURIComponent(String(webhookId))}`, {
        method: "DELETE",
      });
    }
    this.sandboxWebhooks = this.sandboxWebhooks.filter((wh) => wh.id !== webhookId);
    this._writeStorage(STORAGE_KEYS.sandboxWebhooks, JSON.stringify(this.sandboxWebhooks));
    this.appendLocalLog("webhook.deleted", {
      resource: `webhook:${webhookId}`,
      action: "delete",
    });
    return { status: "ok", id: webhookId, deleted: true };
  }

  async testWebhookDryRun(webhookId, { event = "budget.threshold.reached", payload = null } = {}) {
    if (this.isSignedIn) {
      return this.request(
        `/api/webhooks/${encodeURIComponent(String(webhookId))}/test`,
        {
          method: "POST",
          body: {
            event,
            payload,
            deliver: false,
          },
        }
      );
    }
    const hook = this.sandboxWebhooks.find((wh) => wh.id === webhookId);
    if (!hook) {
      throw new Error(`Sandbox webhook ${webhookId} not found.`);
    }
    const result = await createLocalWebhookDryRun(hook, { event, payload });
    this.appendLocalLog("webhook.tested", {
      resource: `webhook:${webhookId}`,
      action: "test",
      details: { event, dry_run: true, mode: "webcrypto-sandbox" },
    });
    return result;
  }

  async listAuditLogs({ limit = 50, eventType = "" } = {}) {
    if (this.isSignedIn) {
      const qs = new URLSearchParams({ limit: String(limit) });
      if (eventType && eventType.trim()) {
        qs.set("event_type", eventType.trim());
      }
      const res = await this.request(`/api/logs?${qs.toString()}`, { method: "GET" });
      return Array.isArray(res?.logs) ? res.logs : [];
    }

    if (eventType && eventType.trim()) {
      return this.localLogs
        .filter((log) => log.event_type === eventType.trim())
        .slice(0, limit);
    }
    return this.localLogs.slice(0, limit);
  }
}
