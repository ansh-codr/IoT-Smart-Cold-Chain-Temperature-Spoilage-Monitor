# ColdChain IQ — Complete System Architecture, Equations & Technical Guide

**Project:** Smart Cold Chain Temperature & Spoilage Monitor  
**University:** GLA University — B.Tech CSE Final Year Project  
**Live Deployment:**
- **Frontend Dashboard (Vercel):** `https://coldchain-iq.vercel.app`
- **Backend API & SSE Server (Render):** `https://iot-smart-cold-chain-temperature.onrender.com`
- **Cloud Database (TiDB Cloud Serverless):** MySQL-compatible TLS cluster (`coldchain`)

---

## 1. End-to-End Architecture & Data Flow

```text
+-----------------------------------------------------------------------------+
|  1. EDGE HARDWARE (ESP32 Dev Module)                                        |
|     - DS18B20 (GPIO 14) -> Precision 1-Wire Probe Temperature (°C)          |
|     - DHT22   (GPIO 27) -> Ambient Temp (°C) & Relative Humidity (% RH)     |
|     - MQ-135  (GPIO 34) -> 12-bit ADC Volatile Organic Compounds (0–4095)   |
|     - Buzzer  (GPIO 25) -> Active Cabin Alarm (Red -> GPIO25, Black -> GND) |
|     - NVS Flash (Preferences) -> Persists `seq` counter across reboots      |
|     - RAM Ring Buffer (50 slots) -> Stores readings when Wi-Fi drops        |
+-------------------------------------+---------------------------------------+
                                      |
          HTTPS POST (WiFiClientSecure + GTS Root R4 CA, HTTP/1.0)
          Payload: { device_id, seq, ts, temp_c, ds18b20_temp_c,
                     dht22_temp_c, humidity, voc_raw, buffered }
                                      v
+-----------------------------------------------------------------------------+
|  2. BACKEND SERVER (Node.js + Express on Render)                            |
|     - Zod Validation (`backend/src/config/schemas.js`)                      |
|     - Transaction + `seq` Deduplication (`readingsService.js`)              |
|     - Arrhenius / Q10 Decay & Dual-Modal SRI (`decayModel.js`)              |
|     - Stateful Alert Engine (`alertService.js`)                             |
|     - Telegram Bot Polling & Push Alerts (`telegramBot.js`)                 |
|     - Remote Buzzer State (`buzzerService.js`) -> returns `buzzer_active`   |
+-------------------+-----------------------------------+---------------------+
                    |                                   |
     Parameterized SQL (mysql2 + TLS)        Server-Sent Events (SSE)
     pool.execute / pool.query               GET /api/stream?device_id=node-03
                    v                                   v
+-----------------------------------+   +-------------------------------------+
|  3. CLOUD DATABASE (TiDB MySQL)   |   |  4. FRONTEND DASHBOARD (Vercel)     |
|     - `devices`, `device_state`   |   |     - React 19 + Vite + Tailwind v4 |
|     - `readings`, `alerts`        |   |     - Recharts Multi-Axis Graphs    |
|     - `product_profiles`          |   |     - `useDeviceStream.js` SSE Hook |
|     - `inventory_items`,          |   |     - Glassmorphism UI (`tokens.css`)|
|       `shipments`, `warehouses`,  |   |     - PDF Print & CSV Audit Export  |
|       `replacement_requests`      |   |                                     |
+-----------------------------------+   +-------------------------------------+
```

---

## 2. How Backend Connects to Frontend & Hardware

