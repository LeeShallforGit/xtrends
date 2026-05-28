import { Page } from "playwright";
import { Tweet } from "./types.js";

const SCRAPE_VISIBLE_TWEETS_SCRIPT = `({ source, sourceName, scrapedAt }) => {
  const articles = Array.from(document.querySelectorAll("article"));

  function parseMetricFromLabels(labels, names) {
    for (const label of labels) {
      const normalized = label.replace(/,/g, "");
      for (const name of names) {
        const pattern = new RegExp("([0-9]+(?:\\\\.[0-9]+)?\\\\s?[KMB\\\\u4e07]?)\\\\s+" + name, "i");
        const match = normalized.match(pattern);
        if (match) return parseCountLocal(match[1]);
      }
    }
    return 0;
  }

  function parseCountLocal(input) {
    const s = String(input || "").trim().replace(/\\\\s+/g, "").replace(/,/g, "");
    const value = Number.parseFloat(s);
    if (!Number.isFinite(value)) return 0;
    const lower = s.toLowerCase();
    if (lower.endsWith("k")) return Math.round(value * 1000);
    if (lower.endsWith("m")) return Math.round(value * 1000000);
    if (lower.endsWith("b")) return Math.round(value * 1000000000);
    if (s.endsWith("\\u4e07")) return Math.round(value * 10000);
    return Math.round(value);
  }

  function cleanTweetText(raw) {
    const dropExact = new Set([
      "Reply",
      "Repost",
      "Like",
      "View",
      "Views",
      "Show more",
      "Translate post",
      "Quote",
      "Share"
    ]);

    const lines = String(raw || "")
      .split("\\\\n")
      .map((line) => line.trim())
      .filter(Boolean);

    let start = 0;
    const firstHandleIndex = lines.findIndex((line) => /^@\\\\w{1,15}$/.test(line));
    if (firstHandleIndex >= 0) {
      start = firstHandleIndex + 1;
      if (lines[start] === "·") start += 1;
      if (/^\\\\d+[smhd]$/.test(lines[start] || "")) start += 1;
    }

    while (start < lines.length) {
      const line = lines[start] || "";
      if (line === "Replying to" || /^@\\\\w{1,15}$/.test(line) || line === "and" || line === "·") {
        start += 1;
        continue;
      }
      break;
    }

    return lines
      .slice(start)
      .filter((line) => {
        if (!line) return false;
        if (dropExact.has(line)) return false;
        if (/^@\\\\w{1,15}$/.test(line)) return false;
        if (/^\\\\d+[smhd]$/.test(line)) return false;
        if (/^\\\\d{1,6}$/.test(line)) return false;
        if (line === "·") return false;
        if (line === "Replying to") return false;
        return true;
      })
      .join("\\\\n")
      .trim();
  }

  function textBeforeHandle(lines, handle) {
    const handleIndex = lines.findIndex((line) => line === "@" + handle);
    if (handleIndex > 0) return lines[handleIndex - 1] || "";
    return "";
  }

  return articles
    .map((article) => {
      const rawText = article.innerText || "";
      const anchors = Array.from(article.querySelectorAll('a[href*="/status/"]'));
      const statusHref = anchors
        .map((a) => a.href)
        .find((href) => /\\/[^/]+\\/status\\/\\d+/.test(href));

      if (!statusHref) return null;

      const statusMatch = statusHref.match(/x\\.com\\/([^/]+)\\/status\\/(\\d+)/);
      if (!statusMatch) return null;

      const authorHandle = statusMatch[1] || "";
      const tweetId = statusMatch[2] || "";
      if (!tweetId) return null;

      const timeEl = article.querySelector("time[datetime]");
      const postedAt = timeEl ? timeEl.dateTime : "";
      const labels = Array.from(article.querySelectorAll("[aria-label]"))
        .map((el) => el.getAttribute("aria-label") || "")
        .filter(Boolean);

      const rawLines = rawText
        .split("\\\\n")
        .map((line) => line.trim())
        .filter(Boolean);
      const text = cleanTweetText(rawText);

      return {
        tweet_id: tweetId,
        tweet_url: "https://x.com/" + authorHandle + "/status/" + tweetId,
        author_handle: authorHandle,
        author_name: textBeforeHandle(rawLines, authorHandle),
        text,
        raw_text: rawText,
        posted_at: postedAt,
        likes: parseMetricFromLabels(labels, ["Like", "Likes"]),
        reposts: parseMetricFromLabels(labels, ["repost", "reposts", "Repost", "Reposts"]),
        replies: parseMetricFromLabels(labels, ["repl", "reply", "replies", "Reply", "Replies"]),
        quotes: parseMetricFromLabels(labels, ["quote", "quotes", "Quote", "Quotes"]),
        views: parseMetricFromLabels(labels, ["view", "views", "View", "Views"]),
        is_repost: rawText.includes("reposted") || rawText.includes("Reposted") ? 1 : 0,
        is_quote: anchors.length > 1 ? 1 : 0,
        original_author_handle: "",
        original_tweet_url: "",
        source,
        source_name: sourceName,
        scraped_at: scrapedAt
      };
    })
    .filter(Boolean);
}`;

export async function scrapeVisibleTweets(
  page: Page,
  source: "list" | "search",
  sourceName: string,
  scrapedAt: string
): Promise<Tweet[]> {
  const args = JSON.stringify({ source, sourceName, scrapedAt });
  const result = await page.evaluate(`(${SCRAPE_VISIBLE_TWEETS_SCRIPT})(${args})`);
  return Array.isArray(result) ? (result as Tweet[]) : [];
}
