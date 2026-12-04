import { useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';

export function AuthGate({ children }) {
  const { currentUser, loading, login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  if (import.meta.env.VITE_DISABLE_AUTH === 'true') return children;
  if (loading) return <main className="p-8">Checking your session…</main>;
  if (currentUser) return children;
  async function submit(event) {
    event.preventDefault();
    setError('');
    try { await login(email, password); } catch { setError('Unable to sign in. Check your email and password.'); }
  }
  return <main className="min-h-screen grid place-items-center p-6 bg-[#120f0d] text-white"><form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-2xl border border-white/20 bg-white/10 p-8"><h1 className="text-3xl">ColdChain IQ</h1><p>Sign in to your monitoring workspace.</p><label className="block">Email<input className="block w-full p-2 text-black" type="email" value={email} onChange={e => setEmail(e.target.value)} required /></label><label className="block">Password<input className="block w-full p-2 text-black" type="password" value={password} onChange={e => setPassword(e.target.value)} required /></label>{error && <p role="alert">{error}</p>}<button className="rounded bg-orange-500 px-4 py-2 text-black" type="submit">Sign in</button></form></main>;
}
