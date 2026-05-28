import fs from "node:fs";
import path from "node:path";
import { AppConfig, XListConfig } from "./types.js";

const defaultConfig: AppConfig = {
  hoursBack: 24,
  targetTweetCount: 1200,
  targetTweetCountPerList: 1200,
  maxScrollsPerList: 150,
  maxScrollsPerSearch: 25,
  maxSearchCandidates: 30,
  scrollDelayMs: 3000,
  browserProfilePath: "./chrome-profile",
  headless: false,
  timezone: "Asia/Shanghai",
  enableSearchBackfill: false,
  maxEvidencePerTerm: 5,
  minCandidateMentions: 2,
  aiBatchSize: 35,
  aiMaxTweets: 1200,
  aiMinConfidence: 0.55,
  reportLanguage: "zh"
};

export function loadConfig(cwd = process.cwd()): AppConfig {
  const configPath = path.join(cwd, "config.json");
  if (!fs.existsSync(configPath)) return defaultConfig;

  const raw = JSON.parse(fs.readFileSync(configPath, "utf8")) as Partial<AppConfig>;
  return { ...defaultConfig, ...raw };
}

export function loadLists(cwd = process.cwd()): XListConfig[] {
  const listsPath = path.join(cwd, "lists.json");
  if (!fs.existsSync(listsPath)) {
    throw new Error("缺少 lists.json，请先配置至少一个 X List URL。");
  }

  const lists = JSON.parse(fs.readFileSync(listsPath, "utf8")) as XListConfig[];
  return lists.filter((list) => list.name?.trim() && list.url?.trim());
}

export function ensureRuntimeDirs(cwd = process.cwd()): void {
  for (const dir of ["data", "reports"]) {
    fs.mkdirSync(path.join(cwd, dir), { recursive: true });
  }
}

export function hasPlaceholderList(lists: XListConfig[]): boolean {
  return lists.some((list) => list.url.includes("123456789"));
}
