import { useState } from 'react';
import { sendPasswordResetEmail, sendEmailVerification } from 'firebase/auth';
import { auth } from '../../config/firebase.js';
import { useAuth } from '../../context/AuthContext.jsx';

export function AuthPage({ mode, navigate }) {
  const { login, register } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      if (mode === 'forgot') { await sendPasswordResetEmail(auth, email); setMessage('If this account exists, a reset email will be sent.'); }
      else if (mode === 'signup') { const result = await register(email, password); await sendEmailVerification(result.user); setMessage('Account created. Check your email for verification.'); }
      else { await login(email, password); navigate('/dashboard'); }
    } catch (error) { setMessage(error.code === 'auth/weak-password' ? 'Use a password of at least 6 characters.' : 'Unable to complete the request. Check your details and try again.'); }
    finally { setBusy(false); }
  }
  const title = mode === 'signup' ? 'Create your account.' : mode === 'forgot' ? 'Reset your password.' : 'Welcome back.';
  return <main className="public-auth"><button className="public-brand" onClick={() => navigate('/')}>❄ COLDCHAIN IQ</button><form className="public-auth-card" onSubmit={submit}><p className="public-eyebrow">YOUR COLD CHAIN, CONNECTED</p><h1>{title}</h1><p>Access your monitoring workspace.</p><label>Email<input type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} required /></label>{mode !== 'forgot' && <label>Password<input type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} value={password} onChange={e => setPassword(e.target.value)} required minLength={6}/></label>}{message && <p role="status">{message}</p>}<button className="public-btn primary" type="submit" disabled={busy}>{busy ? 'Please wait…' : mode === 'signup' ? 'Create account' : mode === 'forgot' ? 'Send reset link' : 'Sign in'}</button><div className="auth-links">{mode === 'signup' && auth.currentUser && <button type="button" onClick={() => navigate('/dashboard')}>Open dashboard</button>}{mode !== 'login' && <button type="button" onClick={() => navigate('/login')}>Sign in</button>}{mode !== 'signup' && <button type="button" onClick={() => navigate('/signup')}>Create account</button>}{mode === 'login' && <button type="button" onClick={() => navigate('/forgot-password')}>Forgot password?</button>}</div></form></main>;
}
