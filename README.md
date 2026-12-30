# Finance Tracker

Type one raw line about money, the agent sorts it, asks if something is unclear, and saves it.

Only code and test lines belong in this repo. No real records, no names of real people, no keys.

## Step 1: agent test

- `node agent-test/selftest.mjs` tests the code checks, without AI and without a key.
- `node agent-test/run.mjs` sends 49 test lines to Claude Haiku 5.5. It asks for the API key, or reads `ANTHROPIC_API_KEY`.

## Step 2: the page

- `src/` is a Cloudflare Worker with a D1 database. Pushing to `main` deploys it once the repo is connected in Cloudflare.
- Two secrets, set only in Cloudflare: `ANTHROPIC_API_KEY` and `APP_PASSWORD` (12 characters or more).
- `npm install && npm test` runs the code checks and the app with a stand-in for the AI.
- A line is shown first and saved only after Save. The agent cannot delete anything.
