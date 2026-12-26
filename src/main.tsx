import { lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { setWorkerUrl } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import mapLibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import './index.css'
import './city-atlas.css'
import App from './App'
import { isEmbed } from './lib/embed'
import { ErrorBoundary } from './components/ErrorBoundary'

// MapLibre v6 is ESM-only. Vite must bundle the worker and its shared module
// into one self-contained asset or production maps mount without requesting tiles.
setWorkerUrl(mapLibreWorkerUrl)

// Web fonts arrive when they arrive (see index.html); the page never waits.
const webfonts = document.getElementById('webfonts') as HTMLLinkElement | null
if (webfonts) {
  const use = () => { webfonts.media = 'all' }
  if (webfonts.sheet) use()
  else webfonts.addEventListener('load', use)
}

// One city inside someone else's page. Only this path may be framed (public/_headers).
const EmbedView = lazy(() => import('./components/EmbedView'))

// StrictMode intentionally omitted — imperative map libraries (Mapbox GL JS)
// do not tolerate the double-mount dev behaviour and produce duplicate canvas instances.
createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    {isEmbed(location.pathname) ? <Suspense fallback={null}><EmbedView /></Suspense> : <App />}
  </ErrorBoundary>,
)

// Register service worker for PWA — only in production to avoid dev caching pain
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .catch((err) => console.warn('[sw] registration failed', err))
  })
}

// Self-heal stale shells: if a lazy chunk 404s after a deploy (old index.html
// referencing deleted hashed assets), force a one-time reload so the
// network-first SW serves the fresh shell.
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault()
  const KEY = 'vite-preload-reload'
  // sessionStorage throws in Safari private mode — degrade to always-reload
  try {
    if (!sessionStorage.getItem(KEY)) {
      sessionStorage.setItem(KEY, '1')
      location.reload()
    }
  } catch {
    location.reload()
  }
})