### A. Hardware → Backend (`POST /api/readings`)
1. Every 5 seconds (`READING_INTERVAL_MS = 5000`), the ESP32 reads DS18B20, DHT22, and MQ-135, syncs UTC Unix time via built-in ESP32 SNTP (`configTime` against `pool.ntp.org`), increments its NVS-persisted `seq`, and sends an HTTPS `POST` via `WiFiClientSecure` (verified with `GTS Root R4` CA certificate).
2. If Wi-Fi drops or a request fails, the reading is stored in the 50-slot circular ring buffer and flushed as a JSON array (`buffered: true`) on reconnection.
3. On the backend (`backend/src/services/readingsService.js`), inside a MySQL transaction:
   - Unknown `device_id`s are auto-registered with the `dairy` profile.
   - Duplicate `(device_id, seq)` packets are safely ignored (`INSERT IGNORE`).
   - If buffered/out-of-order packets arrive (`hasBuffered || hasOutOfOrder`), the backend replays all readings sorted by `ts` (`recomputeFromReadings`) so shelf life stays mathematically exact.
   - Alerts are evaluated (`TEMP_HIGH`, `TEMP_LOW`, `SHELF_LIFE_LOW`, `SPOILAGE_SUSPECTED`, closing `DEVICE_OFFLINE`).
   - The JSON response returns `{ accepted, duplicates, buzzer, buzzer_active }`, which the ESP32 reads immediately to turn GPIO 25 `HIGH` or `LOW`.

### B. Backend → Frontend (`VITE_API_BASE` + SSE `EventSource`)
1. In `dashboard/src/utils/api.js`, `apiUrl(path)` prepends `VITE_API_BASE` (e.g., `https://iot-smart-cold-chain-temperature.onrender.com` in production, or empty `''` in local dev so Vite proxies `/api` to `http://localhost:5000`).
2. `dashboard/src/hooks/useDeviceStream.js` fetches initial snapshots (`GET /api/status`, `GET /api/readings`, `GET /api/alerts`, `GET /api/profiles`) and opens a persistent **Server-Sent Events (SSE)** stream to `GET /api/stream?device_id=<id>`.
3. Whenever ESP32 posts a new packet, `sseManager.broadcast()` pushes `reading`, `status`, and `alert` events in real time to all connected browsers, with a 15-second `: keep-alive` comment heartbeat and automatic exponential-backoff reconnect (`1s` → `30s`).

### C. Telegram Bot ↔ Backend ↔ ESP32
- `backend/src/services/telegramBot.js` runs Telegram long-polling (`getUpdates`) when `TELEGRAM_ENABLED=true`.
- When an alert opens or escalates, `alertService.js` calls `notifyAlert()`, sending a formatted Markdown alert with inline buttons (`🚨 Sound Cabin Alarm`, `📊 View Status`).
- Commands supported: `/start`, `/help`, `/status [node]`, `/report [node]` (summary + `.csv` file attachment), `/alerts [node]`, `/devices`, and `/buzz` / `/alarm` (triggers 25–30s cabin buzzer + `🔕 Silence Buzzer` inline button).

---

## 3. Mathematical Models & Backend Equations (`backend/src/services/decayModel.js`)

### A. Arrhenius Thermal Degradation Model (Default)
Measures how much faster (or slower) biological spoilage occurs at current temperature $T$ compared to the product's ideal reference temperature $T_{\text{ref}}$:

$$\text{rate\_factor} = \exp\left(\frac{E_a}{R} \left(\frac{1}{T_{\text{ref}, K}} - \frac{1}{T_K}\right)\right)$$

Where:
- $R = 8.314\text{ J/(mol}\cdot\text{K)}$ (NIST universal gas constant)
- $E_a$ = Activation energy from `product_profiles.ea_kj_per_mol` (multiplied by $1000$ to convert $\text{kJ/mol} \rightarrow \text{J/mol}$)
- $T_K = T_{\text{°C}} + 273.15$ and $T_{\text{ref}, K} = T_{\text{ref, °C}} + 273.15$
- $\text{rate\_factor} = 1.0$: ageing at ideal reference speed. $\text{rate\_factor} > 1.0$: accelerated ageing (too warm).

### B. Alternative $Q_{10}$ Model (`DECAY_MODEL=q10`)
$$\text{rate\_factor} = Q_{10}^{\frac{T - T_{\text{ref}}}{10}}$$

