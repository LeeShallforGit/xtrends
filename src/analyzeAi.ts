import { ensureRuntimeDirs, loadConfig, loadLists } from "./config.js";
import { initDb } from "./db.js";
import { runAiAnalysis } from "./runAiAnalysis.js";

ensureRuntimeDirs();
const config = loadConfig();
const lists = loadLists();
const db = initDb();

try {
  const result = await runAiAnalysis({ db, config, lists });

  console.log(`已用 DeepSeek 基于最近 ${config.hoursBack} 小时的 ${result.tweetCount} 条推文重算候选词。`);
  console.log(`AI 候选词：${result.termCount} 个。`);
  console.log(`报告已生成：${result.reportPath}`);
} finally {
  db.close();
}
