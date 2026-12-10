# Deploy sn-analytics

Runs on the Workiva platform (wk-dev) as a single replica. The homepage refresh job runs in-process, so do not scale out.

- **URL:** `https://wk-dev.wdesk.org/s/sn-analytics/` (the ingress serves it under `/s/sn-analytics` and strips the prefix).
- **Database:** the `sndb` Aurora Postgres from `workiva.yml`. Without it the app falls back to the bundled seed (read-only) and a local SQLite cache at `SQLITE_PATH` (default `/data/app.sqlite`, set in the `Dockerfile`).
- **Secrets:** `SNOWFLAKE_PAT`, `AMPLITUDE_API_KEY` and `AMPLITUDE_SECRET_KEY`, set with `wk secret put environment.<NAME>=<value>`.

## Deploy

```bash
git push origin master
wk deploy        # builds the Dockerfile, asks "Continue? [Y/n]"
```

`wk deploy` needs a terminal for the prompt. From a script: `(sleep 25; printf 'y\n') | script -q /dev/null wk deploy`. Watch for the new pod with `kubectl -n workiva get pods | grep sn-analytics` (log in with `wk login` if kubectl asks for credentials).

## Sign-in

Every route requires a Workiva IAM sign-in (`src/lib/auth.ts`), except the `/_wk/*` health probes. The platform provides `IAM_HOST` and `WORKIVA_IAM_DISCOVERY`; without them the app fails closed (UI 503, API 401).

| Setting | Default | Purpose |
|---|---|---|
| `SN_ANALYTICS_ALLOWED_DOMAINS` | `workiva.com` | Email domains allowed in |
| `SN_ANALYTICS_WRITERS` | empty | Emails or user ids allowed to change data. Empty means any allowed user |
| `IDENTITY_API_URL` | `http://identity-services.workiva:8080/s/identity/v1/users` | Names a token that has only a user id. Empty disables the lookup |
| `SN_ANALYTICS_DEV_AUTH` | unset | Local development only: skip IAM. Ignored when `NODE_ENV=production` or a cluster name is set |

`bun run dev` sets `SN_ANALYTICS_DEV_AUTH=true`. Changes to the catalog are logged in `catalog_change` under the signed-in email.

## Database access and backups

```bash
POD=$(kubectl -n workiva get pods -o name | grep pod/sn-analytics- | cut -d/ -f2)
HOST=$(kubectl -n workiva exec $POD -- sh -c 'printf %s "$SNDB_DB_ENDPOINT_ADDRESS"')
export PGPASSWORD="$(kubectl -n workiva exec $POD -- sh -c 'printf %s "$SNDB_DB_ADMIN_PASSWORD"')"
wk proxy --host="$HOST" --remote-port=5432 --local-port=15432 --name=sn-backup &
docker run --rm -e PGPASSWORD -e PGSSLMODE=require -v "$PWD":/out postgres:17 \
  pg_dump -h host.docker.internal -p 15432 -U postgres -d main -Fc -f /out/sn_analytics-wk-dev-$(date +%Y%m%d-%H%M%S).dump
```

Use the `postgres:17` image (the server is Postgres 17). Dumps contain stakeholder emails, so keep them out of git.

Only the `catalog_*` tables, `homepage_refresh_job` and `meta` cannot be rebuilt from Snowflake. The volume caches refetch on demand.
