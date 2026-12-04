import { useEffect } from 'react';

export function GlassCard({ as: Tag = 'section', className = '', children, ...props }) {
  return <Tag className={`glass-card ${className}`} {...props}>{children}</Tag>;
}
export function GlassButton({ className = '', children, ...props }) {
  return <button className={`glass-button ${className}`} {...props}>{children}</button>;
}
export function StatCard({ label, value, detail }) {
  return <GlassCard><span className="glass-label">{label}</span><strong className="glass-stat">{value ?? '—'}</strong>{detail && <p>{detail}</p>}</GlassCard>;
}
export function ChartCard({ title, children }) {
  return <GlassCard><h2>{title}</h2>{children}</GlassCard>;
}
export function Modal({ open, title, onClose, children }) {
  useEffect(() => {
    if (!open) return undefined;
    const listener = e => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [open, onClose]);
  if (!open) return null;
  return <div className="glass-modal-backdrop"><div role="dialog" aria-modal="true" aria-label={title} className="glass-modal glass-card"><header><h2>{title}</h2><GlassButton onClick={onClose} aria-label="Close">×</GlassButton></header>{children}</div></div>;
}
export function Toast({ children, type = 'status' }) { return <div className="glass-toast" role={type}>{children}</div>; }
export function Skeleton({ label = 'Loading' }) { return <div className="glass-skeleton" role="status" aria-label={label}/>; }