### C. Consumed & Remaining Shelf Life (`applyReading` & `computeRemaining`)
To prevent over-counting shelf life when a device is offline, the time delta between consecutive readings is clamped to `MAX_GAP_S` (default `600` seconds = 10 minutes):

$$\Delta t_{\text{hours}} = \frac{\min(t_i - t_{i-1},\; \text{MAX\_GAP\_S})}{3600}$$

$$\text{consumed\_life\_hours} = \sum (\text{rate\_factor}_i \times \Delta t_{\text{hours}, i})$$

$$\text{remaining\_life\_hours} = \max\left(0,\; L_{\text{ref}} - \text{consumed\_life\_hours}\right)$$

$$\text{remaining\_life\_percent} = \min\left(100,\; \frac{\text{remaining\_life\_hours}}{L_{\text{ref}}} \times 100\right)$$

### D. Dual-Modal Spoilage Risk Index — SRI (`computeSpoilageRiskIndex`)
Combines physical thermal kinetics (55% weight) with chemical MQ-135 volatile gas biomarkers (45% weight) and a non-linear biochemical synergy multiplier $\gamma$:

1. **Modal Channel A — Thermal Component ($T_{\text{comp}} \in [0, 100]$):**
   - If $T > T_{\max}$: $\text{penalty} = \min(60, (T - T_{\max}) \times 4.0) + \min(30, \max(0, \text{rate\_factor} - 1.0) \times 8.0)$
   - If $T < T_{\min}$: $\text{penalty} = \min(70, (T_{\min} - T) \times 12.0)$ (cold-damage / freezing penalty)
   - $T_{\text{comp}} = \min(100,\; (100 - \text{remaining\_life\_percent}) \times 0.4 + \text{penalty})$

2. **Modal Channel B — Gas VOC Component ($G_{\text{comp}} \in [0, 100]$):**
   $$G_{\text{comp}} = \min\left(100,\; \frac{\max(0,\; \text{voc\_raw} - \text{voc\_baseline})}{\text{voc\_spoil\_delta}} \times 100\right)$$

3. **Synergistic Coupling Multiplier ($\gamma \in [1.0, 1.35]$):**
   - When both $T_{\text{comp}} > 25$ and $G_{\text{comp}} > 25$:
     $$\gamma = 1.0 + \min\left(0.35,\; \frac{T_{\text{comp}} \times G_{\text{comp}}}{10000} \times 0.5\right)$$
   - Otherwise $\gamma = 1.0$.

4. **Final Synthesized SRI Score:**
   $$\text{SRI} = \min\left(100,\; (0.55 \times T_{\text{comp}} + 0.45 \times G_{\text{comp}}) \times \gamma\right)$$
   - `< 25%`: `OPTIMAL INTEGRITY` (`nominal`)
   - `25–49.9%`: `STABLE / AGING` (`low`)
   - `50–74.9%`: `ELEVATED SPOILAGE RISK` (`moderate`)
   - `>= 75%`: `CRITICAL SPOILAGE HAZARD` (`critical`)

---

## 4. Dashboard UI Guide (What Each Element Shows)

### Top Bar (`dashboard/src/App.jsx`)
- **Node Input (`node-03`)**: Switches the active IoT hardware stream.
- **🚨 Sound Buzzer / 🔕 Stop Cabin Alarm**: Triggers a 30-second continuous hardware buzzer on GPIO 25 (`POST /api/devices/:id/buzzer`) or stops it immediately (`DELETE /api/devices/:id/buzzer`).
- **Product Profile Dropdown**: Switches the cargo profile (`Dairy 2–6°C`, `Pharma 2–8°C`, `Produce 1–8°C`) via `PUT /api/devices/:id/profile` and recomputes shelf life from historical readings.
- **Online / Offline Pill & Live SSE Pill**: Shows whether the node sent telemetry within 30 seconds and whether the SSE stream is connected.
- **Recovered Badge**: Count of offline-buffered packets recovered from ESP32.

