// ==UserScript==
// @name         Zhihu to Obsidian Markdown
// @namespace    https://codex.local/skills/zhihu2obsidian
// @version      0.2.0
// @description  Save the current Zhihu answer or article as clean Obsidian Markdown.
// @match        https://www.zhihu.com/question/*
// @match        https://zhihu.com/question/*
// @match        https://zhuanlan.zhihu.com/p/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function zhihu2obsidianUserscript() {
  "use strict";

  const APP_ID = "zhihu2obsidian-panel";
  const MODAL_ID = "zhihu2obsidian-modal";
  const NOISE_MARKERS = [
    "更多回答",
    "继续追问",
    "广告",
    "热榜",
    "知乎直答",
    "还没有人送礼物",
    "创作中心",
    "OwlLite",
    "clementine",
  ];

  const SELECTORS = {
    answer: ".AnswerItem, .ContentItem.AnswerItem",
    preferredAnswer: ".QuestionAnswer-content .AnswerItem",
    richText: [
      ".RichText[itemprop='text']",
      "[itemprop='text']",
      ".RichText",
      ".RichContent-inner",
      ".RichContent",
    ],
    authorLink: [
      ".AuthorInfo-name a[href]",
      ".UserLink-link[href*='/people/']",
      "a.UserLink-link[href]",
      "a[href*='/people/']",
    ],
    authorMeta:
      ".ContentItem-meta meta[itemprop='name'], [itemprop='author'] meta[itemprop='name']",
    authorName: ".AuthorInfo-name, .UserLink-name",
    article: ["article.Post-Main", "article.Post-NormalMain", "article", ".Post-Main"],
    articleRichText: [
      ".Post-RichText",
      ".Post-RichTextContainer .RichText",
      ".Post-RichTextContainer",
      ".RichText[itemprop='articleBody']",
    ],
    articleTitle: [".Post-Title", "h1.Post-Title", "h1"],
    articleAuthorLink: [
      ".Post-Author .AuthorInfo-name a[href]",
      ".Post-Author .UserLink-link[href*='/people/']",
      ".AuthorInfo-name a[href]",
      "a.UserLink-link[href*='/people/']",
      "a[href*='/people/']",
    ],
    articleColumnLink: ["a[href*='/column/']", "a[href*='/columns/']"],
  };

  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function clean(value) {
    return String(value || "")
      .replace(/\u200b/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function compactInline(value) {
    return clean(value).replace(/ *\n */g, " ");
  }

  function attr(el, names) {
    for (const name of names) {
      const value = el && el.getAttribute ? el.getAttribute(name) : "";
      if (value) return value;
    }
    return "";
  }

  function normalizeUrl(url) {
    if (!url) return "";
    if (url.startsWith("data:")) return url;
    if (url.startsWith("//")) return `${location.protocol}${url}`;
    try {
      return new URL(url, location.href).href;
    } catch (_) {
      return url;
    }
  }

  function normalizeContentHref(url) {
    const absolute = normalizeUrl(url);
    try {
      const parsed = new URL(absolute);
      if (parsed.hostname === "link.zhihu.com") {
        const target = parsed.searchParams.get("target");
        if (target) return decodeURIComponent(target);
      }
    } catch (_) {}
    return absolute;
  }

  function imageUrl(img) {
    return normalizeUrl(
      attr(img, ["data-original", "data-actualsrc", "data-src"]) ||
        img.currentSrc ||
        img.src ||
        ""
    );
  }

  function isPlaceholderImage(url) {
    return !url || /^data:image\/svg\+xml/i.test(url) || /^data:image\/gif/i.test(url);
  }

  function escapeLinkText(value) {
    return compactInline(value).replace(/\\/g, "\\\\").replace(/\[/g, "\\[").replace(/\]/g, "\\]");
  }

  function yamlScalar(value) {
    if (value === null || value === undefined || value === "") return '""';
    if (typeof value === "boolean") return value ? "true" : "false";
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    const text = String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n");
    return `"${text}"`;
  }

  function slugify(value, limit = 90) {
    const slug = clean(value).replace(/[\\/:*?"<>|]+/g, " ").replace(/\.+$/g, "").trim();
    return (slug || "zhihu-answer").slice(0, limit).trim() || "zhihu-answer";
  }

  function parseRoute(href = location.href) {
    let url;
    try {
      url = new URL(href, location.href);
    } catch (_) {
      return { kind: "unknown", questionId: "", answerId: "", articleId: "" };
    }

    const questionMatch = url.pathname.match(/^\/question\/(\d+)(?:\/answer\/(\d+))?/);
    if (questionMatch) {
      return {
        kind: questionMatch[2] ? "answer" : "question",
        questionId: questionMatch[1] || "",
        answerId: questionMatch[2] || "",
        articleId: "",
      };
    }

    const articleMatch =
      url.hostname === "zhuanlan.zhihu.com" && url.pathname.match(/^\/p\/(\d+)/);
    if (articleMatch) {
      return { kind: "article", questionId: "", answerId: "", articleId: articleMatch[1] };
    }

    return { kind: "unknown", questionId: "", answerId: "", articleId: "" };
  }

  function parseIds(href = location.href) {
    const route = parseRoute(href);
    return { questionId: route.questionId, answerId: route.answerId };
  }

  function firstMatch(root, selectors) {
    for (const selector of selectors) {
      const node = root?.querySelector(selector);
      if (node) return node;
    }
    return null;
  }

  function textFrom(root, selectors) {
    return clean(firstMatch(root, selectors)?.textContent);
  }

  function parseDataZa(answer) {
    try {
      return JSON.parse(answer.getAttribute("data-za-extra-module") || "{}");
    } catch (_) {
      return {};
    }
  }

  function deepFindMetric(root, keys) {
    const stack = [root];
    const seen = new Set();
    while (stack.length) {
      const current = stack.pop();
      if (!current || typeof current !== "object" || seen.has(current)) continue;
      seen.add(current);
      for (const [key, value] of Object.entries(current)) {
        if (keys.includes(key)) {
          const parsed = parseCount(value);
          if (parsed !== null) return parsed;
        }
        if (value && typeof value === "object") stack.push(value);
      }
    }
    return null;
  }

  function parseCount(value) {
    if (value === null || value === undefined || value === "") return null;
    if (typeof value === "number" && Number.isFinite(value)) return value;
    const text = clean(value).replace(/,/g, "");
    const match = text.match(/([\d.]+)\s*(万|亿|k|K|m|M)?/);
    if (!match) return null;
    const base = Number(match[1]);
    if (!Number.isFinite(base)) return null;
    const unit = match[2] || "";
    const multiplier = unit === "亿" ? 100000000 : unit === "万" ? 10000 : /k/i.test(unit) ? 1000 : /m/i.test(unit) ? 1000000 : 1;
    return Math.round(base * multiplier);
  }

  function answerIdFromCard(card) {
    const name = card?.getAttribute("name") || "";
    if (/^\d+$/.test(name)) return name;

    const values = [
      ...Array.from(card?.querySelectorAll("[data-zop]") || []).map((el) => el.getAttribute("data-zop") || ""),
      ...Array.from(card?.querySelectorAll("a[href*='/answer/']") || []).map((el) => el.getAttribute("href") || ""),
      card?.getAttribute("data-za-extra-module") || "",
    ];
    const patterns = [/\/answer\/(\d+)/, /answer[-_:](\d+)/i];
    for (const value of values) {
      for (const pattern of patterns) {
        const match = String(value).match(pattern);
        if (match) return match[1];
      }
    }
    return "";
  }

  function selectAnswer(doc, ids) {
    const answerItems = Array.from(doc.querySelectorAll(SELECTORS.answer));
    if (!answerItems.length) throw new Error("No Zhihu answer container found on this page.");

    if (ids.answerId) {
      const exact = answerItems.find((el) => answerIdFromCard(el) === ids.answerId);
      if (exact) return exact;

      const embedded = answerItems.find((el) => {
        const html = el.innerHTML || "";
        const za = el.getAttribute("data-za-extra-module") || "";
        return html.includes(`/answer/${ids.answerId}`) || html.includes(ids.answerId) || za.includes(ids.answerId);
      });
      if (embedded) return embedded;

      throw new Error(`Could not find the target Zhihu answer ${ids.answerId}. Scroll/load the answer, then run again.`);
    }

    return doc.querySelector(SELECTORS.preferredAnswer) || answerItems[0];
  }

  function selectArticle(doc) {
    const article = firstMatch(doc, SELECTORS.article);
    if (!article) throw new Error("No Zhihu article container found on this page.");
    return article;
  }

  function findRichText(answer) {
    for (const selector of SELECTORS.richText) {
      const node = answer.querySelector(selector);
      if (node) return node;
    }
    throw new Error("No Zhihu answer RichText container found.");
  }

  function findArticleRichText(article) {
    for (const selector of SELECTORS.articleRichText) {
      const node = article.querySelector(selector);
      if (node) return node;
    }
    throw new Error("No Zhihu article RichText container found.");
  }

  function questionTitleFromPage() {
    const header = clean(document.querySelector(".QuestionHeader-title")?.textContent);
    if (header) return header;

    const itemprop = clean(document.querySelector("meta[itemprop='name']")?.getAttribute("content"));
    if (itemprop) return itemprop.replace(/\s*-\s*知乎\s*$/, "");

    const ogTitle = clean(document.querySelector("meta[property='og:title']")?.getAttribute("content"));
    if (ogTitle) return ogTitle.replace(/\s*-\s*知乎\s*$/, "").replace(/\s*-\s*[^-]+的回答\s*$/, "");

    return clean(document.title).replace(/\s*-\s*知乎\s*$/, "").replace(/\s*-\s*[^-]+的回答\s*$/, "") || "知乎回答";
  }

  function authorFromAnswer(answer) {
    const link = answer.querySelector(SELECTORS.authorLink.join(", "));
    const meta = answer.querySelector(SELECTORS.authorMeta);
    const name =
      clean(link?.textContent) ||
      clean(meta?.getAttribute("content")) ||
      clean(answer.querySelector(SELECTORS.authorName)?.textContent);
    return {
      name,
      url: normalizeUrl(link?.getAttribute("href") || ""),
      headline: clean(answer.querySelector(".AuthorInfo-badgeText, .AuthorInfo-detail")?.textContent),
    };
  }

  function articleTitleFromPage(article) {
    const title = textFrom(article, SELECTORS.articleTitle);
    if (title) return title;

    const ogTitle = clean(document.querySelector("meta[property='og:title']")?.getAttribute("content"));
    if (ogTitle) return ogTitle.replace(/\s*-\s*知乎\s*$/, "");

    return clean(document.title).replace(/\s*-\s*知乎\s*$/, "") || "知乎专栏文章";
  }

  function authorFromArticle(article) {
    const link = firstMatch(article, SELECTORS.articleAuthorLink);
    const name = clean(link?.textContent) || textFrom(article, [".AuthorInfo-name", ".UserLink-name"]);
    return {
      name,
      url: normalizeUrl(link?.getAttribute("href") || ""),
      headline: clean(article.querySelector(".AuthorInfo-badgeText, .AuthorInfo-detail")?.textContent),
    };
  }

  function columnFromArticle(article) {
    const link = firstMatch(article, [".Post-Header a[href*='/column/']", ...SELECTORS.articleColumnLink]);
    return {
      name: clean(link?.textContent).replace(/^收录于\s*[·•]\s*/, ""),
      url: normalizeUrl(link?.getAttribute("href") || ""),
    };
  }

  function metricsFromAnswer(answer, dataZa) {
    const voteFromZa = deepFindMetric(dataZa, ["upvote_num", "upvoteCount", "voteup_count"]);
    const commentFromZa = deepFindMetric(dataZa, ["comment_num", "commentCount", "comment_count"]);
    const actionText = clean(answer.querySelector(".ContentItem-actions")?.textContent || "");
    const voteText = clean(answer.querySelector(".VoteButton--up, .VoteButton")?.textContent || "");
    const commentMatch = actionText.match(/([\d.,]+)\s*(万|亿)?\s*条评论/);

    return {
      voteupCount: voteFromZa ?? parseCount(voteText),
      commentCount: commentFromZa ?? parseCount(commentMatch ? `${commentMatch[1]}${commentMatch[2] || ""}` : ""),
    };
  }

  function metricsFromArticle(article) {
    const voteButton = firstMatch(article, [".VoteButton--up", ".VoteButton"]);
    const voteText = clean(`${voteButton?.textContent || ""} ${voteButton?.getAttribute("aria-label") || ""}`);
    const voteMatch =
      voteText.match(/赞同\s*([\d.,]+)\s*(万|亿)?/) ||
      voteText.match(/([\d.,]+)\s*(万|亿)?\s*(?:人)?赞同/);
    const commentButton = Array.from(article.querySelectorAll("button")).find((button) => {
      const text = `${button.textContent || ""} ${button.getAttribute("aria-label") || ""}`;
      return /评论/.test(text);
    });
    const commentText = clean(`${commentButton?.textContent || ""} ${commentButton?.getAttribute("aria-label") || ""}`);
    const commentMatch = commentText.match(/([\d.,]+)\s*(万|亿)?\s*条?评论/);
    return {
      voteupCount: parseCount(voteMatch ? `${voteMatch[1]}${voteMatch[2] || ""}` : ""),
      commentCount: parseCount(commentMatch ? `${commentMatch[1]}${commentMatch[2] || ""}` : ""),
    };
  }

  function timesFromAnswer(answer) {
    const text = clean(answer.textContent || "");
    const edited = text.match(/编辑于\s*\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2})?/)?.[0] || "";
    const published = text.match(/发布于\s*\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2})?/)?.[0] || "";
    return { editedText: edited, publishedText: published };
  }

  function timesFromArticle(article) {
    const text = clean(article?.textContent || "");
    const edited = text.match(/编辑于\s*\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2})?/)?.[0] || "";
    const published = text.match(/发布于\s*\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2})?/)?.[0] || "";
    return { editedText: edited, publishedText: published };
  }

  async function expandContent(container) {
    const scope = container?.closest("article, .AnswerItem, .ContentItem") || container;
    if (!scope) return 0;

    const buttons = Array.from(
      scope.querySelectorAll(
        ".ContentItem-expandButton, .QuestionRichText-more, button"
      )
    );
    let clicked = 0;
    for (const button of buttons) {
      const label = clean(button.textContent || "");
      if (!label || !/阅读全文|展开全文|显示全部|展开回答/.test(label)) continue;
      if (/收起|评论|回复/.test(label)) continue;
      try {
        button.click();
        clicked += 1;
      } catch (_) {}
    }
    if (clicked) await delay(650);
    return clicked;
  }

  function mathTex(el) {
    const direct = attr(el, ["alttext", "data-tex"]);
    if (direct) return direct;

    const annotation = el.querySelector("annotation[encoding*='TeX'], annotation");
    if (annotation && clean(annotation.textContent)) return clean(annotation.textContent);

    const script = el.querySelector("script[type*='math/tex'], script[type*='latex']");
    if (script && clean(script.textContent)) return clean(script.textContent);

    return clean(el.textContent || "");
  }

  function textContent(node) {
    if (!node) return "";
    if (node.nodeType === Node.TEXT_NODE) return node.nodeValue || "";
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    return Array.from(node.childNodes).map(textContent).join("");
  }

  function nodeContainsMath(node) {
    if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
    if (node.tagName.toLowerCase() === "math") return true;
    return Boolean(node.querySelector("math"));
  }

  function plainMathText(value) {
    return compactInline(
      String(value || "")
        .replace(/\$/g, "")
        .replace(/\\[a-zA-Z]+/g, "")
        .replace(/[{}_^\\]/g, "")
    );
  }

  function convertMathWrapper(el) {
    const mathParts = [];
    const fallbackParts = [];
    let hasMath = false;

    for (const child of el.childNodes) {
      if (child.nodeType === Node.ELEMENT_NODE && nodeContainsMath(child)) {
        mathParts.push(convertNode(child));
        hasMath = true;
      } else {
        fallbackParts.push(textContent(child));
      }
    }

    if (!hasMath) return null;
    const mathPlain = plainMathText(mathParts.join(""));
    const fallbackPlain = plainMathText(fallbackParts.join(""));
    if (fallbackPlain && mathPlain && fallbackPlain.replace(/ /g, "") && mathPlain.replace(/ /g, "").includes(fallbackPlain.replace(/ /g, ""))) {
      return mathParts.join("");
    }
    return null;
  }

  function convertChildren(el) {
    return Array.from(el.childNodes).map(convertNode).join("");
  }

  function convertInlineChildren(el) {
    return compactInline(convertChildren(el));
  }

  function convertMath(el) {
    const tex = mathTex(el).trim();
    if (!tex) return compactInline(textContent(el));
    const isDisplay =
      el.getAttribute("display") === "block" ||
      Boolean(el.closest(".ztext-math-block")) ||
      /\\begin\{(?:equation|align|gather|cases)\*?\}/.test(tex);
    return isDisplay ? `\n\n$$\n${tex}\n$$\n\n` : `$${tex}$`;
  }

  function convertImage(img) {
    const src = imageUrl(img);
    if (isPlaceholderImage(src)) return "";
    const alt = escapeLinkText(attr(img, ["alt", "title"]));
    return `![${alt}](${src})\n\n`;
  }

  function convertFigure(el) {
    const body = convertChildren(el);
    return body.trim() ? `${normalizeBlocks(body)}\n` : "";
  }

  function convertNode(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.nodeValue || "";
      if (!text.trim()) return text.includes("\n") ? "" : " ";
      return text;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return "";

    const tag = node.tagName.toLowerCase();
    if (["script", "style", "button", "svg", "path", "use", "noscript", "input", "textarea", "form"].includes(tag)) return "";
    if (tag === "math") return convertMath(node);

    if (tag === "span" || tag === "div") {
      const mathWrapper = convertMathWrapper(node);
      if (mathWrapper !== null) return mathWrapper;
      return convertChildren(node);
    }

    if (tag === "p") {
      const raw = convertChildren(node);
      if (raw.includes("$$\n")) return `${normalizeBlocks(raw)}\n`;
      const body = compactInline(raw);
      return body ? `${body}\n\n` : "";
    }

    if (/^h[1-6]$/.test(tag)) {
      const body = convertInlineChildren(node);
      return body ? `${"#".repeat(Number(tag.slice(1)))} ${body}\n\n` : "";
    }

    if (tag === "br") return "\n";
    if (tag === "strong" || tag === "b") {
      const body = convertInlineChildren(node);
      return body ? `**${body}**` : "";
    }
    if (tag === "em" || tag === "i") {
      const body = convertInlineChildren(node);
      return body ? `*${body}*` : "";
    }
    if (tag === "a") {
      const body = convertInlineChildren(node) || normalizeContentHref(node.getAttribute("href") || "");
      const href = normalizeContentHref(node.getAttribute("href") || "");
      if (!body) return "";
      if (!href || /^javascript:/i.test(href) || body.includes("![")) return body;
      return `[${escapeLinkText(body)}](${href})`;
    }
    if (tag === "img") return convertImage(node);
    if (tag === "figure") return convertFigure(node);
    if (tag === "figcaption") {
      const caption = convertInlineChildren(node);
      return caption ? `*${caption}*\n\n` : "";
    }
    if (tag === "ul" || tag === "ol") {
      const ordered = tag === "ol";
      const lines = [];
      let index = 1;
      for (const child of Array.from(node.children)) {
        if (child.tagName.toLowerCase() !== "li") continue;
        const body = compactInline(convertChildren(child));
        if (!body) continue;
        lines.push(`${ordered ? `${index}.` : "-"} ${body}`);
        index += 1;
      }
      return lines.length ? `${lines.join("\n")}\n\n` : "";
    }
    if (tag === "li") return compactInline(convertChildren(node));
    if (tag === "blockquote") {
      const body = normalizeBlocks(convertChildren(node)).trim();
      return body ? `${body.split("\n").map((line) => (line ? `> ${line}` : ">")).join("\n")}\n\n` : "";
    }
    if (tag === "pre") {
      const body = textContent(node).trim();
      return body ? `\`\`\`\n${body}\n\`\`\`\n\n` : "";
    }
    if (tag === "code") {
      const body = textContent(node).trim();
      return body ? `\`${body.replace(/`/g, "\\`")}\`` : "";
    }

    return convertChildren(node);
  }

  function normalizeBlocks(markdown) {
    let output = String(markdown || "");
    output = output.replace(/(^|[^$])(\\begin\{equation\*\}[\s\S]*?\\end\{equation\*\})\\\\?/g, (_match, prefix, equation) => {
      return `${prefix}\n\n$$\n${equation.trim()}\n$$\n\n`;
    });
    output = output.replace(/\$([^$\n]+)\$\1(?=([\s,.;:，。；：)）]|$))/g, (_match, expr) => `$${expr}$`);
    output = output.replace(/\$[^$\n]*[≫≪≈≤≥]\$([A-Za-z_\\][^,.;:，。；：)）\n]*)/g, (_match, expr) => `$${compactInline(expr)}$`);
    output = output.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    return output ? `${output}\n` : "";
  }

  async function warmLazyImages(answer) {
    const images = Array.from(answer.querySelectorAll("img"));
    if (!images.length) return;

    const originalX = window.scrollX;
    const originalY = window.scrollY;
    for (const img of images) {
      img.scrollIntoView({ block: "center", inline: "nearest" });
      await delay(80);
    }
    await delay(250);
    window.scrollTo(originalX, originalY);
  }

  function buildFrontmatter(meta) {
    const lines = ["---"];
    for (const [key, value] of Object.entries(meta)) {
      if (Array.isArray(value)) {
        lines.push(`${key}:`);
        for (const item of value) lines.push(`  - ${yamlScalar(item)}`);
      } else {
        lines.push(`${key}: ${yamlScalar(value)}`);
      }
    }
    lines.push("---");
    return lines.join("\n");
  }

  function collectImages(rich) {
    return Array.from(rich.querySelectorAll("img")).map((img, index) => ({
      index,
      src: imageUrl(img),
      alt: attr(img, ["alt", "title"]),
      caption: clean(img.closest("figure")?.querySelector("figcaption")?.textContent || ""),
      placeholder: isPlaceholderImage(imageUrl(img)),
    }));
  }

  function buildMarkdown({ ids, answer, rich, dataZa }) {
    const question = questionTitleFromPage();
    const author = authorFromAnswer(answer);
    const metrics = metricsFromAnswer(answer, dataZa);
    const times = timesFromAnswer(answer);
    const answerId = answer.getAttribute("name") || ids.answerId;
    const questionId = ids.questionId;
    const canonicalUrl = questionId && answerId ? `https://www.zhihu.com/question/${questionId}/answer/${answerId}` : location.href.split(/[?#]/)[0];
    const title = author.name ? `${question} - ${author.name} 的回答` : question;

    const frontmatter = {
      title,
      source: location.href,
      canonical: canonicalUrl,
      site: "知乎",
      content_type: "answer",
      question,
      question_id: questionId,
      answer_id: answerId,
      author: author.name,
      author_url: author.url,
      captured: new Date().toISOString(),
      published: times.publishedText,
      edited: times.editedText,
      voteup_count: metrics.voteupCount,
      comment_count: metrics.commentCount,
      tags: ["zhihu", "clippings"],
    };

    const body = normalizeBlocks(convertNode(rich));
    let header = `# ${question}\n\n`;
    if (author.name) header += `> 作者：${author.name}\n\n`;
    const markdown = `${buildFrontmatter(frontmatter)}\n\n${header}${body}`;
    const images = collectImages(rich);
    const report = {
      content_type: "answer",
      answer_id: answerId,
      author: author.name,
      text_length: compactInline(body).length,
      image_count: (markdown.match(/!\[/g) || []).length,
      image_node_count: images.length,
      lazy_image_placeholders: images.filter((image) => image.placeholder).length,
      noise_markers_found: NOISE_MARKERS.filter((marker) => markdown.includes(marker)),
      canonical: canonicalUrl,
      warnings: [],
    };

    if (ids.answerId && answerId !== ids.answerId) {
      report.warnings.push(`URL answer id ${ids.answerId} did not match extracted answer id ${answerId}.`);
    }
    if (report.text_length < 500) report.warnings.push("Extracted answer text is short; the answer may be collapsed or login-gated.");
    if (report.lazy_image_placeholders > 0) report.warnings.push("Some images still look like lazy placeholders; scroll the answer and run again.");
    if (report.noise_markers_found.length) report.warnings.push(`Noise markers found: ${report.noise_markers_found.join(", ")}`);

    return {
      markdown,
      filename: `${slugify(title)}.md`,
      report,
      metadata: frontmatter,
    };
  }

  function canonicalUrlForRoute(route) {
    if (route.kind === "article" && route.articleId) {
      return `https://zhuanlan.zhihu.com/p/${route.articleId}`;
    }
    if (route.questionId && route.answerId) {
      return `https://www.zhihu.com/question/${route.questionId}/answer/${route.answerId}`;
    }
    return location.href.split(/[?#]/)[0];
  }

  function buildArticleMarkdown({ route, article, rich }) {
    const title = articleTitleFromPage(article);
    const author = authorFromArticle(article);
    const column = columnFromArticle(article);
    const metrics = metricsFromArticle(article);
    const times = timesFromArticle(article);
    const canonicalUrl = canonicalUrlForRoute(route);
    const body = normalizeBlocks(convertNode(rich));
    const frontmatter = {
      title,
      source: location.href,
      canonical: canonicalUrl,
      site: "知乎",
      content_type: "article",
      article_id: route.articleId,
      question: "",
      question_id: "",
      answer_id: "",
      author: author.name,
      author_url: author.url,
      column: column.name,
      column_url: column.url,
      captured: new Date().toISOString(),
      published: times.publishedText,
      edited: times.editedText,
      voteup_count: metrics.voteupCount,
      comment_count: metrics.commentCount,
      tags: ["zhihu", "clippings", "article"],
    };

    let header = `# ${title}\n\n`;
    if (author.name) header += `> 作者：${author.name}\n\n`;
    if (column.name) {
      header += column.url
        ? `> 专栏：[${escapeLinkText(column.name)}](${column.url})\n\n`
        : `> 专栏：${column.name}\n\n`;
    }
    const markdown = `${buildFrontmatter(frontmatter)}\n\n${header}${body}`;
    const images = collectImages(rich);
    const report = {
      content_type: "article",
      article_id: route.articleId,
      answer_id: "",
      author: author.name,
      column: column.name,
      text_length: compactInline(body).length,
      image_count: (markdown.match(/!\[/g) || []).length,
      image_node_count: images.length,
      lazy_image_placeholders: images.filter((image) => image.placeholder).length,
      noise_markers_found: NOISE_MARKERS.filter((marker) => markdown.includes(marker)),
      canonical: canonicalUrl,
      warnings: [],
    };

    if (report.text_length < 500) report.warnings.push("Extracted article text is short; the article may be partially loaded or login-gated.");
    if (report.lazy_image_placeholders > 0) report.warnings.push("Some images still look like lazy placeholders; scroll the article and run again.");
    if (report.noise_markers_found.length) report.warnings.push(`Noise markers found: ${report.noise_markers_found.join(", ")}`);

    return {
      markdown,
      filename: `${slugify(author.name ? `${title} - ${author.name}` : title)}.md`,
      report,
      metadata: frontmatter,
    };
  }

  async function waitFor(getter, timeout = 4000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const value = getter();
      if (value) return value;
      await delay(150);
    }
    return getter();
  }

  async function extract(options = {}) {
    const route = parseRoute(location.href);

    if (route.kind === "article") {
      const article = await waitFor(() => firstMatch(document, SELECTORS.article));
      if (!article) throw new Error("No Zhihu article container found on this page.");
      await expandContent(article);
      const rich = findArticleRichText(article);
      if (options.loadImages !== false) await warmLazyImages(rich);
      return buildArticleMarkdown({ route, article, rich });
    }

    if (route.kind !== "answer") {
      throw new Error("Open a Zhihu answer (/question/<id>/answer/<id>) or article (/p/<id>) page.");
    }

    const ids = { questionId: route.questionId, answerId: route.answerId };
    const answer = await waitFor(() => {
      try {
        return selectAnswer(document, ids);
      } catch (_) {
        return null;
      }
    });
    const resolvedAnswer = answer || selectAnswer(document, ids);
    await expandContent(resolvedAnswer);
    const rich = findRichText(resolvedAnswer);
    if (options.loadImages !== false) await warmLazyImages(rich);
    const dataZa = parseDataZa(resolvedAnswer);
    return buildMarkdown({ ids, answer: resolvedAnswer, rich, dataZa });
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {
      return false;
    }
  }

  function downloadMarkdown(markdown, filename) {
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename || "zhihu-answer.md";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function setStatus(panel, message, isError = false) {
    const status = panel?.querySelector("[data-z2o-status]");
    if (!status) return;
    status.textContent = message;
    status.style.color = isError ? "#b42318" : "#384250";
  }

  function routeStatus() {
    const route = parseRoute(location.href);
    if (route.kind === "answer") return "回答模式：可提取";
    if (route.kind === "article") return "专栏文章模式：可提取";
    if (route.kind === "question") return "请打开具体回答后再提取";
    return "请打开知乎回答或专栏文章";
  }

  function reportSummary(report) {
    const idLabel = report.content_type === "article" ? "article_id" : "answer_id";
    return `${idLabel}=${report[idLabel] || ""}; author=${report.author || ""}; images=${report.image_count}; text_length=${report.text_length}; warnings=${report.warnings.length}`;
  }

  function showModal(result) {
    document.getElementById(MODAL_ID)?.remove();

    const overlay = document.createElement("div");
    overlay.id = MODAL_ID;
    overlay.innerHTML = `
      <div class="z2o-dialog" role="dialog" aria-modal="true">
        <div class="z2o-head">
          <strong>知乎 Markdown</strong>
          <button type="button" data-z2o-close aria-label="关闭">×</button>
        </div>
        <textarea readonly spellcheck="false"></textarea>
        <div class="z2o-report"></div>
        <div class="z2o-actions">
          <button type="button" data-z2o-copy>复制 Markdown</button>
          <button type="button" data-z2o-download>下载 .md</button>
        </div>
      </div>
    `;
    const style = document.createElement("style");
    style.textContent = `
      #${MODAL_ID} {
        position: fixed; inset: 0; z-index: 2147483647;
        background: rgba(17, 24, 39, .46);
        display: flex; align-items: center; justify-content: center;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }
      #${MODAL_ID} .z2o-dialog {
        width: min(920px, calc(100vw - 32px)); height: min(720px, calc(100vh - 32px));
        background: #fff; border: 1px solid #d2d6db; border-radius: 8px;
        box-shadow: 0 24px 80px rgba(17, 24, 39, .24);
        display: grid; grid-template-rows: auto 1fr auto auto; overflow: hidden;
      }
      #${MODAL_ID} .z2o-head, #${MODAL_ID} .z2o-actions {
        display: flex; align-items: center; gap: 8px; padding: 12px 14px; border-bottom: 1px solid #e5e7eb;
      }
      #${MODAL_ID} .z2o-actions { justify-content: flex-end; border-top: 1px solid #e5e7eb; border-bottom: 0; }
      #${MODAL_ID} [data-z2o-close] { margin-left: auto; }
      #${MODAL_ID} button {
        border: 1px solid #cfd4dc; background: #fff; color: #111827;
        border-radius: 6px; padding: 6px 10px; cursor: pointer; font-size: 13px;
      }
      #${MODAL_ID} button:hover { background: #f3f4f6; }
      #${MODAL_ID} textarea {
        width: 100%; height: 100%; box-sizing: border-box; border: 0; resize: none;
        padding: 14px; font: 13px/1.55 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      }
      #${MODAL_ID} .z2o-report {
        padding: 8px 14px; color: #4b5563; font-size: 12px; border-top: 1px solid #e5e7eb;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
    `;
    overlay.appendChild(style);
    document.body.appendChild(overlay);

    overlay.querySelector("textarea").value = result.markdown;
    overlay.querySelector(".z2o-report").textContent = reportSummary(result.report);
    overlay.querySelector("[data-z2o-close]").addEventListener("click", () => overlay.remove());
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) overlay.remove();
    });
    overlay.querySelector("[data-z2o-copy]").addEventListener("click", async () => {
      const copied = await copyText(result.markdown);
      if (!copied) overlay.querySelector("textarea").select();
    });
    overlay.querySelector("[data-z2o-download]").addEventListener("click", () => downloadMarkdown(result.markdown, result.filename));
  }

  function createPanel() {
    if (document.getElementById(APP_ID)) return;

    const panel = document.createElement("div");
    panel.id = APP_ID;
    panel.innerHTML = `
      <div class="z2o-title">知乎 → MD</div>
      <button type="button" data-z2o-action="copy">复制 Markdown</button>
      <button type="button" data-z2o-action="download">下载 .md</button>
      <button type="button" data-z2o-action="preview">预览</button>
      <div data-z2o-status>${routeStatus()}</div>
    `;
    const style = document.createElement("style");
    style.textContent = `
      #${APP_ID} {
        position: fixed; right: 18px; bottom: 18px; z-index: 2147483646;
        width: 156px; box-sizing: border-box; padding: 10px;
        border: 1px solid #d2d6db; border-radius: 8px; background: #fff;
        box-shadow: 0 12px 36px rgba(17, 24, 39, .16);
        color: #111827; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      }
      #${APP_ID} .z2o-title { font-size: 13px; font-weight: 700; margin-bottom: 8px; }
      #${APP_ID} button {
        width: 100%; min-height: 30px; margin: 0 0 6px;
        border: 1px solid #cfd4dc; border-radius: 6px; background: #fff; color: #111827;
        font-size: 12px; cursor: pointer;
      }
      #${APP_ID} button:hover { background: #f3f4f6; }
      #${APP_ID} [data-z2o-status] { min-height: 30px; font-size: 11px; line-height: 1.35; color: #384250; }
    `;
    panel.appendChild(style);
    document.body.appendChild(panel);
    setStatus(panel, routeStatus());

    panel.addEventListener("click", async (event) => {
      const button = event.target.closest("[data-z2o-action]");
      if (!button) return;
      const action = button.getAttribute("data-z2o-action");
      try {
        setStatus(panel, "读取内容中...");
        const result = await extract({ loadImages: true });
        if (action === "copy") {
          const copied = await copyText(result.markdown);
          if (!copied) showModal(result);
          setStatus(panel, copied ? `已复制：${result.report.image_count} 图` : "剪贴板受限，请在弹窗中复制");
        } else if (action === "download") {
          downloadMarkdown(result.markdown, result.filename);
          setStatus(panel, `已下载：${result.report.image_count} 图`);
        } else {
          showModal(result);
          setStatus(panel, `已生成：${result.report.image_count} 图`);
        }
        if (result.report.warnings.length) setStatus(panel, result.report.warnings[0], true);
      } catch (error) {
        setStatus(panel, error?.message || String(error), true);
      }
    });
  }

  window.zhihu2obsidian = {
    extract,
    copy: async () => {
      const result = await extract({ loadImages: true });
      const copied = await copyText(result.markdown);
      if (!copied) showModal(result);
      return { copied, report: result.report };
    },
    download: async () => {
      const result = await extract({ loadImages: true });
      downloadMarkdown(result.markdown, result.filename);
      return result.report;
    },
    preview: async () => {
      const result = await extract({ loadImages: true });
      showModal(result);
      return result.report;
    },
  };

  function installRouteObserver() {
    const notify = () => {
      window.setTimeout(() => {
        const panel = document.getElementById(APP_ID);
        if (panel) setStatus(panel, routeStatus());
        else if (document.body) createPanel();
      }, 50);
    };

    for (const method of ["pushState", "replaceState"]) {
      const original = history[method];
      history[method] = function (...args) {
        const result = original.apply(this, args);
        window.dispatchEvent(new Event("z2o-route-change"));
        return result;
      };
    }
    window.addEventListener("popstate", notify);
    window.addEventListener("z2o-route-change", notify);

    if (document.documentElement) {
      new MutationObserver(() => {
        if (!document.getElementById(APP_ID) && document.body) createPanel();
      }).observe(document.documentElement, { childList: true, subtree: true });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", createPanel, { once: true });
  } else {
    createPanel();
  }
  installRouteObserver();
})();
