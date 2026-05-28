import { ensureRuntimeDirs, loadConfig, loadLists } from "./config.js";
import { initDb } from "./db.js";
import { extractCandidates } from "./extractCandidates.js";
import { writeReport } from "./generateReport.js";
import { todayInTimezone } from "./utils.js";

ensureRuntimeDirs();
const config = loadConfig();
const lists = loadLists();
const db = initDb();

try {
  const tweets = db.getRecentTweets(config.hoursBack);
  const terms = extractCandidates(tweets, config.maxEvidencePerTerm);
  const analysisDate = todayInTimezone(config.timezone);

  db.replaceCandidates(terms, analysisDate);
  const reportPath = writeReport({ config, lists, tweets, terms, outputDate: analysisDate });

  console.log(`已基于最近 ${config.hoursBack} 小时的 ${tweets.length} 条推文重算候选词。`);
  console.log(`候选词：${terms.length} 个。`);
  console.log(`报告已生成：${reportPath}`);
} finally {
  db.close();
}
