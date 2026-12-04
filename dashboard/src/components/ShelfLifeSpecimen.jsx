export function ShelfLifeSpecimen({ percent, rateFactor }) {
  const available = percent != null && Number.isFinite(Number(percent));
  const life = available ? Math.max(0, Math.min(100, Number(percent))) : 0;
  const stressed = available && (life < 35 || Number(rateFactor) > 1.2);
  return <section className={`specimen ${stressed ? 'specimen--stressed' : ''}`} style={{ '--life': `${life}%` }}>
    <div><p className="specimen__eyebrow">SHELF-LIFE SPECIMEN</p><p className="specimen__value">{available ? life.toFixed(1) : '—'}<small>{available ? '%' : ''}</small></p><p className="specimen__meta">{rateFactor != null ? `Burn rate ${Number(rateFactor).toFixed(2)}× reference` : 'Awaiting device and profile data'}</p></div>
    <svg viewBox="0 0 180 180" role="img" aria-label={available ? `Estimated shelf life ${life.toFixed(1)} percent` : 'Shelf life unavailable'}><defs><linearGradient id="thermal" x1="0" x2="0" y1="1" y2="0"><stop stopColor="#ff6b2d"/><stop offset="1" stopColor="#c9ff4a"/></linearGradient></defs><path className="specimen__crate" d="M35 43h110v95H35zM35 71h110M61 43v95m58-95v95"/><rect x="39" y={134 - 87 * life / 100} width="102" height={87 * life / 100} fill="url(#thermal)" opacity=".8"/><path className="specimen__crack" d="m92 49-8 29 13 12-12 28 15 18"/></svg>
  </section>;
}
