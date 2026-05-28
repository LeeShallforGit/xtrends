import { AppConfig, XListConfig } from "./types.js";
import { AppDb } from "./db.js";
import { extractCandidatesWithAi } from "./aiExtract.js";
import { writeReport } from "./generateReport.js";
import { todayInTimezone } from "./utils.js";

export async function runAiAnalysis(args: {
  db: AppDb;
  config: AppConfig;
  lists: XListConfig[];
}): Promise<{ tweetCount: number; termCount: number; reportPath: string }> {
  const { db, config, lists } = args;
  const tweets = db.getRecentTweets(config.hoursBack);
  const terms = await extractCandidatesWithAi(tweets, config);
  const analysisDate = todayInTimezone(config.timezone);

  db.replaceCandidates(terms, analysisDate);
  const reportPath = writeReport({ config, lists, tweets, terms, outputDate: analysisDate });

  return {
    tweetCount: tweets.length,
    termCount: terms.length,
    reportPath
  };
}
