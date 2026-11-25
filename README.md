# Pause (`pausewhen.com`)

A calm Chrome extension that gently pauses before opening distracting sites like `x.com` and asks if you’d rather be thinking about what matters most.

- **Website:** https://pausewhen.com
- **Chrome Web Store:** https://chromewebstore.google.com/detail/akknamdenfdbnodnbcfmjjclhjppopmo

## Monorepo structure

```
.
├── extension/          # Manifest V3 Chrome extension (load unpacked or package)
│   ├── manifest.json
│   ├── background.js
│   ├── shared.js
│   ├── styles.css
│   ├── prompt.html / prompt.js
│   ├── popup.html / popup.js
│   ├── icons/
│   └── illustrations/
├── web/                # Static website for pausewhen.com (deploy directly)
│   ├── index.html
│   ├── privacy.html
│   └── assets/ink/
└── scripts/
    └── build-extension.sh
```

## Local development

1. Open `chrome://extensions` in Chrome.
2. Enable **Developer mode** (top right).
3. Click **Load unpacked** and select the `extension/` folder.
4. Preview the website locally by opening `web/index.html`.

## Packaging for the Chrome Web Store

```bash
./scripts/build-extension.sh
```

This creates `dist/pause-extension-v<version>.zip` ready to upload in the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole).

## Deploying `pausewhen.com`

Configured via [`wrangler.jsonc`](wrangler.jsonc) using Cloudflare Workers Static Assets (`web/`):

```bash
wrangler deploy
```

- Landing page: `https://pausewhen.com`
- Privacy policy (for Chrome Web Store listing): `https://pausewhen.com/privacy.html`
