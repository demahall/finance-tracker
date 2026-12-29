# Finance Tracker

Type one raw line about money, the agent sorts it, asks if something is unclear, and saves it.

Only code and test lines belong in this repo. No real records, no names of real people, no keys.

## Step 1: agent test

- `node agent-test/selftest.mjs` tests the code checks, without AI and without a key.
- `node agent-test/run.mjs` sends 45 test lines to Claude Haiku 5.5. It asks for the API key, or reads `ANTHROPIC_API_KEY`.
