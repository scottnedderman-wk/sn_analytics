# bun-react-tailwind-template

To install dependencies:

```bash
bun install
```

To start a development server:

```bash
bun dev
```

To run for production:

```bash
bun start
```

## Local database

Postgres holds the catalog (repos, events, stakeholders, approvals) and the Snowflake volume cache.
Without a database the app keeps its cache in a local SQLite file (`SQLITE_PATH`, default
`data/app.sqlite`) and serves `data/seed.json` read-only: no add/edit/remove icons for stakeholders.
Both databases go through `Bun.SQL`, so the queries are the same.

```bash
createdb -h localhost sn_db   # any local Postgres; or use Docker, see below
cat env.example >> .env   # adds SNDB_DB_*; set ADMIN_USERNAME to your Postgres role (default here: scott.nedderman)
bun dev
```

On first start the app creates its tables and imports `data/seed.json` ("[catalog] Imported seed.json
into Postgres" in the log). After that, edits in the database win over the file.

Any variable ending in `_DB_ENDPOINT_ADDRESS` is picked up (the platform injects `SNDB_DB_*`). A host
other than `localhost`/`127.0.0.1` enables TLS.

Reset the local catalog: `dropdb -h localhost sn_db && createdb -h localhost sn_db`.

No local Postgres? `docker run -d --name sn-pg -e POSTGRES_PASSWORD=dev -e POSTGRES_DB=sn_db -p 5433:5432 postgres:17`
(then use port 5433 and user `postgres` in `.env`).

Integration tests: `TEST_DATABASE_URL=postgres://localhost/sn_db bun test src/lib/catalogDb.test.ts`
(it drops and recreates the catalog tables, so use a throwaway database).

This project was created using `bun init` in bun v1.2.21. [Bun](https://bun.com) is a fast all-in-one JavaScript runtime.
