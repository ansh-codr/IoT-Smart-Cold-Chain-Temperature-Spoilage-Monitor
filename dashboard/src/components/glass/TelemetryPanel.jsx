import { LineChart, Line, ResponsiveContainer } from 'recharts';
import { GlassCard } from './Primitives.jsx';

export function TelemetryPanel({ reading, shelfLife, readings = [], online }) {
  const percent = shelfLife?.remaining_life_percent;
  const safePercent = percent == null ? null : Math.max(0, Math.min(100, Number(percent)));
  const points = readings.filter(r => r.temp_c != null).slice(-30);
  return <div className="telemetry-panel">
    <GlassCard className="telemetry-reading"><div className="telemetry-heading"><span>STORAGE TEMPERATURE</span><span>{online ? '● LIVE' : '○ OFFLINE'}</span></div><div className="telemetry-temperature">{reading?.temp_c == null ? '—' : Number(reading.temp_c).toFixed(1)}<small>°C</small></div><p>{reading?.ts ? `Last reading ${new Date(reading.ts * 1000).toLocaleString()}` : 'Waiting for the first sensor reading'}</p>{points.length > 1 && <div className="telemetry-spark" aria-label="Recent temperature trend"><ResponsiveContainer width="100%" height="100%"><LineChart data={points}><Line dataKey="temp_c" stroke="var(--ember)" strokeWidth={2} dot={false} isAnimationActive={false}/></LineChart></ResponsiveContainer></div>}</GlassCard>
    <GlassCard className="telemetry-life"><span>SHELF LIFE REMAINING</span><div className="telemetry-ring" style={{ '--ring': `${safePercent ?? 0}%` }} role="img" aria-label={safePercent == null ? 'Shelf life unavailable' : `Shelf life ${safePercent.toFixed(1)} percent`}><strong>{safePercent == null ? '—' : `${safePercent.toFixed(0)}%`}</strong></div><p>{shelfLife?.remaining_life_hours != null ? `${Number(shelfLife.remaining_life_hours).toFixed(1)} hours remaining` : 'Awaiting product profile'}</p></GlassCard>
  </div>;
}
