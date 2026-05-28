import { Page } from "playwright";
import { AppConfig, CandidateTerm, Tweet } from "./types.js";
import { nowIso, sleep } from "./utils.js";
import { scrapeVisibleTweets } from "./scrapeTweets.js";

export async function searchBackfill(
  page: Page,
  candidates: CandidateTerm[],
  config: AppConfig,
  onTweets: (tweets: Tweet[]) => void
): Promise<{ searched: number; seen: number }> {
  const searchTerms = candidates
    .filter((term) => term.canonical_term.trim())
    .slice(0, config.maxSearchCandidates);
  const seenTweetIds = new Set<string>();

  for (const [index, candidate] of searchTerms.entries()) {
    const term = candidate.canonical_term;
    const url = buildSearchUrl(term);
    console.log(`Search 回查 ${index + 1}/${searchTerms.length}：${term}`);

    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 90_000 });
    try {
      await page.waitForSelector("article", { timeout: 30_000 });
    } catch {
      console.log(`Search 暂无可解析结果：${term}`);
      continue;
    }

    for (let i = 0; i < config.maxScrollsPerSearch; i += 1) {
      const visibleTweets = await scrapeVisibleTweets(page, "search", term, nowIso());
      const freshTweets = visibleTweets.filter((tweet) => {
        if (seenTweetIds.has(tweet.tweet_id)) return false;
        seenTweetIds.add(tweet.tweet_id);
        return true;
      });

      if (freshTweets.length > 0) onTweets(freshTweets);

      console.log(
        `Search ${term}: scroll ${i + 1}/${config.maxScrollsPerSearch}, visible=${visibleTweets.length}, new=${freshTweets.length}, search_total=${seenTweetIds.size}`
      );

      await page.mouse.wheel(0, 3200);
      await sleep(config.scrollDelayMs);
    }
  }

  return { searched: searchTerms.length, seen: seenTweetIds.size };
}

function buildSearchUrl(term: string): string {
  const query = encodeURIComponent(`"${term}"`);
  return `https://x.com/search?q=${query}&src=typed_query&f=live`;
}
