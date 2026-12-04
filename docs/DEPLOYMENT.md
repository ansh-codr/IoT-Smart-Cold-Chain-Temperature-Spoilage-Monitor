# Production deployment

1. Create a Firebase project and enable Firestore plus Firebase Authentication.
2. In Vercel, import this repository and set the environment variables listed in `.env.vercel.example`.
3. Deploy. Copy the resulting `https://...vercel.app` address into the ESP32 firmware as `SERVER_URL` followed by `/api/readings`.
4. Use HTTPS on ESP32 with a verified TLS certificate; do not use `setInsecure()` for production.

The Vercel cron endpoint checks stale devices every minute. Protect it with `CRON_SECRET`.
