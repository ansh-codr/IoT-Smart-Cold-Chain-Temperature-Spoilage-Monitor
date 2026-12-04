import { Bell, Moon, Sun, X } from 'lucide-react';
import { GlassButton } from './Primitives.jsx';

export function ShellControls({ theme, onToggleTheme, onAlerts, alertCount }) {
  return <div className="glass-shell-controls"><GlassButton onClick={onAlerts} aria-label={`Alerts: ${alertCount} active`} title="Open alerts"><Bell size={17}/>{alertCount > 0 && <span>{alertCount}</span>}</GlassButton><GlassButton onClick={onToggleTheme} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} title="Toggle theme">{theme === 'dark' ? <Sun size={17}/> : <Moon size={17}/>}</GlassButton></div>;
}
export function MobileDrawer({ open, onClose, children }) {
  if (!open) return null;
  return <div className="glass-drawer-backdrop" onClick={onClose}><div className="glass-drawer" role="dialog" aria-modal="true" aria-label="Navigation" onClick={event => event.stopPropagation()}><GlassButton className="glass-drawer-close" onClick={onClose} aria-label="Close navigation"><X size={18}/></GlassButton>{children}</div></div>;
}
