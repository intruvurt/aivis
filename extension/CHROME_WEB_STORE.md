# Chrome Web Store submission checklist

Everything the store asks for, in the order the dashboard asks for it.

## 1. Build the upload zip

From the repo root:

```bash
cd extension
zip -r ../aivis-visibility-lens-0.2.0.zip manifest.json popup.html popup.js icon16.png icon32.png icon48.png icon128.png
```

On Windows PowerShell:

```powershell
cd extension
Compress-Archive -Path manifest.json,popup.html,popup.js,icon16.png,icon32.png,icon48.png,icon128.png -DestinationPath ..\aivis-visibility-lens-0.2.0.zip -Force
```

`manifest.json` must be at the top of the zip, not inside a folder. Bump
`version` in `manifest.json` for every later upload.

## 2. Developer account

- Register at https://chrome.google.com/webstore/devconsole (one-time US$5 fee).
- Verify the contact email and, for a trader account, the business details.

## 3. Upload and Store listing tab

- **New item** → upload the zip.
- Name: AiVIS Visibility Lens. Category: Developer Tools (or Productivity).
- Summary (max 132 chars): "Check a page's AI-citation signals and start a full AiVIS audit from your browser."
- Description: what it reads (title, meta description, canonical, H1/schema/link counts), that it needs an AiVIS API key (`avis_…`, from https://aivis.biz/app/settings), and that scoring happens on aivis.biz.
- Store icon: `extension/icon128.png` (128×128).
- Screenshots: at least 1, 1280×800 or 640×400 (popup over a real page).
- Small promo tile 440×280 (optional but helps).
- Homepage URL https://aivis.biz, support URL https://aivis.biz/contact (or a support email).

## 4. Privacy practices tab

- **Single purpose**: "Send the current page's URL and on-page SEO/AI signals to the user's AiVIS account to snapshot, audit or watch it."
- **Permission justifications**:
  - `activeTab` + `scripting`: read title/meta/canonical/heading counts from the tab the user opened the popup on, only on click.
  - `storage`: keep the API base URL and the user's API key on this device.
  - Host `https://api.aivis.biz/*`: send the snapshot and audit requests.
  - Optional hosts (`https://*/*`, localhost): only requested when the user sets a different API base (self-hosted or local dev).
- **Remote code**: No (all code is in the package).
- **Data usage**: tick "Website content" and "Web history" (the page URL is sent) and "Authentication information" (API key stored locally). Certify: not sold, not used for unrelated purposes, not used for credit decisions.
- **Privacy policy URL**: https://aivis.biz/privacy. It should say that the extension sends the current page URL and signals to AiVIS when the user clicks an action, and stores the API key locally. Add that paragraph before submitting if it is missing.

## 5. Distribution and submit

- Visibility: Public (or Unlisted for a soft launch).
- Regions: all.
- Submit for review. Narrow host permissions usually clear in 1–3 business days.

## 6. After approval

- Link the store page from https://aivis.biz (footer or /app/settings next to API keys).
- Re-check with a fresh `avis_` key: Send Snapshot, Run Full Audit, Watch URL.
