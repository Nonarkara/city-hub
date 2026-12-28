/**
 * AboutModal — a dossier card, not a product pitch.
 * Opens from the ABOUT button in the topbar.
 * Follows §12 Nonism: concrete first, philosophy last, no corporate copy.
 */
import { SITE } from '../config/site'
import { useEffect } from 'react'
import { useUIStore } from '../store/uiStore'
import { CITIES } from '../config/cities'
import { InstallWebAppPanel } from './InstallWebAppPanel'
import { PRODUCT_VERSION } from '../lib/city-reading'

const SOURCES = [
  'NASA GIBS', 'USGS', 'Open-Meteo', 'WAQI', 'OpenAQ',
  'GISTDA', 'BMA', 'Traffy Fondue', 'TMD', 'GDELT',
  'NASA FIRMS', 'RainViewer', 'OpenStreetMap', 'Overture Maps', 'OpenFreeMap', 'CityBikes', 'ESA WorldCover',
]

export function AboutModal() {
  const aboutOpen  = useUIStore((s) => s.aboutOpen)
  const setAboutOpen = useUIStore((s) => s.setAboutOpen)

  useEffect(() => {
    if (!aboutOpen) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAboutOpen(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [aboutOpen, setAboutOpen])

  if (!aboutOpen) return null

  return (
    <div className="about-overlay" onClick={() => setAboutOpen(false)}>
      <div className="about-card" role="dialog" aria-modal="true" aria-labelledby="about-title" onClick={(e) => e.stopPropagation()}>
        <button className="about-close" onClick={() => setAboutOpen(false)} aria-label="Close" title="Close About Modal">✕</button>

        <div className="about-brand-plate">
          <img
            className="about-brand-lockup"
            src="/brand/city-hub-lockup.png"
            alt="Dr Non's Cityhub™ — City Intelligence"
          />
        </div>
        <div className="about-eyebrow">OPEN CIVIC INTELLIGENCE</div>
        <div id="about-title" className="about-name">DR NON'S CITYHUB™</div>
        <div className="about-version-line">
          <span className="about-ver">{PRODUCT_VERSION}</span>
          <span className="about-sep">·</span>
          <span className="about-status-chip">BUILD VERIFIED</span>
        </div>

        <div className="about-divider" />

        <div className="about-stats-row">
          <div className="about-stat">
            <div className="about-stat-val">{CITIES.length}</div>
            <div className="about-stat-label">CITIES</div>
          </div>
          <div className="about-stat">
            <div className="about-stat-val">{SOURCES.length}+</div>
            <div className="about-stat-label">SOURCE CATALOG</div>
          </div>
          <div className="about-stat">
            <div className="about-stat-val">0</div>
            <div className="about-stat-label">PAYWALLS</div>
          </div>
          <div className="about-stat">
            <div className="about-stat-val">∞</div>
            <div className="about-stat-label">CITIES POSSIBLE</div>
          </div>
        </div>

        <div className="about-divider" />

        <p className="about-text">
          Version 7 reads the city, not the photograph. The line under the
          title is the finding. Compare, Look, and Research are the actions.
          The argument is in Research.
        </p>
        <p className="about-text">
          Built by <strong>Non Arkara</strong> — architect, urbanist,
          ex-ASEAN smart-city adviser. The point is not the dashboard.
          The point is what the data reveals when you put it all on one screen.
        </p>

        <div className="about-divider" />

        <InstallWebAppPanel />

        <div className="about-divider" />

        <div className="about-sources-label">DATA SOURCES</div>
        <div className="about-sources-grid">
          {SOURCES.map((s) => (
            <span key={s} className="about-source-chip">{s}</span>
          ))}
        </div>

        <div className="about-divider" />

        <div className="about-sources-label">KEYBOARD SHORTCUTS</div>
        <div className="about-keys-grid">
          {[
            ['1–5', 'Switch city'],
            ['G', 'Toggle globe'],
            ['F', 'Forecast'],
            ['S', 'Split compare'],
            ['A / /', 'Ask chatbot'],
            ['Cmd+K', 'Command palette'],
            ['Esc', 'Close panels'],
          ].map(([key, label]) => (
            <div key={key} className="about-key-row">
              <kbd className="about-kbd">{key}</kbd>
              <span className="about-key-label">{label}</span>
            </div>
          ))}
        </div>

        <div className="about-divider" />

        <div className="about-sources-label">LEGAL · IP · DATA</div>
        <div className="about-legal">
          <p>
            <strong>Licence and intellectual property.</strong> The software source
            code is available under the MIT License in the repository. The
            Dr Non's Cityhub™ name, logo, original research methods, written material, and
            design assets remain the intellectual property of
            Non&nbsp;Arkaraprasertkul (Dr&nbsp;Non&nbsp;Arkara) unless separately
            licensed. Third-party data and map content retain their providers'
            respective terms.
          </p>
          <p>
            <strong>Privacy — GDPR &amp; PDPA.</strong> The city layers use public and
            aggregate data. The app sets no advertising cookies and does not sell user
            data. When Firebase is configured, selected product interactions may be
            recorded as aggregate usage events; deployment operators remain responsible
            for consent, retention, and access controls.
          </p>
          <p>
            <strong>Systems.</strong> Built and self-hosted by Dr&nbsp;Non — a static
            client (React + Vite) delivered at the edge via Cloudflare Pages, with live
            data proxied through a single Cloudflare Worker. The open data sources listed
            above remain the property of their respective providers and are used under
            their public terms. Map labels and searched places use OpenStreetMap data
            © OpenStreetMap contributors, with labels served by CARTO. Building outlines in
            Figure-ground, Green and 3D are © OpenStreetMap contributors and Overture Maps
            Foundation, with data from Esri Community Maps and the Instituto Geográfico
            Nacional de España, some of them traced by Microsoft and Google from satellite
            images.
            Movement measures walks on the street network of Overture Maps and shows stops
            from OpenFreeMap, both © OpenStreetMap contributors. Live positions come from
            PID and Golemio (Prague), Sofia Traffic, TPBI (Bucharest), ZTM and mkuran.pl
            (Warsaw), Tallinn Transport, stops.lt (Vilnius), LTA and data.gov.sg (Singapore
            taxis), and CityBikes for Bicing, MOL Bubi, BicikeLJ and Bike Brasília.
            Everyone walks at 4.8 km/h; ground within 50 m of a street counts as reached;
            hills and waiting to cross are left out. The share reached and the detour are the
            middle value of walks from up to 30 corners within 300 m of the centre, with the
            range the middle half falls in; the drawing shows the walk from the centre itself.
            Each listed city’s centre is a named place in OpenStreetMap. Stops less than 60 m apart count as one.
            Green is © ESA WorldCover project 2021, containing modified Copernicus Sentinel
            data, served by Microsoft Planetary Computer. It counts trees, grass and shrubs
            in 10 m squares, private gardens included; small street trees are missed.
          </p>
        </div>

        <div className="about-divider" />

        <div className="about-footer-row">
          <a
            className="about-link"
            href={`mailto:${SITE.contact}`}
          >{SITE.contact}</a>
          <a
            className="about-link"
            href="https://www.linkedin.com/in/drnon/"
            target="_blank"
            rel="noreferrer"
          >linkedin.com/in/drnon <span className="ext-icon" aria-hidden>↗</span></a>
          <a className="about-link" href="/use">Put a city on your own page</a>
        </div>

        <div className="about-footer-row">
          <span className="about-footer-dim">{new URL(SITE.url).host}</span>
          <span className="about-footer-dim">self-hosted · © 2026 Non Arkaraprasertkul</span>
        </div>
      </div>
    </div>
  )
}
