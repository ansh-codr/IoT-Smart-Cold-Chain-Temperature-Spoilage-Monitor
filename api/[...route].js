import { db, firebaseInitError } from './_firebase.js';
import alertsHandler from './_handlers/alerts.js';
import profilesHandler from './_handlers/profiles.js';
import overviewHandler from './_handlers/overview.js';
import inventoryHandler from './_handlers/inventory.js';
import warehousesHandler from './_handlers/warehouses.js';
import shipmentsHandler from './_handlers/shipments.js';
import replacementsHandler from './_handlers/replacements.js';
import replacementAllocateHandler from './_handlers/replacementAllocate.js';
import reportHandler from './_handlers/report.js';
import authMeHandler from './_handlers/authMe.js';
import adminOverviewHandler from './_handlers/adminOverview.js';
import adminUsersHandler from './_handlers/adminUsers.js';
import deviceProfileHandler from './_handlers/deviceProfile.js';
import deviceBuzzerHandler from './_handlers/deviceBuzzer.js';

export default async function handler(req, res) {
  const rawPath = (req.url || '').split('?')[0].replace(/^\/api\/?/, '').replace(/\/+$/, '');
  const parts = rawPath ? rawPath.split('/') : [];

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
      case 'alerts': return alertsHandler(req, res);
      case 'profiles': return profilesHandler(req, res);
      case 'overview': return overviewHandler(req, res);
      case 'inventory': return inventoryHandler(req, res);
      case 'warehouses': return warehousesHandler(req, res);
      case 'shipments': return shipmentsHandler(req, res);
      case 'replacements': return replacementsHandler(req, res);
      case 'report': return reportHandler(req, res);
      default: break;
    }
  }

  if (parts.length === 2) {
    if (parts[0] === 'auth' && parts[1] === 'me') return authMeHandler(req, res);
    if (parts[0] === 'admin' && parts[1] === 'overview') return adminOverviewHandler(req, res);
    if (parts[0] === 'admin' && parts[1] === 'users') return adminUsersHandler(req, res);
  }

  if (parts.length === 3) {
    if (parts[0] === 'devices' && parts[2] === 'profile') {
      req.query = { ...(req.query || {}), device_id: decodeURIComponent(parts[1]) };
      return deviceProfileHandler(req, res);
    }
    if (parts[0] === 'devices' && parts[2] === 'buzzer') {
      req.query = { ...(req.query || {}), device_id: decodeURIComponent(parts[1]) };
      return deviceBuzzerHandler(req, res);
    }
    if (parts[0] === 'replacements' && parts[2] === 'allocate') {
      req.query = { ...(req.query || {}), id: decodeURIComponent(parts[1]) };
      return replacementAllocateHandler(req, res);
    }
  }

  return res.status(404).json({ error: { code: 'NOT_FOUND', message: `Unknown API route: /api/${rawPath}` } });
}
