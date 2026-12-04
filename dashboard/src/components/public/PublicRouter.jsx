import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext.jsx';
import { Landing } from './Landing.jsx';
import { AuthPage } from './AuthPage.jsx';
import './public.css';

export function PublicRouter({ children }) {
  const [path, setPath] = useState(window.location.pathname.replace(/\/$/, '') || '/');
  const { currentUser, loading } = useAuth();
  useEffect(() => { const onPop = () => setPath(window.location.pathname.replace(/\/$/, '') || '/'); window.addEventListener('popstate', onPop); return () => window.removeEventListener('popstate', onPop); }, []);
  const navigate = target => { window.history.pushState({}, '', target); setPath(target); window.scrollTo(0, 0); };
  if (path === '/') return import.meta.env.VITE_DISABLE_AUTH === 'true' ? children : <Landing navigate={navigate}/>;
  if (path === '/login' || path === '/signup' || path === '/forgot-password') return <AuthPage key={path} mode={path === '/forgot-password' ? 'forgot' : path.slice(1)} navigate={navigate}/>;
  if (path === '/dashboard') { if (import.meta.env.VITE_DISABLE_AUTH === 'true') return children; if (loading) return <main className="public-auth">Checking your session…</main>; return currentUser ? children : <AuthPage mode="login" navigate={navigate}/>; }
  return <main className="public-auth"><div className="public-auth-card"><p className="public-eyebrow">404 / OUT OF RANGE</p><h1>Page not found.</h1><p>This route isn’t on the map.</p><button className="public-btn primary" onClick={() => navigate('/')}>Return home</button></div></main>;
}
