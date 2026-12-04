# ADR: Firestore and Vercel deployment

## Decision

The hosted deployment uses Vercel Functions for HTTPS API ingestion and Cloud Firestore for application data. The dashboard uses Firestore listeners for realtime updates rather than the previous server-owned SSE registry.

## Consequences

- ESP32 posts to a public HTTPS Vercel URL; no LAN address or local backend is needed.
- The previous MySQL/Express process remains available for local legacy development during transition.
- Offline checks run through Vercel Cron, and Telegram must be invoked by HTTP/webhook work instead of a permanent polling process.
