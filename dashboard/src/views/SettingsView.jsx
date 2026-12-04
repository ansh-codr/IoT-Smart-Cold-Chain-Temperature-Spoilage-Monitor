import { GlassCard } from '../components/glass/Primitives.jsx';

export function SettingsView({ userProfile }) {
  return <GlassCard className="max-w-xl space-y-4"><div><h2>Organization &amp; Node Settings</h2><p className="glass-label">Current workspace configuration</p></div><label className="block">Active Organization<input className="w-full bg-transparent border border-current rounded-lg p-2.5" disabled value={userProfile?.active_organization?.org_name || 'Apex Pharma & Cold Logistics'} /></label><label className="block">Kinetics Model<input className="w-full bg-transparent border border-current rounded-lg p-2.5" disabled value="Arrhenius Physical Kinetics (Ea / R · T)" /></label></GlassCard>;
}
