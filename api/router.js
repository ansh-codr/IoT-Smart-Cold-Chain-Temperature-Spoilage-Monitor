import { verifyRequestUser } from './_lib/auth.js';
import { requireAdmin } from './_lib/authPolicy.js';

export default async function handler(req, res) {
  try {
    const rawPath = (req.url || '').split('?')[0].replace(/^\/api\/?/, '').replace(/\/+$/, '');
    const parts = rawPath ? rawPath.split('/') : [];

    req.authUser = await verifyRequestUser(req);
    if (parts[0] === 'admin' || (req.method !== 'GET' && ['inventory', 'shipments', 'replacements', 'devices'].includes(parts[0]))) requireAdmin(req.authUser);
    if (parts.length === 1 && parts[0] === 'ping') {
      return res.status(200).json({ ok: true, node: process.version, path: rawPath });
    }

    const { db, firebaseInitError } = await import('./_firebase.js');

    if (parts.length === 1 && parts[0] === 'health') {
      return res.status(firebaseInitError ? 500 : 200).json({
        ok: !firebaseInitError && Boolean(db),
        hasProjectId: Boolean(process.env.FIREBASE_PROJECT_ID),
        hasClientEmail: Boolean(process.env.FIREBASE_CLIENT_EMAIL),
        hasPrivateKey: Boolean(process.env.FIREBASE_PRIVATE_KEY),
        initError: firebaseInitError ? firebaseInitError.message : null,
      });
    }

    if (firebaseInitError || !db) {
      return res.status(500).json({
        error: {
          code: 'FIREBASE_INIT_ERROR',
          message: firebaseInitError?.message || 'Firestore not initialized',
        },
      });
    }

    if (parts.length === 1) {
      switch (parts[0]) {
        case 'alerts': return (await import('./_handlers/alerts.js')).default(req, res);
        case 'profiles': return (await import('./_handlers/profiles.js')).default(req, res);
        case 'overview': return (await import('./_handlers/overview.js')).default(req, res);
        case 'inventory': return (await import('./_handlers/inventory.js')).default(req, res);
        case 'warehouses': return (await import('./_handlers/warehouses.js')).default(req, res);
        case 'shipments': return (await import('./_handlers/shipments.js')).default(req, res);
        case 'replacements': return (await import('./_handlers/replacements.js')).default(req, res);
        case 'report': return (await import('./_handlers/report.js')).default(req, res);
        default: break;
      }
    }

    if (parts.length === 2) {
      if (parts[0] === 'auth' && parts[1] === 'me') return (await import('./_handlers/authMe.js')).default(req, res);
      if (parts[0] === 'admin' && parts[1] === 'overview') return (await import('./_handlers/adminOverview.js')).default(req, res);
      if (parts[0] === 'admin' && parts[1] === 'users') return (await import('./_handlers/adminUsers.js')).default(req, res);
    }

    if (parts.length === 3) {
      if (parts[0] === 'devices' && parts[2] === 'profile') {
        req.query = { ...(req.query || {}), device_id: decodeURIComponent(parts[1]) };
        return (await import('./_handlers/deviceProfile.js')).default(req, res);
      }
      if (parts[0] === 'devices' && parts[2] === 'buzzer') {
        req.query = { ...(req.query || {}), device_id: decodeURIComponent(parts[1]) };
        return (await import('./_handlers/deviceBuzzer.js')).default(req, res);
      }
      if (parts[0] === 'replacements' && parts[2] === 'allocate') {
        req.query = { ...(req.query || {}), id: decodeURIComponent(parts[1]) };
        return (await import('./_handlers/replacementAllocate.js')).default(req, res);
      }
    }

    return res.status(404).json({ error: { code: 'NOT_FOUND', message: `Unknown API route: /api/${rawPath}` } });
  } catch (err) {
    if (err.status === 401 || err.status === 403) return res.status(err.status).json({ error: { code: err.status === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN', message: err.message } });
    console.error('[api/[...route]] Unhandled error:', err);
    return res.status(500).json({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: err?.message || String(err),
      },
    });
  }
}
