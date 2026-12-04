/**
 * useDeviceStream.js
 *
 * Realtime telemetry hook:
 * - In production (Firebase configured), subscribes directly to Firestore via onSnapshot
 *   for device status, readings (last 200), and alerts (last 50). No SSE needed.
 * - In local legacy mode (when VITE_FIREBASE_API_KEY is unset), falls back to SSE /api/stream.
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { collection, doc, query, orderBy, limit, onSnapshot } from 'firebase/firestore';
import { db } from '../config/firebase.js';
import { apiUrl } from '../utils/api.js';

const MAX_HISTORY = 200;
const INITIAL_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 30000;
const USE_FIRESTORE_REALTIME = Boolean(import.meta.env.VITE_FIREBASE_API_KEY) && import.meta.env.VITE_DISABLE_AUTH !== 'true';

export function useDeviceStream(deviceId) {
  const [readings, setReadings] = useState([]);
  const [status, setStatus] = useState(null);
  const [alerts, setAlerts] = useState([]);
  const [activeAlert, setActiveAlert] = useState(null);
  const [connState, setConnState] = useState('connecting');
  const [profiles, setProfiles] = useState([]);

  const esRef = useRef(null);
  const backoffRef = useRef(INITIAL_BACKOFF_MS);
  const retryRef = useRef(null);
  const mountedRef = useRef(true);

  const fetchInitialStatus = useCallback(async () => {
    if (!deviceId) return;
    try {
      const res = await fetch(apiUrl(`/api/status?device_id=${encodeURIComponent(deviceId)}`));
      if (!res.ok) return;
      const data = await res.json();
      if (!mountedRef.current) return;
      setStatus(data);
      setActiveAlert(data.active_alert ?? null);
      if (data.latest_reading) {
        const latestNorm = normalizeReading(data.latest_reading);
        setReadings(prev => {
          if (prev.length > 0 && prev[prev.length - 1].seq === latestNorm.seq) return prev;
          const next = [...prev, latestNorm];
          return next.length > MAX_HISTORY ? next.slice(-MAX_HISTORY) : next;
        });
      }
      setConnState('live');
    } catch (_) { /* ignore */ }
  }, [deviceId]);

  const fetchInitialReadings = useCallback(async () => {
    if (!deviceId) return;
    try {
      const res = await fetch(apiUrl(`/api/readings?device_id=${encodeURIComponent(deviceId)}&limit=100`));
      if (!res.ok) return;
      const data = await res.json();
      if (!mountedRef.current) return;
      const normalized = (data.readings || []).map(normalizeReading);
      setReadings(normalized.slice(-MAX_HISTORY));
    } catch (_) { /* ignore */ }
  }, [deviceId]);

  const fetchAlerts = useCallback(async () => {
    if (!deviceId) return;
    try {
      const res = await fetch(apiUrl(`/api/alerts?device_id=${encodeURIComponent(deviceId)}&limit=50`));
      if (!res.ok) return;
      const data = await res.json();
      if (!mountedRef.current) return;
      setAlerts(data.alerts || []);
    } catch (_) { /* ignore */ }
  }, [deviceId]);

  const fetchProfiles = useCallback(async () => {
    try {
      const res = await fetch(apiUrl('/api/profiles'));
      if (!res.ok) return;
      const data = await res.json();
      if (!mountedRef.current) return;
      setProfiles(data.profiles || []);
    } catch (_) { /* ignore */ }
  }, []);

  // Legacy SSE fallback when Firebase client config is not present
  const openLegacyStream = useCallback(() => {
    if (!deviceId || !mountedRef.current || USE_FIRESTORE_REALTIME) return;

    setConnState('connecting');
    const es = new EventSource(apiUrl(`/api/stream?device_id=${encodeURIComponent(deviceId)}`));
    esRef.current = es;

    es.onopen = () => {
      if (!mountedRef.current) return;
      backoffRef.current = INITIAL_BACKOFF_MS;
      setConnState('live');
    };

    es.addEventListener('reading', (e) => {
      if (!mountedRef.current) return;
      try {
        const r = normalizeReading(JSON.parse(e.data));
        setReadings(prev => {
          const next = [...prev, r];
          return next.length > MAX_HISTORY ? next.slice(-MAX_HISTORY) : next;
        });
      } catch (_) {}
    });

    es.addEventListener('status', (e) => {
      if (!mountedRef.current) return;
      try {
        const s = JSON.parse(e.data);
        setStatus(prev => ({ ...(prev || {}), ...s }));
        setActiveAlert(s.active_alert ?? null);
      } catch (_) {}
    });

    es.addEventListener('alert', (e) => {
      if (!mountedRef.current) return;
      try {
        const alertEvent = JSON.parse(e.data);
        fetchAlerts();
        if (alertEvent.action === 'opened' || alertEvent.action === 'escalated') {
          setActiveAlert(alertEvent);
        } else if (alertEvent.action === 'closed') {
          setActiveAlert(prev => (prev && prev.id === alertEvent.alert_id ? null : prev));
        }
      } catch (_) {}
    });

    es.onerror = () => {
      if (!mountedRef.current) return;
      es.close();
      esRef.current = null;
      setConnState('reconnecting');
      const delay = Math.min(backoffRef.current, MAX_BACKOFF_MS);
      backoffRef.current = Math.min(backoffRef.current * 2, MAX_BACKOFF_MS);
      retryRef.current = setTimeout(openLegacyStream, delay);
    };
  }, [deviceId, fetchAlerts]);

  useEffect(() => {
    mountedRef.current = true;
    backoffRef.current = INITIAL_BACKOFF_MS;

    if (!deviceId) return undefined;

    fetchProfiles();
    fetchInitialStatus();
    fetchInitialReadings();
    fetchAlerts();

    if (USE_FIRESTORE_REALTIME) {
      setConnState('connecting');
      const deviceRef = doc(db, 'devices', deviceId);
      const readingsQuery = query(collection(db, 'devices', deviceId, 'readings'), orderBy('ts', 'desc'), limit(MAX_HISTORY));
      const alertsQuery = query(collection(db, 'devices', deviceId, 'alerts'), orderBy('started_at', 'desc'), limit(50));
      let fallbackTimer = null;

      const startRealtimePollFallback = () => {
        if (fallbackTimer || !mountedRef.current) return;
        fallbackTimer = setInterval(() => {
          if (!mountedRef.current) return;
          fetchInitialStatus();
        }, 5000);
      };

      const unsubDevice = onSnapshot(
        deviceRef,
        (snap) => {
          if (!mountedRef.current) return;
          setConnState('live');
          if (!snap.exists()) return;
          const data = snap.data();
          const nowSec = Math.floor(Date.now() / 1000);
          const lastSeen = Math.max(Number(data.last_received_at || 0), Number(data.last_ts || 0));
          const mapped = {
            device_id: deviceId,
            online: lastSeen > 0 && nowSec - lastSeen <= 30,
            last_seen_ts: lastSeen,
            latest_reading: data.latest_reading ? normalizeReading(data.latest_reading) : null,
            shelf_life: data.shelf_life || null,
            spoilage_risk: data.spoilage_risk || null,
            active_alert: data.active_alert || null,
            product_profile: data.product_profile || null,
            buffered_recovered_count: data.buffered_recovered_count || 0,
          };
          setStatus(mapped);
          setActiveAlert(data.active_alert ?? null);
        },
        () => {
          if (mountedRef.current) startRealtimePollFallback();
        },
      );

      const unsubReadings = onSnapshot(
        readingsQuery,
        (snap) => {
          if (!mountedRef.current) return;
          const list = snap.docs.map(d => normalizeReading(d.data())).reverse();
          setReadings(list);
        },
        () => {
          if (mountedRef.current) startRealtimePollFallback();
        },
      );

      const unsubAlerts = onSnapshot(
        alertsQuery,
        (snap) => {
          if (!mountedRef.current) return;
          const list = snap.docs.map(d => {
            const a = d.data();
            const duration_s = a.ended_at != null && a.started_at != null
              ? Math.max(0, Number(a.ended_at) - Number(a.started_at))
              : null;
            return {
              id: d.id,
              ...a,
              duration_s,
              peak_value: a.peak_value != null ? Number(a.peak_value) : null,
            };
          });
          setAlerts(list);
        },
        () => {
          if (mountedRef.current) startRealtimePollFallback();
        },
      );

      return () => {
        mountedRef.current = false;
        if (fallbackTimer) clearInterval(fallbackTimer);
        unsubDevice();
        unsubReadings();
        unsubAlerts();
      };
    }

    openLegacyStream();
    return () => {
      mountedRef.current = false;
      if (esRef.current) { esRef.current.close(); esRef.current = null; }
      if (retryRef.current) clearTimeout(retryRef.current);
    };
  }, [deviceId, fetchInitialStatus, fetchInitialReadings, fetchAlerts, fetchProfiles, openLegacyStream]);

  return { readings, status, alerts, activeAlert, connState, profiles, refetchAlerts: fetchAlerts };
}

function normalizeReading(r) {
  return {
    ...r,
    temp_c: Number(r.temp_c),
    humidity: r.humidity != null ? Number(r.humidity) : null,
    voc_raw: r.voc_raw != null ? Number(r.voc_raw) : 0,
    buffered: Boolean(r.buffered === true || r.buffered === 1),
    ts: Number(r.ts),
  };
}
