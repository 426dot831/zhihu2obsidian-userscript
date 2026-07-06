# zhihu2obsidian-userscript

Save the current Zhihu answer as clean Obsidian-friendly Markdown directly in Chrome.

This is a Tampermonkey userscript with a bookmarklet fallback. It reads the answer addressed by the current URL's `/answer/<id>` segment, removes surrounding page noise, and generates Markdown you can copy or download.

## Features

- Extracts only the target Zhihu answer from the current URL.
- Preserves question title, author, author URL, source URL, canonical URL, answer ID, edit time, vote/comment counts, links, images, captions, and formulas when available.
- Excludes other answers, comments, ads, hot lists, recommendations, gift prompts, login prompts, and toolbar text.
- Uses remote Zhihu image URLs by default.
- Generates only Markdown by default. No JSON, HTML, or asset sidecars.
- Offers copy, download, and preview buttons in the page.

## Install With Tampermonkey

1. Install Tampermonkey in Chrome.
2. Open this script's raw URL:

   `https://raw.githubusercontent.com/426dot831/zhihu2obsidian-userscript/main/zhihu2obsidian.user.js`

3. Tampermonkey should open an install page. Click `Install`.
4. Open a Zhihu answer URL shaped like:

   `https://www.zhihu.com/question/<question_id>/answer/<answer_id>`

5. Use the floating `知乎 -> MD` panel at the bottom right:

   - `复制 Markdown`
   - `下载 .md`
   - `预览`

## Required Chrome Setting

Recent Chrome and Tampermonkey versions may require an extra setting:

1. Open `chrome://extensions/`.
2. Enable `Developer mode`.
3. Open `Tampermonkey` details.
4. Enable `Allow User Scripts`.
5. Set site access to `On all sites`.
6. Refresh the Zhihu page.

If the panel does not appear, see [docs/troubleshooting.md](docs/troubleshooting.md).

## Bookmarklet Fallback

If you do not want to use Tampermonkey:

1. Create a new Chrome bookmark.
2. Set its name to `Zhihu -> Obsidian MD`.
3. Set its URL to the full contents of [`bookmarklet.js`](bookmarklet.js).
4. Open a Zhihu answer page.
5. Click the bookmarklet.

Tampermonkey is recommended for daily use. Bookmarklets can be affected by Chrome URL length limits and site CSP behavior.

## Limitations

- The script cannot silently write into your local Obsidian vault. Chrome requires user interaction for local file writes.
- It does not download image assets by default. Images stay as remote Zhihu URLs.
- Zhihu DOM changes may break selectors. Open an issue with the failing answer URL if extraction regresses.
- Login-gated or partially loaded answers may need you to log into Zhihu and scroll through the answer before extraction.

## Development

Run syntax checks:

```bash
node --check zhihu2obsidian.user.js
node --check bookmarklet.js
```

The userscript exposes a page-context API:

```js
await window.zhihu2obsidian.extract({ loadImages: true })
await window.zhihu2obsidian.copy()
await window.zhihu2obsidian.download()
await window.zhihu2obsidian.preview()
```

## Authorship

This project was primarily written with OpenAI Codex.

## License

MIT
