import fs from "node:fs";
import path from "node:path";
import { AppConfig, CandidateTerm, Tweet, XListConfig } from "./types.js";
import { todayInTimezone } from "./utils.js";

export function writeReport(args: {
  config: AppConfig;
  lists: XListConfig[];
  tweets: Tweet[];
  terms: CandidateTerm[];
  outputDate?: string;
}): string {
  const { config, lists, tweets, terms } = args;
  const date = args.outputDate ?? todayInTimezone(config.timezone);
  const reportPath = path.join(process.cwd(), "reports", `${date}.md`);
  const selected = terms.filter((term) => term.unique_author_count >= config.minCandidateMentions || term.max_likes >= 50);

  const strongSignals = selected
    .filter((term) => term.unique_author_count >= config.minCandidateMentions && term.score >= 10)
    .slice(0, 20);
  const rootCandidates = selected
    .filter((term) => term.root_potential !== "low" && !strongSignals.includes(term))
    .slice(0, 20);
  const observations = selected
    .filter((term) => !strongSignals.includes(term) && !rootCandidates.includes(term))
    .slice(0, 20);
  const noise = terms
    .filter((term) => term.unique_author_count < config.minCandidateMentions && term.max_likes < 50)
    .slice(0, 20);

  const lines = [
    "# X 新词监控晨报",
    "",
    `日期：${date}`,
    `监控窗口：过去 ${config.hoursBack} 小时`,
    `数据来源：${lists.map((list) => list.name).join("、")}`,
    `抓取推文数：${tweets.length}`,
    `候选词数：${terms.length}`,
    `入选词数：${selected.length}`,
    "",
    "说明：提及人数为监控池内提及，不代表全网真实提及人数。证据文本保留原文，未翻译。",
    "",
    renderSection("强信号", strongSignals),
    renderSection("Root 候选", rootCandidates),
    renderSection("观察项", observations),
    renderSection("噪音项", noise)
  ];

  fs.writeFileSync(reportPath, lines.join("\n"), "utf8");
  return reportPath;
}

function renderSection(title: string, terms: CandidateTerm[]): string {
  const lines = [`## ${title}`, ""];
  if (terms.length === 0) {
    lines.push("暂无。", "");
    return lines.join("\n");
  }

  terms.forEach((term, index) => {
    lines.push(`### ${index + 1}. ${term.canonical_term}`);
    lines.push("");
    lines.push(`- 分类：${term.category}`);
    lines.push(`- 提及人数：${term.unique_author_count}`);
    lines.push(`- 提及次数：${term.mention_count}`);
    lines.push(`- 总点赞量：${term.total_likes}`);
    lines.push(`- 最高点赞：${term.max_likes}`);
    lines.push(`- Search 回查抓到 posts：${term.search_post_count}`);
    lines.push(`- Search 回查独立账号：${term.search_unique_author_count}`);
    lines.push(`- 提及账号：${formatAuthors(term)}`);
    lines.push(`- 最早/最新：${term.first_seen_at || "未知"} -> ${term.last_seen_at || "未知"}`);
    lines.push(`- 品牌风险：${term.brand_risk}`);
    lines.push(`- Root 潜力：${term.root_potential}`);
    lines.push(`- 判断：${term.reason}`);
    lines.push("- 证据：");

    for (const mention of term.mentions) {
      const author = mention.author_handle ? `@${mention.author_handle}` : "unknown";
      lines.push(`  - ${author}：${mention.evidence_text}`);
      lines.push(`    ${mention.tweet_url}`);
    }

    lines.push("");
  });

  return lines.join("\n");
}

function formatAuthors(term: CandidateTerm): string {
  const authors = Array.from(new Set(term.mentions.map((mention) => mention.author_handle).filter(Boolean)));
  return authors.length > 0 ? authors.map((author) => `@${author}`).join("、") : "未知";
}
