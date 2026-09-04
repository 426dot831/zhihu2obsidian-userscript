# Troubleshooting

## The floating panel does not appear

Check these in order:

1. The URL must be either `/question/<id>/answer/<id>` for an answer or `https://zhuanlan.zhihu.com/p/<id>` for a column article.
2. Tampermonkey must be enabled.
3. The script `Zhihu to Obsidian Markdown` must be enabled in Tampermonkey.
4. Open `chrome://extensions/`, enable `Developer mode`, open Tampermonkey details, and enable `Allow User Scripts`.
5. Tampermonkey site access should be `On all sites`.
6. Refresh the Zhihu page.

If the page is already open when you install or update the script, refresh it.

## Tampermonkey shows the script but the page still has no panel

This usually means Chrome is preventing user script injection. Recheck:

- `Allow User Scripts` is on.
- Tampermonkey has access to `https://www.zhihu.com/*` and `https://zhuanlan.zhihu.com/*`.
- The script match rule is:

  ```js
  // @match        https://www.zhihu.com/question/*
  // @match        https://zhihu.com/question/*
  // @match        https://zhuanlan.zhihu.com/p/*
  ```

## Articles are not extracted

The supported article URL is `https://zhuanlan.zhihu.com/p/<article_id>`. The article body is read from the main post container; comments, recommendations, and surrounding navigation are excluded.

If the result is short, wait for the article to finish loading and run extraction again. Login-gated articles may require signing in first.

## Images are missing

Zhihu lazy-loads images. Scroll through the target answer or article once, then click `复制 Markdown` or `下载 .md` again.

The script ignores SVG/GIF placeholder URLs and prefers:

1. `data-original`
2. `data-actualsrc`
3. `data-src`
4. `currentSrc`
5. `src`

## The extracted Markdown is too short

Likely causes:

- The answer or article is collapsed.
- Zhihu requires login.
- The answer has not fully loaded.

Expand the answer, log in if needed, scroll through it once, and run the script again.

## Other answers or hot-list content appears

Open an issue with:

- The Zhihu answer or article URL.
- Whether you used Tampermonkey or bookmarklet.
- The generated report line from the preview modal.
- A short excerpt showing the unwanted content.

## Bookmarklet opens a Google search

The bookmarklet was pasted into the address bar directly. Create a bookmark and paste the full `javascript:...` code into the bookmark URL instead. Then click the bookmark while viewing a Zhihu answer or column article page.
