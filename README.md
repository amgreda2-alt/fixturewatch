# FixtureWatch

## What FixtureWatch does

FixtureWatch is a football dashboard for supporters who want to keep track of the teams they follow. It shows scheduled matches, kickoff times in Madrid time, and scores for completed games. Sign in as a supporter, follow a team, and open the **Following** filter to see matches involving that team. You can also filter by scheduled matches or results.

The demo uses fictional match data and works without an API key. An optional import pulls Premier League matches from football-data.org. When the same match is imported again, FixtureWatch updates the existing record using the provider’s match ID. If the import fails, the dashboard still shows the last successfully saved data and its sync time.

Football fixtures and results.

## Run locally

Use Node.js 24 or newer. No npm dependencies are required.

```sh
npm start
npm test
```

Open [localhost:3000/fixturewatch](http://127.0.0.1:3000/fixturewatch). Demo accounts: supporter. Password: `local-demo`. The demo binds to loopback and stores fictional data in a local SQLite database.

## Demo

Follow Northbridge FC and open the Following filter. Refresh the sample feed and confirm that matches appear once.

## Architecture

`server.js` handles HTTP and sessions, `fixturewatch.js` defines the schema and app behavior, `ui.js` renders the forms, and `workflow.test.js` exercises the main workflow.

Matches point to home and away teams. Follows use a unique supporter/team pair. Imports upsert provider IDs and update the sync timestamp in the same transaction.

Saving a local cache keeps results visible during an outage. The timestamp tells the user how fresh the cached data is.

For the optional live feed, set `FOOTBALL_DATA_TOKEN` and run `DATA_DIR=./data/live node server.js sync-fixtures`. Start the app with the same data directory and token. The default sample feed needs no key.