### Sidebar Navigation (`dashboard/src/components/Sidebar.jsx`)
1. **Overview (`OverviewView.jsx`)**:
   - **Dual-Modal Spoilage Risk Index (`DualModalSpoilageWidget.jsx`)**: Overall SRI % score, thermal degradation channel (55%), microbial volatile gas channel (45%), and active synergy multiplier ($\gamma$).
   - **Live Multi-Sensor Telemetry (`TrendChart.jsx`)**: Interactive Recharts dual-axis graph plotting Temperature (°C), Humidity (% RH), and VOC Gas (ADC) with safe-zone bands and `5m` / `15m` / `30m` / `All` windows.
   - **GlassHero & TelemetryPanel**: Live temperature readout, sparkline, and circular remaining shelf-life ring.
   - **6 Operations KPI Cards**: Active Shipments, Inventory Batches, IoT Monitoring Nodes, Thermal Excursions, Batches Near Expiry, Replacement Planner.
   - **Live IoT Sensor Telemetry (4 Cards)**: Probe cross-check ($\Delta$ between DS18B20 and DHT22), Storage Temp, Humidity (DHT22), VOC Gas (MQ-135), Reaction Kinetics (Arrhenius Rate Factor), plus Operations Command Dock.
2. **IoT Node Console (`App.jsx`)**: Dedicated node view with `ShelfLifeGauge`, `MetricCard`s, `DualModalSpoilageWidget`, `TrendChart`, `AlertBanner`, and `AlertTable`.
3. **Fleet Transit Map (`FleetMapView.jsx`)**: Live transit route progress, driver contact, and per-truck remote cabin alarm trigger.
4. **Inventory (`InventoryView.jsx`)**: Warehouse stock lots, expiry tracking, and batch receiving (`GET/POST /api/inventory`).
5. **Product Profiles (`ProfilesView.jsx`)**: Reference table of $T_{\text{ref}}$, safe bounds, $E_a$, $Q_{10}$, and VOC thresholds.
6. **Shipments (`ShipmentsView.jsx`)**: Dispatch cargo with atomic MySQL stock deduction (`GET/POST /api/shipments`).
7. **Risk & Alerts (`AlertBanner.jsx` & `AlertTable.jsx`)**: Active excursions and historical alert duration/peak log.
8. **Replacement Planner (`ReplacementView.jsx`)**: Request & allocate emergency replacement stock from warehouses (`POST /api/replacements/:id/allocate`).
9. **Audit Reports (`ReportsView.jsx`)**: One-click printable HACCP/GDP PDF compliance certificate and `.csv` telemetry export (`GET /api/report`).
10. **Settings (`SettingsView.jsx`) & Admin Panel (`AdminView.jsx`)**: System configuration and multi-org audit stats.

---

## 5. Tech Stack — What We Used & Why

| Technology | Role | Why Chosen |
|---|---|---|
| **ESP32 + DS18B20 + DHT22 + MQ-135** | Edge sensing & buzzer actuation | Dual-core Wi-Fi MCU with hardware 12-bit ADC, NVS flash, and TLS (`WiFiClientSecure`). |
| **Node.js + Express (ESM)** | Backend REST + SSE API | Lightweight, fast JSON & streaming server; native `fetch` in Node 20+ powers Telegram without extra bot SDK bloat. |
| **MySQL / TiDB Cloud Serverless** | Relational database | ACID transactions for atomic inventory/shipment/replacement stock updates and `seq` deduplication; zero daily read-quota caps. |
| **mysql2 (Promise API)** | SQL driver | Supports parameterized queries (`pool.execute` / `pool.query`) and TLS (`DB_SSL=true`) for cloud MySQL. |
| **Zod** | Request validation | Strict schema validation on every inbound route before hitting business logic or SQL. |
| **Server-Sent Events (SSE)** | Real-time dashboard push | Simpler than WebSockets over HTTP/HTTPS, auto-reconnects natively via `EventSource`, zero polling overhead. |
| **React 19 + Vite + Tailwind CSS v4 + Recharts** | Frontend dashboard | Fast HMR & production bundle, custom Arctic Obsidian glassmorphism (`tokens.css`), and responsive SVG charts. |
| **Render + Vercel** | Cloud hosting | Render hosts the persistent Express + SSE + Telegram polling backend; Vercel serves the static React SPA globally. |

