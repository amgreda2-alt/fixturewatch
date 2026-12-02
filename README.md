# FixtureWatch

FixtureWatch is a football dashboard for keeping track of the clubs you follow. You can check kickoff times in Madrid time, browse results, and filter the match list to your followed clubs.

## Run locally

Use Node.js 24 LTS or newer. There are no npm dependencies.

```sh
npm start
```

Open [FixtureWatch on localhost](http://127.0.0.1:3000/fixturewatch) and sign in as the sample supporter with the password `local-demo`. Follow Northbridge FC, then select **Following** to see its fixtures and results. The sample clubs and matches are fictional. The demo binds to loopback and saves data in SQLite under `data/`.

## Repository layout

| Path | Purpose |
| --- | --- |
| `src/` | HTTP server, match imports, dashboard views, and sample fixtures |
| `public/` | Dashboard stylesheet |
| `test/` | HTTP workflow and SQLite import tests |
| `.github/workflows/` | GitHub Actions test workflow |
| `.env.example` | Local settings and placeholders for optional configuration |
| `package.json` | Node.js requirement and commands |

## Run the tests

```sh
npm test
```

The tests cover following a club, filtering results, importing the same match twice, and rolling back a malformed import. GitHub Actions runs the suite on pushes and pull requests.

## Optional Premier League import

Copy `.env.example` to `.env`, set `DATA_DIR=./data/live`, and fill in `FOOTBALL_DATA_TOKEN` with your own football-data.org token. Then run:

```sh
node --env-file=.env src/server.js sync-fixtures
node --env-file=.env src/server.js
```

Use a separate data directory because demo and live match IDs belong to different sources. Imports update matches by provider ID, and failed imports leave the last successful data and sync time available.
