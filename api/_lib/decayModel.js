/**
 * api/_lib/decayModel.js — Pure Arrhenius / Q10 & Dual-Modal SRI functions.
 * Exact port of backend/src/services/decayModel.js for serverless execution.
 */

const R = 8.314; // J/(mol·K) — universal gas constant

export function computeRateFactor(
  tempC,
  profile,
  model = process.env.DECAY_MODEL ?? 'arrhenius',
) {
  const { t_ref_c, ea_kj_per_mol, q10 } = profile;
  const t_c = Number(tempC);

  if (model === 'q10') {
    return Math.pow(Number(q10), (t_c - Number(t_ref_c)) / 10);
  }

  const eaJ = Number(ea_kj_per_mol) * 1000;
  const tRefK = Number(t_ref_c) + 273.15;
  const tK = t_c + 273.15;
  return Math.exp((eaJ / R) * (1 / tRefK - 1 / tK));
}

export function applyReading(state, reading, profile, opts = {}) {
  const maxGapS = opts.maxGapS ?? parseInt(process.env.MAX_GAP_S ?? '600', 10);
  const model = opts.model ?? (process.env.DECAY_MODEL ?? 'arrhenius');

  const { ts, temp_c } = reading;
  const { last_ts, consumed_life_hours } = state;
  const rateFactor = computeRateFactor(temp_c, profile, model);

  if (last_ts === 0) {
    return {
      consumed_life_hours,
      last_ts: ts,
      last_rate_factor: rateFactor,
    };
  }

  const dtSeconds = ts - last_ts;
  if (dtSeconds <= 0) {
    return { ...state, last_rate_factor: rateFactor };
  }

  const dtHours = Math.min(dtSeconds, maxGapS) / 3600;
  const added = rateFactor * dtHours;

  return {
    consumed_life_hours: Number(consumed_life_hours) + added,
    last_ts: ts,
    last_rate_factor: rateFactor,
  };
}

export function computeRemaining(consumedHours, profile) {
  const total = Number(profile.shelf_life_hours_at_ref);
  const remaining = Math.max(0, total - consumedHours);
  const percent = (remaining / total) * 100;
  return {
    remaining_life_hours: Math.round(remaining * 10000) / 10000,
    remaining_life_percent: Math.min(100, Math.round(percent * 100) / 100),
  };
}

export function recomputeFromReadings(readings, profile, opts = {}) {
  const sorted = opts.sortFirst
    ? [...readings].sort((a, b) => a.ts - b.ts)
    : readings;

  let state = { consumed_life_hours: 0, last_ts: 0, last_rate_factor: 1.0 };
  for (const r of sorted) {
    state = applyReading(state, r, profile, opts);
  }
  return state;
}

export function computeSpoilageRiskIndex(reading, profile, shelfLife = null) {
  if (!reading || !profile) return null;

  const tempC = Number(reading.temp_c);
  const vocRaw = Number(reading.voc_raw ?? 0);
  const tMin = Number(profile.t_min_c);
  const tMax = Number(profile.t_max_c);
  const vocBaseline = Number(profile.voc_baseline ?? 500);
  const vocSpoilDelta = Math.max(1, Number(profile.voc_spoil_delta ?? 800));

  let excursionPenalty = 0;
  if (tempC > tMax) {
    const deltaT = tempC - tMax;
    const rateFactor = shelfLife?.rate_factor ?? computeRateFactor(tempC, profile);
    excursionPenalty = Math.min(60, deltaT * 4.0) + Math.min(30, Math.max(0, rateFactor - 1.0) * 8.0);
  } else if (tempC < tMin) {
    const deltaT = tMin - tempC;
    excursionPenalty = Math.min(70, deltaT * 12.0);
  }

  const consumedPct = shelfLife?.remaining_life_percent != null
    ? Math.max(0, 100 - Number(shelfLife.remaining_life_percent))
    : 0;

  const thermalComponent = Math.min(100, (consumedPct * 0.4) + excursionPenalty);

  const deltaVoc = Math.max(0, vocRaw - vocBaseline);
  const gasComponent = Math.min(100, (deltaVoc / vocSpoilDelta) * 100);

  let synergyFactor = 1.0;
  if (thermalComponent > 25 && gasComponent > 25) {
    synergyFactor = 1.0 + Math.min(0.35, ((thermalComponent * gasComponent) / 10000) * 0.5);
  }

  const baseScore = (0.55 * thermalComponent) + (0.45 * gasComponent);
  const rawScore = baseScore * synergyFactor;
  const sriScore = Math.min(100, Math.round(rawScore * 10) / 10);

  let level = 'nominal';
  let statusLabel = 'OPTIMAL INTEGRITY';
  let details = 'Product biological envelope verified within safe reference bounds';

  if (sriScore >= 75) {
    level = 'critical';
    statusLabel = 'CRITICAL SPOILAGE HAZARD';
    details = 'Active volatile biomarker breakthrough detected co-occurring with thermal degradation';
  } else if (sriScore >= 50) {
    level = 'moderate';
    statusLabel = 'ELEVATED SPOILAGE RISK';
    details = 'Early metabolic volatile emissions or safe thermal envelope breached';
  } else if (sriScore >= 25) {
    level = 'low';
    statusLabel = 'STABLE / AGING';
    details = 'Nominal Arrhenius kinetic degradation under active monitoring';
  }

  return {
    sri_score: sriScore,
    level,
    status_label: statusLabel,
    thermal_component: Math.round(thermalComponent * 10) / 10,
    gas_component: Math.round(gasComponent * 10) / 10,
    synergy_factor: Math.round(synergyFactor * 100) / 100,
    details,
  };
}
