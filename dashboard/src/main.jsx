import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './index.css'
import { auth } from './config/firebase.js'
import { API_BASE } from './utils/api.js'

// Only attach credentials to the configured API origin, never third-party requests.
const originalFetch = window.fetch.bind(window)
window.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, window.location.href)
  const configuredOrigin = new URL(API_BASE || '/', window.location.href).origin
  if (url.origin === configuredOrigin && url.pathname.startsWith('/api/') && auth.currentUser) {
    const headers = new Headers(input instanceof Request ? input.headers : undefined)
    new Headers(init.headers).forEach((value, key) => headers.set(key, value))
    headers.set('Authorization', `Bearer ${await auth.currentUser.getIdToken()}`)
    return originalFetch(input, { ...init, headers })
  }
  return originalFetch(input, init)
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
