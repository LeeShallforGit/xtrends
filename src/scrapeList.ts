import { Page } from "playwright";
import path from "node:path";
import { AppConfig, Tweet, XListConfig } from "./types.js";
import { nowIso, sleep } from "./utils.js";
import { scrapeVisibleTweets } from "./scrapeTweets.js";

export async function scrapeLists(
  page: Page,
  lists: XListConfig[],
  config: AppConfig,
  onTweets: (tweets: Tweet[]) => void
): Promise<{ seen: number; scrolls: number }> {
  const seenTweetIds = new Set<string>();
  let scrolls = 0;

  for (const list of lists) {
    const seenInList = new Set<string>();

    console.log(`打开 List：${list.name} ${list.url}`);
    await page.goto(list.url, { waitUntil: "domcontentloaded", timeout: 90_000 });
    await waitForTimelineOrDiagnose(page, list);

    for (let i = 0; i < config.maxScrollsPerList; i += 1) {
      const scrapedAt = nowIso();
      const visibleTweets = await scrapeVisibleTweets(page, "list", list.name, scrapedAt);
      const freshTweets = visibleTweets.filter((tweet) => {
        if (seenInList.has(tweet.tweet_id)) return false;
        seenInList.add(tweet.tweet_id);
        if (seenTweetIds.has(tweet.tweet_id)) return false;
        seenTweetIds.add(tweet.tweet_id);
        return true;
      });

      if (freshTweets.length > 0) onTweets(freshTweets);

      console.log(
        `List ${list.name}: scroll ${i + 1}/${config.maxScrollsPerList}, visible=${visibleTweets.length}, new=${freshTweets.length}, list_total=${seenInList.size}, run_total=${seenTweetIds.size}`
      );

      if (seenInList.size >= config.targetTweetCountPerList) break;

      await page.mouse.wheel(0, 3200);
      await sleep(config.scrollDelayMs);
      scrolls += 1;
    }
  }

  return { seen: seenTweetIds.size, scrolls };
}

async function waitForTimelineOrDiagnose(page: Page, list: XListConfig): Promise<void> {
  try {
    await page.waitForSelector("article", { timeout: 60_000 });
  } catch (error) {
    const screenshotPath = path.join(process.cwd(), "data", `debug-${list.name}-no-article.png`);
    await page.screenshot({ path: screenshotPath, fullPage: true });

    const title = await page.title().catch(() => "");
    const url = page.url();
    const bodyText = await page.locator("body").innerText({ timeout: 5_000 }).catch(() => "");
    const snippet = bodyText.replace(/\s+/g, " ").trim().slice(0, 1000);

    throw new Error(
      [
        `打开 List 后没有找到推文 article：${list.name}`,
        `当前页面标题：${title}`,
        `当前页面 URL：${url}`,
        `页面文本片段：${snippet || "空"}`,
        `已保存诊断截图：${screenshotPath}`
      ].join("\n")
    );
  }
}
