#!/bin/sh
# Check, build, publish to Cloudflare Pages, then prove the live site serves this build.
#   PAGES_PROJECT=my-city-hub npm run deploy
# More than one project: PAGES_PROJECT="a b". Own domain: add LIVE_URL=https://...
# No project name is built in, so a fork can never publish over somebody else's.
set -e
: "${PAGES_PROJECT:?Set PAGES_PROJECT to your Cloudflare Pages project name}"
if ! git diff --quiet HEAD || [ -n "$(git ls-files --others --exclude-standard -- src public functions shared)" ]; then
  echo "Uncommitted changes. Commit first, so what is live is what is in git." >&2
  exit 1
fi
# Publishing while behind the shared branch replaces other people's newer work on the live site.
if git rev-parse -q --verify '@{u}' >/dev/null; then
  git fetch -q
  git merge-base --is-ancestor '@{u}' HEAD || { echo "The shared branch has commits you do not. Run: git pull --rebase" >&2; exit 1; }
fi
# Without it the live site would ask the visitor's own computer for live data.
if [ -z "$VITE_PROXY_URL" ] && ! grep -qs '^VITE_PROXY_URL=.' .env.local .env.production .env.production.local .env; then
  echo "VITE_PROXY_URL is not set. In a worktree: ln -s ../UNL/.env.local .env.local" >&2
  exit 1
fi
npm run verify
# The built site, opened in a browser with every outside server refused.
npm run test:smoke
built=$(grep -o 'assets/index-[^"]*\.js' dist/index.html | head -1)
use=$(grep -o 'assets/use-[^"]*\.js' dist/use.html | head -1) # its own page: it can change when the hub does not
for p in $PAGES_PROJECT; do
  npx wrangler pages deploy dist --project-name="$p" --branch=main
done
urls=${LIVE_URL:-$(for p in $PAGES_PROJECT; do printf 'https://%s.pages.dev ' "$p"; done)}
for url in $urls; do
  tries=0
  until curl -fsS "$url/" | grep -q "$built" && curl -fsS "$url/use" | grep -q "$use"; do
    tries=$((tries + 1))
    [ "$tries" -ge 12 ] && { echo "NOT LIVE: $url does not serve $built and $use" >&2; exit 1; }
    sleep 5
  done
  echo "live: $url serves $built and $use"
done