---

## 6. Repository File Map ("Where the Files Are")

### Firmware (`firmware/`)
- `firmware/esp32_firmware.ino` — Production ESP32 HTTPS firmware (`WiFiClientSecure`, SNTP `<time.h>`, NVS `seq`, 50-slot ring buffer, GPIO 25 buzzer).
- `firmware/README.md` — Hardware pinout, required Arduino libraries, and setup instructions.

### Backend (`backend/src/`)
- `backend/src/server.js` — Express entrypoint, starts offline watcher & Telegram bot, graceful shutdown.
- `backend/src/app.js` — Middleware wiring (CORS, JSON parser, routes, central error handler).
- `backend/src/config/env.js` & `schemas.js` — Zod environment and route input schemas.
- `backend/src/db/pool.js` & `migrate.js` — MySQL/TiDB pool (with `DB_SSL`) and schema migration runner.
- `backend/src/db/readingsRepo.js`, `stateRepo.js`, `alertsRepo.js` — Parameterized SQL repositories.
- `backend/src/services/decayModel.js` — Pure Arrhenius, $Q_{10}$, and Dual-Modal SRI equations.
- `backend/src/services/readingsService.js` — Transactional ingestion, replay, and SSE broadcast.
- `backend/src/services/alertService.js` — Stateful excursion open/escalate/close engine.
- `backend/src/services/buzzerService.js` — Timed remote buzzer state manager.
- `backend/src/services/offlineWatcher.js` — Periodic offline device detector (`OFFLINE_ALERT_S = 120`).
- `backend/src/services/telegramBot.js` & `telegramFormatter.js` — Telegram bot commands, inline keyboards, CSV & Markdown formatting.
- `backend/src/realtime/sseManager.js` — Per-device SSE client registry & 15s keep-alive.
- `backend/src/routes/*.js` — Route handlers (`readings`, `status`, `stream`, `alerts`, `profiles`, `devices`, `overview`, `inventory`, `shipments`, `replacement`, `report`, `auth`, `admin`, `health`).

### Frontend (`dashboard/src/`)
- `dashboard/src/main.jsx` & `App.jsx` — App mount, fetch token interceptor, topbar, buzzer toggle, and view routing.
- `dashboard/src/hooks/useDeviceStream.js` — Realtime SSE (`EventSource`) & Firestore `onSnapshot` hook.
- `dashboard/src/utils/api.js` & `helpers.js` — `VITE_API_BASE` URL builder, color thresholds, and formatters.
- `dashboard/src/styles/tokens.css` & `index.css` — Arctic Obsidian & Cryo-Cyan glassmorphism design tokens.
- `dashboard/src/components/*.jsx` — `Sidebar`, `DualModalSpoilageWidget`, `TrendChart`, `GlassHero`, `TelemetryPanel`, `ShelfLifeGauge`, `ShelfLifeSpecimen`, `MetricCard`, `AlertBanner`, `AlertTable`, `AuthGate`.
- `dashboard/src/views/*.jsx` — `OverviewView`, `FleetMapView`, `InventoryView`, `ProfilesView`, `ShipmentsView`, `ReplacementView`, `ReportsView`, `SettingsView`, `AdminView`.

### Docs & Legacy Serverless Reference (`docs/`, `api/`)
- `docs/API_CONTRACT.md`, `docs/DECAY_MODEL.md`, `docs/DB_SCHEMA.sql`, `docs/DEPLOYMENT.md` — Canonical project specifications and SQL schema.
- `api/` — Optional Vercel serverless + Firestore adapter files.
