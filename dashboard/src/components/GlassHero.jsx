import { RefreshCw } from 'lucide-react';
import { ShelfLifeSpecimen } from './ShelfLifeSpecimen.jsx';

export function GlassHero({ deviceId, reading, shelfLife, online, stale, onRefresh, refreshing }) {
  const temp = reading?.temp_c == null ? null : Number(reading.temp_c);
  return <section className="glass-hero" aria-label="Device overview">
    <div className="glass-hero__ambient" aria-hidden="true"><span/><span/><span/></div>
    <div className="glass-hero__copy">
      <p className="glass-kicker"><span className={online ? 'glass-dot is-live' : 'glass-dot'} /> COLDCHAIN IQ / {deviceId}</p>
      <h2>Every degree<br/><em>has a story.</em></h2>
      <p className="glass-hero__description">A clearer view of the conditions that protect your cargo.</p>
      <div className="glass-hero__status"><span>{online ? 'LIVE TELEMETRY' : stale ? 'STALE READING' : 'DEVICE OFFLINE'}</span><button type="button" onClick={onRefresh} disabled={refreshing} aria-label="Refresh overview"><RefreshCw size={15} className={refreshing ? 'animate-spin' : ''}/></button></div>
    </div>
    <div className="glass-hero__visual">
      <div className="glass-orbit" aria-hidden="true"><i/><i/><i/></div>
      <div className="glass-temperature"><span>STORAGE TEMPERATURE</span><strong>{Number.isFinite(temp) ? temp.toFixed(1) : '—'}<small>°C</small></strong><span>{reading?.ts ? `LAST READING ${new Date(reading.ts * 1000).toLocaleTimeString()}` : 'AWAITING SENSOR DATA'}</span></div>
      <ShelfLifeSpecimen percent={shelfLife?.remaining_life_percent} rateFactor={shelfLife?.rate_factor}/>
    </div>
  </section>;
}
