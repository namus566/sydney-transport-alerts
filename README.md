# sydney-transport-alerts

Sydney public transport alerts page for office digital signage (Zoom Rooms URL content).

- `index.html`: 1920x1080 page, auto-scrolls when there are many alerts. Add `?demo=2` to preview with sample data.
- `scripts/fetch-alerts.mjs`: pulls Transport for NSW realtime alerts into `alerts.json`.
- `.github/workflows/pages.yml`: rebuilds and publishes every 10 minutes.

Setup: add repo secret `TFNSW_API_KEY` (key from opendata.transport.nsw.gov.au with "Public Transport - Realtime - Alerts - v2" added), and set Pages source to GitHub Actions.

Alerts: Transport for NSW, CC BY.
