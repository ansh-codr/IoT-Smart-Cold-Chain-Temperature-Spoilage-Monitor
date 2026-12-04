# Production Deployment Guide (Vercel + Cloud Firestore)

ColdChain IQ runs serverless in production:
`ESP32 (HTTPS) -> Vercel API (/api/*) -> Cloud Firestore -> Dashboard (Firestore onSnapshot)`

---

## 1. Firebase Project Setup

1. Go to the [Firebase Console](https://console.firebase.google.com/) and click **Add project**.
2. Enable **Cloud Firestore**:
   - Navigate to **Build -> Firestore Database -> Create database**.
   - Choose **Start in production mode** and select your preferred region.
   - In the **Rules** tab, paste the contents of `firestore.rules` from this repository and click **Publish**.
3. Enable **Firebase Authentication**:
   - Navigate to **Build -> Authentication -> Get started**.
   - Enable the **Email/Password** sign-in provider and create your operator user account(s).
4. Get **Web App Config** (`VITE_FIREBASE_*`):
   - Go to **Project Settings -> General -> Your apps -> Web (`</>`)**.
   - Register the app and copy `apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, and `appId`.
5. Generate **Service Account Credentials** (`FIREBASE_*`):
   - Go to **Project Settings -> Service accounts -> Generate new private key**.
   - From the downloaded JSON, extract `project_id`, `client_email`, and `private_key`.

---

## 2. Vercel Environment Variables & Deploy

1. Import this GitHub repository into [Vercel](https://vercel.com/new).
2. Add all environment variables listed in `.env.vercel.example` under **Project Settings -> Environment Variables**:
   - `FIREBASE_PROJECT_ID`
   - `FIREBASE_CLIENT_EMAIL`
   - `FIREBASE_PRIVATE_KEY`
   - `CRON_SECRET`
   - `TELEGRAM_ENABLED=true`
   - `TELEGRAM_BOT_TOKEN`
   - `TELEGRAM_CHAT_ID`
   - `TELEGRAM_WEBHOOK_SECRET`
   - `VITE_FIREBASE_API_KEY`
   - `VITE_FIREBASE_AUTH_DOMAIN`
   - `VITE_FIREBASE_PROJECT_ID`
   - `VITE_FIREBASE_STORAGE_BUCKET`
   - `VITE_FIREBASE_MESSAGING_SENDER_ID`
   - `VITE_FIREBASE_APP_ID`
   - `VITE_API_BASE` (leave empty for same-origin `/api`)
3. Deploy the project. Vercel automatically builds `dashboard/` (`dashboard/dist`), exposes `/api/*` serverless functions, and registers the daily Vercel Cron job at `/api/cron/offline` (secured via `Authorization: Bearer <CRON_SECRET>`).
   - *Note for Vercel Hobby (free) plan*: Vercel Hobby limits built-in Cron to once per day (`0 0 * * *`). For 1-minute offline detection on the free plan, create a free 1-minute HTTP monitor on `cron-job.org` (or GitHub Actions) calling `GET https://<YOUR-VERCEL-DOMAIN>/api/cron/offline` with header `Authorization: Bearer <CRON_SECRET>`.

---

## 3. Configure Telegram Webhook

After Vercel deployment completes, register your webhook with Telegram by calling:

```text
https://api.telegram.org/bot<BOT_TOKEN>/setWebhook?url=https://<YOUR-VERCEL-DOMAIN>/api/telegram/webhook&secret_token=<TELEGRAM_WEBHOOK_SECRET>
```

Verify `{ "ok": true, "result": true, "description": "Webhook was set" }`.

---

## 4. Update ESP32 Firmware

1. Open `firmware/esp32_firmware.ino`.
2. Set `WIFI_SSID`, `WIFI_PASS`, and update `SERVER_URL` to your deployed Vercel domain:
   ```cpp
   const char* SERVER_URL = "https://YOUR-VERCEL-DOMAIN.vercel.app/api/readings";
   ```
3. Flash the firmware to your ESP32 (`WiFiClientSecure` validates TLS certificates via `ROOT_CA_CERT`).

---

## 5. Validation Tests

Run these checks against your deployed URL (`https://YOUR-VERCEL-DOMAIN.vercel.app`):

1. **Ingest a test reading**:
   ```bash
   curl -X POST https://YOUR-VERCEL-DOMAIN.vercel.app/api/readings \
     -H "Content-Type: application/json" \
     -d '{"device_id":"node-03","seq":1,"ts":1733300000,"temp_c":4.5,"humidity":65.0,"voc_raw":520,"buffered":false}'
   ```
   Expected: `201 Created` with `{"accepted":1,"duplicates":0,"buzzer_active":false}`.
2. **Verify status**:
   ```bash
   curl "https://YOUR-VERCEL-DOMAIN.vercel.app/api/status?device_id=node-03"
   ```
3. **Verify Cron authorization**:
   ```bash
   curl -i https://YOUR-VERCEL-DOMAIN.vercel.app/api/cron/offline
   # Expect 401 Unauthorized without Bearer CRON_SECRET
   ```
