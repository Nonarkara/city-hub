# Use Cityhub in your own project

Two ways. Pick the first unless you need to change the code.

## 1. Show a city on your page (no fork)

Open [hub.nonarkara.org](https://hub.nonarkara.org), set up the cities and layers, press **Embed**, paste the lines. The options are listed under "Embed" in [README.md](README.md). Keep the credit line.

## 2. Run your own copy

Needs Node 22 or newer. No key is needed to start.

```bash
git clone https://github.com/Nonarkara/city-hub.git my-city-hub
cd my-city-hub
npm ci
npm run dev
```

### Make it yours, before you publish

1. Edit every line of [src/config/site.ts](src/config/site.ts): your address, your contact email, your Pages project names, and `alsoAt`. Delete any address in `alsoAt` that is not yours (`[]` is fine), or your proxy will answer it. OpenStreetMap's free search and map-query services require that your app names itself; this file is how it does.
2. Cities live in [src/config/cities.ts](src/config/cities.ts). After adding one, run `npm run bake:measures` so it joins the city comparison (needs `npx playwright install chromium` once).
3. Give it your own name and picture; "Cityhub" and the logo are not yours to use. They are in `index.html` (title, link preview, `public/og-image.jpg`), `src/lib/embed.ts`, `src/components/AboutModal.tsx`, `src/components/ResearchPanel.tsx` and the top bar (search `src` for `Cityhub`). One browser test, `tests-e2e/topbar-fit.spec.ts`, expects the name, so change it too. Keep the copyright notice (see [LICENSE](LICENSE)) and the data credits on screen.
4. Keys are optional. Copy `.env.example` to `.env.local` and fill only what you have. Never commit it. Anything starting `VITE_` is readable by every visitor, so restrict those keys to your address.
5. Cloud chat and visit counts are off in your copy. To turn them on, set your own `VITE_FIREBASE_*` values (see `.env.example`).

### Check, test, publish

| Command | What it does | Needs |
| --- | --- | --- |
| `npm run verify` | Type check, build, unit tests, design check | about a minute |
| `npm run test:e2e:fast` | Clicks through the real app in a browser | network, `npx playwright install chromium webkit` once |
| `PAGES_PROJECT=my-city-hub npm run deploy` | Runs `verify`, publishes to Cloudflare Pages, confirms the live site serves this build | a Cloudflare account |

First publish only:

```bash
npx wrangler login
npx wrangler pages project create my-city-hub --production-branch main
```

`npm run deploy` refuses to run with uncommitted changes or while behind the shared branch, and has no project name built in. It checks `https://<project>.pages.dev`; if Cloudflare gave you a different address, or you use your own domain, add `LIVE_URL=https://...`. It does not run the browser tests; run them yourself before a release that changes what people see.

Every push and pull request on GitHub builds and runs the unit tests (`.github/workflows/ci.yml`).

### Optional proxy, for paid keys

The proxy in `worker/` holds paid keys and answers only the addresses in `site.ts`. Without it, the layers that need those keys stay empty. To use it, change `name` in `worker/wrangler.toml`, then:

```bash
cd worker && npm install && npx wrangler deploy
```

Put the address it prints in `VITE_PROXY_URL` in `.env.local`, and publish again. Secrets and details: [worker/README.md](worker/README.md). Never open the proxy to every site.

## Keep it working

`npm run health` checks the live site from outside: the page, search, street
data and each outside feed. `.github/workflows/health.yml` runs it every three
hours on GitHub, and a failed run emails you. In your copy, change the
repository name in that file, or delete its `if:` line.
