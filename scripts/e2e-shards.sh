#!/bin/sh
# The browser tests, in SHARDS parts at once (default 2), each on its own port.
# Each part draws real maps: more parts than the machine can draw only time out.
# A test that fails once and passes on retry is listed as flaky, not hidden.
# Needs the network: the tests draw real maps. Once: npx playwright install chromium webkit
# Fails if any part fails. Logs stay in the folder it names.
n=${SHARDS:-2}
logs=$(mktemp -d)
pids=""
i=1
while [ "$i" -le "$n" ]; do
  E2E_PORT=$((4300 + i)) npx playwright test --config playwright.e2e.config.ts --shard="$i/$n" --retries=1 --output="test-results/shard$i" >"$logs/$i.log" 2>&1 &
  pids="$pids $!"
  i=$((i + 1))
done
status=0
for pid in $pids; do wait "$pid" || status=1; done
grep -hE "^ +[0-9]+ (passed|failed|flaky|skipped)|^ +[0-9]+\) " "$logs"/*.log
echo "logs: $logs"
exit $status
