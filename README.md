<div align="center">

# PulseBoard

**Zero-Dependency AI Agent Run Ledger, Spend Cap Circuit-Breaker & HMAC-SHA256 Webhook Lab**  
*Bảng điều khiển theo dõi lượt chạy AI Agent, Cầu dao giới hạn chi phí (Spend Cap Circuit-Breaker) & Phòng lab kiểm thử Webhook HMAC-SHA256 — xây dựng trực tiếp trên **PyForge***

[![Version](https://img.shields.io/badge/version-1.0.0-09090B?style=flat-square)](package.json)
[![Node ESM](https://img.shields.io/badge/runtime-Node%20ESM%20%E2%89%A520-059669?style=flat-square)](server.mjs)
[![Dependencies](https://img.shields.io/badge/dependencies-0-059669?style=flat-square)](package.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-059669?style=flat-square)](LICENSE)
[![Backend](https://img.shields.io/badge/backend-PyForge%20%2B%20Local%20Sandbox-DC2626?style=flat-square)](src/pyforge.js)

</div>

---

## Overview / Tổng quan

**English:**  
**PulseBoard** (`v1.0.0`) is an open-source, zero-dependency engineering console for monitoring AI agent runs, enforcing hard daily USD spend limits via an automatic circuit-breaker (`OK` → `80% WARN` → `100% HALT`), testing cryptographically signed **HMAC-SHA256** webhooks (`X-PyForge-Signature: sha256=...`), and inspecting live security/operations audit logs — powered directly by **PyForge** (`http://127.0.0.1:7130`) with an instant offline **Local Sandbox** fallback.

**Tiếng Việt:**  
**PulseBoard** (`v1.0.0`) là công cụ mã nguồn mở **không phụ thuộc thư viện ngoài (zero-dependency)** giúp đội ngũ kỹ sư giám sát nhật ký chạy AI Agent, khóa chi tiêu ngày tự động theo cơ chế cầu dao (**Spend Cap Circuit-Breaker**: `OK` → `80% WARN` → `100% HALT`), ký và dry-run webhook **HMAC-SHA256**, đồng thời xem trực tiếp dòng **Audit Log** từ **PyForge** (và hoạt động ngay lập tức ở chế độ **Local Sandbox** khi chưa đăng nhập).

### Core Capabilities / Tính năng cốt lõi

- **Agent Run Ledger (`pb_agent_runs`):** Pre-seeded multi-model run ledger (`claude-3.7-sonnet`, `gpt-4.1`, `gemini-2.5-pro`, `deepseek-r1`, `gpt-4.1-mini`, `pyforge-local`) with live token counts (`in/out`), USD cost, latency (`ms`), status pills (`PASS` / `WARN` / `FAIL`), search, status filters, and `+ Simulate Agent Run`.
- **Hard Daily Spend Cap Circuit-Breaker:** Configurable daily USD cap with instant preset chips (`$1.50`, `$2.00`, `$2.50`, `$5.00`), visual progress bar + `80%` threshold marker, automatic **`80% WARN`** banner, and **`100% HALT`** gate that blocks simulated paid runs until you raise the cap or reset the ledger (zero-cost `pyforge-local` runs remain allowed).
- **Interactive HMAC-SHA256 Webhook Lab:** Create, list, delete, and dry-run webhooks against live PyForge (`POST /api/webhooks/{id}/test`) or via browser **Web Crypto HMAC-SHA256** in Local Sandbox, inspecting the exact `X-PyForge-Signature: sha256=<64-hex>` header and canonical JSON payload.
- **Subtractive SVG Telemetry (`src/telemetry_svg.js`):** Zero-clutter inline SVGs — **Spend-by-Model** horizontal bar chart, **Latency Sparkline** with `P95` reference line, and **Pass Rate Ring** chart.
- **Live Audit Log Viewer & 1-Click Export:** Streams `GET /api/logs?limit=50` from PyForge (with event filter) plus 1-click **CSV** (RFC-4180 escaped) and structured **JSON** exports.
- **Crisp Engineering Light Mode (Zero CDN):** `#FAFAFA` canvas, `#FFFFFF` surfaces, `#E4E4E7` hairlines, `#09090B` ink, `#DC2626` crimson halt/alert, `#059669` pass, `#D97706` warn, crisp `tabular-nums`, strictly responsive on Desktop `1440×900` and Mobile `390×844` (`0px` horizontal overflow).

---

## Visual Showcase / Giao diện trực quan

| Desktop Engineering Console (`1440×900`) | Responsive Mobile Console (`390×844`) |
| :---: | :---: |
| ![PulseBoard Desktop Light Mode](docs/screenshots/01-desktop.png) | ![PulseBoard Mobile Light Mode](docs/screenshots/02-mobile.png) |
| **Desktop (`1440×900`)** — Spend Cap Circuit-Breaker, Subtractive SVG Telemetry, Agent Run Ledger, HMAC-SHA256 Webhook Lab & Audit Stream. | **Mobile (`390×844`)** — Crisp single-column responsive stack with `0px` horizontal overflow. |

---

## Architecture / Kiến trúc hệ thống

```mermaid
flowchart LR
    subgraph Client["PulseBoard v1.0.0 (Zero-Dep Browser ESM · Port 5183)"]
        UI["Crisp Light Mode UI (index.html + styles.css + app.js)"]
        CORE["Domain Engine (src/core.js: Circuit-Breaker, Metrics, CSV/JSON, WebCrypto HMAC)"]
        SVG["Subtractive SVG Telemetry (src/telemetry_svg.js)"]
        ADAPTER["PyForge Client & Local Sandbox (src/pyforge.js)"]
    end

    subgraph PyForge["PyForge Backend (http://127.0.0.1:7130)"]
        AUTH["/api/auth/* (Register, Login, Me, Logout)"]
        DB["/api/db/records/pb_agent_runs (Auto-created Table)"]
        HOOKS["/api/webhooks & /api/webhooks/{id}/test (HMAC-SHA256)"]
        LOGS["/api/logs?limit=50 (Audit Stream)"]
    end

    UI --> CORE
    UI --> SVG
    UI --> ADAPTER
    ADAPTER -->|"Bearer JWT (Live Mode)"| AUTH
    ADAPTER -->|"Auto-Create & Sync"| DB
    ADAPTER -->|"Create / Delete / Dry-Run"| HOOKS
    ADAPTER -->|"Live Poll / Refresh"| LOGS
```

---

## Quick Start / Khởi chạy nhanh

### Prerequisites / Yêu cầu
- Node.js `>= 20` (no `npm install` required — zero dependencies!)
- Optional: [PyForge](../pyforge/README.md) running at `http://127.0.0.1:7130` for live persistence, webhooks & audit logs.

### Run PulseBoard / Chạy ứng dụng

```bash
# Start PulseBoard on default port 5183
node server.mjs

# Or override host/port
PORT=5183 node server.mjs
node server.mjs --host 127.0.0.1 --port 5183
```

Open **`http://127.0.0.1:5183/`** in your browser.

To point PulseBoard at a custom PyForge instance (automatically saved in `localStorage`):

```text
http://127.0.0.1:5183/?pyforge=http://127.0.0.1:7131
```

---

## Spend Cap Circuit-Breaker / Cầu dao giới hạn chi phí

| State | Utilization Ratio | Behavior / Hành vi |
| :--- | :--- | :--- |
| **`CIRCUIT OK`** (`#059669`) | `< 80%` | All paid & local simulated runs execute normally. |
| **`80% WARN`** (`#D97706`) | `80% – 99.9%` | Amber warning banner activates; runs still execute while alerting operators to fire a budget webhook. |
| **`100% HALT`** (`#DC2626`) | `≥ 100%` | Crimson halt banner activates; **simulated paid runs are strictly blocked** until the operator raises the Daily Spend Cap or resets the ledger. Zero-cost `pyforge-local` runs remain permitted. |

---

## PyForge Webhooks & Audit Logs Guide / Hướng dẫn Webhook HMAC-SHA256 & Audit Logs

1. Click **Sign In** in the top bar → switch to **Register** (or **Sign In**) against your PyForge URL (`http://127.0.0.1:7130` or `?pyforge=...`).
2. On authentication, PulseBoard automatically ensures table `pb_agent_runs` (`id`, `agent_name`, `model`, `cost_usd`, `status`, `payload_json`) via `POST /api/db/tables` (`if_not_exists: true`) and syncs runs.
3. In **HMAC-SHA256 Webhook Lab**, click **Add Webhook** (or **Create & Dry-Run Default Hook**) and press **Dry-Run Test**:
   - Calls `POST /api/webhooks/{id}/test` with `deliver: false` (dry-run).
   - Displays the canonical signed header **`X-PyForge-Signature: sha256=<64-hex>`** and sorted-key JSON body.
4. In **Audit Log Stream**, click **Refresh** (or filter by `auth.register`, `db.table_created`, `db.record_inserted`, `webhook.created`, `webhook.tested`) to inspect live rows from `GET /api/logs?limit=50`.

### Verifying `X-PyForge-Signature` on Your Receiver

```js
import crypto from "node:crypto";

export function verifyPyForgeSignature(secret, rawBody, headerValue) {
  const expected =
    "sha256=" + crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(headerValue || ""));
}
```

---

## Verification & Tests / Kiểm thử

```bash
# 1. Syntax check across all ESM modules
node --check server.mjs src/core.js src/pyforge.js src/telemetry_svg.js src/app.js

# 2. Run zero-dependency Node test suite
node --test tests/core.test.mjs
```

---

## License

MIT License — Copyright (c) 2026 Hoanganhvu123. See [LICENSE](LICENSE).
