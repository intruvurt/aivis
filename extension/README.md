# AiVIS Visibility Lens (Chrome Extension)

## Load locally (unpacked)
1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select the `extension/` folder.

## Setup
1. Open extension popup.
2. **AiVIS API Base URL** defaults to `https://api.aivis.biz` (https is required; `http://localhost` is allowed for local dev).
3. Paste an **API key** (`avis_…`). Create one at https://aivis.biz/app/settings (Alignment plan or higher). Running audits needs the `write:audits` scope; snapshots and the watchlist work with any valid key.
4. Click **Save Connection**.

## Actions
- **Send Snapshot** → `POST /api/extension/page-snapshot`
- **Run Full Audit in AiVIS** → `POST /api/extension/start-audit`
- **Watch this URL** → `POST /api/extension/watch-url`

Canonical scoring and reports remain in the AiVIS platform.
