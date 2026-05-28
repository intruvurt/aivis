# AiVIS Visibility Lens (Chrome Extension)

## Load locally (unpacked)
1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select the `extension/` folder.

## Setup
1. Open extension popup.
2. Set **AiVIS API Base URL** (example: `http://localhost:3001` or production URL).
3. Paste user JWT token.
4. Click **Save Connection**.

## Actions
- **Send Snapshot** → `POST /api/extension/page-snapshot`
- **Run Full Audit in AiVIS** → `POST /api/extension/start-audit`
- **Watch this URL** → `POST /api/extension/watch-url`

Canonical scoring and reports remain in the AiVIS platform.
