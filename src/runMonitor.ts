import { BrowserContext } from "playwright";
import { ensureRuntimeDirs, hasPlaceholderList, loadConfig, loadLists } from "./config.js";
import { initDb } from "./db.js";
import { extractCandidates } from "./extractCandidates.js";
import { scrapeLists } from "./scrapeList.js";
import { searchBackfill } from "./scrapeSearch.js";
import { runAiAnalysis } from "./runAiAnalysis.js";

export async function runMonitor(context: BrowserContext): Promise<void> {
  ensureRuntimeDirs();
  const config = loadConfig();
  const lists = loadLists();

  if (lists.length === 0 || hasPlaceholderList(lists)) {
    throw new Error("请先把 lists.json 里的示例 X List URL 换成你自己的 List URL。");
  }

  const db = initDb();
  const page = context.pages()[0] ?? await context.newPage();

  try {
    const result = await scrapeLists(page, lists, config, (tweets) => {
      const changes = db.upsertTweets(tweets);
      console.log(`写入 SQLite：batch=${tweets.length}, changes=${changes}`);
    });

    const initialTweets = db.getRecentTweets(config.hoursBack);
    const initialTerms = extractCandidates(initialTweets, config.maxEvidencePerTerm);

    let searchResult: { searched: number; seen: number } | undefined;
    if (config.enableSearchBackfill && initialTerms.length > 0) {
      searchResult = await searchBackfill(page, initialTerms, config, (tweets) => {
        const changes = db.upsertTweets(tweets);
        console.log(`写入 Search SQLite：batch=${tweets.length}, changes=${changes}`);
      });
    }

    console.log("");
    console.log("抓取和 Search 回查完成，开始 DeepSeek AI 提词与归并...");
    const aiResult = await runAiAnalysis({ db, config, lists });

    console.log("");
    console.log(`抓取完成：本次新增可见推文 ${result.seen} 条，滚动 ${result.scrolls} 次。`);
    if (searchResult) {
      console.log(`Search 回查：关键词 ${searchResult.searched} 个，抓到可见 posts ${searchResult.seen} 条。`);
    }
    console.log(`最近 ${config.hoursBack} 小时库内推文：${aiResult.tweetCount} 条。`);
    console.log(`AI 候选词：${aiResult.termCount} 个。`);
    console.log(`报告已生成：${aiResult.reportPath}`);
  } finally {
    db.close();
  }
}
