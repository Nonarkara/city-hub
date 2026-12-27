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

1. Edit [src/config/site.ts](src/config/site.ts): your address, your Pages project names. OpenStreetMap's free search and map-query services require that your app names itself; this file is how it does.
2. Cities live in [src/config/cities.ts](src/config/cities.ts). After adding one, run `npm run bake:measures` so it joins the city comparison (needs `npx playwright install chromium` once).
3. Give it your own name. Keep the copyright notice (see [LICENSE](LICENSE)) and the data credits on screen.
4. Keys are optional. Copy `.env.example` to `.env.local` and fill only what you have. Never commit it. Anything starting `VITE_` is readable by every visitor, so restrict those keys to your address.
5. The cloud chat settings in `src/lib/firebase.ts` belong to the original project. Replace them with your own or leave that feature off.

### Check, test, publish

| Command | What it does | Needs |
| --- | --- | --- |
| `npm run verify` | Type check, build, unit tests, design check | about a minute |
| `npm run test:e2e:fast` | Clicks through the real app in a browser | network, `npx playwright install chromium` once |
| `PAGES_PROJECT=my-city-hub npm run deploy` | Runs `verify`, publishes to Cloudflare Pages, confirms the live site serves this build | a Cloudflare account |

First publish only:

```bash
npx wrangler login
npx wrangler pages project create my-city-hub --production-branch main
```

`npm run deploy` refuses to run with uncommitted changes, and has no project name built in. It does not run the browser tests; run them yourself before a release that changes what people see.

Every push and pull request on GitHub builds and runs the unit tests (`.github/workflows/ci.yml`).

The proxy in `worker/` is optional, holds paid keys, and answers only the addresses in `site.ts`. See [worker/README.md](worker/README.md). Change `name` in `worker/wrangler.toml` before `npx wrangler deploy`. Never open it to every site.
