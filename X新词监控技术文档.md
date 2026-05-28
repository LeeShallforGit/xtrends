# X 新词监控晨报工具技术文档

## 1. 技术目标

实现一个本地运行的 X/Twitter 新词监控工具。

工具通过 Playwright 控制本地浏览器，复用用户自己的 X 登录态，抓取指定 X Lists 和 X Search 页面内容，解析推文数据，存入 SQLite，再通过规则和 LLM 抽取、归并、评分候选新词，最后生成 Markdown 晨报。

第一版只针对 X/Twitter，不接其他平台。

## 2. 推荐技术栈

推荐：

```txt
Node.js
TypeScript
Playwright
SQLite
OpenAI / Gemini / DeepSeek / Qwen API
```

不推荐第一版使用 X 官方 API。

原因：

- 官方 API 成本不适合个人本地监控。
- 本地工具不需要全量实时流。
- Playwright + 本地登录态更适合个人使用。
- X List 页面已经能满足大部分发现需求。

## 3. 推荐目录结构

```txt
x-newword-monitor/
  package.json
  tsconfig.json
  .env
  config.json
  lists.json
  watchlist.txt
  chrome-profile/
  data/
    tweets.sqlite
  reports/
    2026-05-24.md
  src/
    main.ts
    browser.ts
    scrapeList.ts
    scrapeSearch.ts
    parseTweet.ts
    db.ts
    extractCandidates.ts
    normalizeTerms.ts
    scoreTerms.ts
    generateReport.ts
    llm.ts
    utils.ts
```

## 4. 配置文件

### 4.1 config.json

```json
{
  "hoursBack": 24,
  "maxScrollsPerList": 80,
  "maxScrollsPerSearch": 25,
  "scrollDelayMs": 1500,
  "maxSearchCandidates": 50,
  "minCandidateMentions": 2,
  "minCandidateScore": 5,
  "reportLanguage": "zh",
  "browserProfilePath": "./chrome-profile",
  "headless": false,
  "timezone": "Asia/Shanghai"
}
```

### 4.2 lists.json

```json
[
  {
    "name": "ai-builders",
    "url": "https://x.com/i/lists/123456789"
  },
  {
    "name": "ai-researchers",
    "url": "https://x.com/i/lists/987654321"
  },
  {
    "name": "ai-infra",
    "url": "https://x.com/i/lists/111111111"
  }
]
```

### 4.3 watchlist.txt

备用账号池，第一版可以不逐个抓主页。

```txt
scaling01
alexalbert__
perplexity_ai
WesRoth
cline
JeffDean
googledevs
OpenAIDevs
huggingface
ycombinator
```

### 4.4 .env

```txt
LLM_PROVIDER=openai
OPENAI_API_KEY=your_key_here
GEMINI_API_KEY=your_key_here
DEEPSEEK_API_KEY=your_key_here
```

具体用哪个 LLM 由实现者选择。

## 5. 总体流程

```txt
读取配置
↓
打开 Playwright 持久化浏览器
↓
依次抓取 X Lists
↓
解析 article 节点为 tweets
↓
写入 SQLite
↓
从 tweets 中规则抽取候选词
↓
计算初步分数
↓
选择 Top 候选词
↓
对 Top 候选词做 X Search 回查
↓
把搜索结果写入 SQLite
↓
重新抽取、归并、评分
↓
调用 LLM 做候选词归一和判断
↓
调用 LLM 生成 Markdown 晨报
↓
写入 reports/YYYY-MM-DD.md
```

## 6. Playwright 浏览器实现

使用持久化浏览器 profile：

```ts
import { chromium } from "playwright";

export async function createBrowserContext(config) {
  return chromium.launchPersistentContext(config.browserProfilePath, {
    headless: config.headless ?? false,
    viewport: { width: 1440, height: 1000 }
  });
}
```

第一次运行时，浏览器会打开 X，用户需要手动登录。

后续运行复用：

```txt
./chrome-profile
```

不要每次重新登录。

默认不要使用 headless。

## 7. 抓取 X List

### 7.1 入口

```txt
https://x.com/i/lists/{list_id}
```

### 7.2 抓取逻辑

伪代码：

```ts
for (const list of lists) {
  await page.goto(list.url, { waitUntil: "domcontentloaded" });
  await waitForTimeline();

  for (let i = 0; i < config.maxScrollsPerList; i++) {
    const articles = await collectArticles(page);
    const tweets = articles.map(parseTweetArticle);
    await db.upsertTweets(tweets);

    await page.mouse.wheel(0, 3000);
    await page.waitForTimeout(config.scrollDelayMs);
  }
}
```

### 7.3 选择器原则

不要依赖 X 的 class name。

优先使用：

```txt
article
time[datetime]
a[href*="/status/"]
```

原因：

- X 的 class name 经常变化。
- article、time、status link 相对稳定。

## 8. 抓取 X Search

### 8.1 Search URL

对候选词使用搜索回查：

```txt
https://x.com/search?q=%22{encoded_candidate}%22&src=typed_query&f=live
```

注意：

- 候选词需要 URL encode。
- 建议加双引号。
- 使用 `f=live` 获取最新结果。

### 8.2 搜索回查目的

搜索回查用于补充：

- 项目方原推
- 小号首发
- 账号池外的独立提及
- 更准确的最早时间
- 更完整的点赞/转发信号

### 8.3 Search 抓取量

每个候选词滚动：

```txt
maxScrollsPerSearch = 25
```

第一版不建议超过 50 个候选词回查。

## 9. 推文解析

### 9.1 需要解析字段

每条推文至少解析：

- tweet_id
- tweet_url
- author_handle
- author_name
- text
- raw_text
- posted_at
- likes
- reposts
- replies
- quotes
- views
- is_repost
- is_quote
- original_author_handle
- original_tweet_url
- source
- source_name
- scraped_at

### 9.2 tweet_id 解析

从 status URL 中提取：

```txt
https://x.com/{handle}/status/{tweet_id}
```

如果一篇 article 内有多个 status URL，优先取最核心的 URL。

### 9.3 时间解析

优先读取：

```html
time[datetime]
```

不要依赖页面显示的：

```txt
2h
5m
Apr 16
```

### 9.4 文本解析

可以先保存：

- raw_text：article.innerText 原始文本
- text：清洗后的文本

需要尽量清理：

```txt
Reply
Repost
Like
View
Show more
Translate post
```

第一版可以允许 clean_text 不完美，但 raw_text 必须保存。

### 9.5 点赞数解析

需要统一转换为整数。

支持：

```txt
123 -> 123
1.2K -> 1200
3K -> 3000
1.1M -> 1100000
3万 -> 30000
1.2万 -> 12000
```

工具函数示例：

```ts
function parseCount(input: string): number {
  const s = input.trim().replace(/,/g, "");
  if (!s) return 0;

  if (s.endsWith("K")) return Math.round(parseFloat(s) * 1000);
  if (s.endsWith("M")) return Math.round(parseFloat(s) * 1000000);
  if (s.endsWith("万")) return Math.round(parseFloat(s) * 10000);

  const n = parseInt(s, 10);
  return Number.isFinite(n) ? n : 0;
}
```

## 10. SQLite 表设计

### 10.1 tweets

```sql
CREATE TABLE IF NOT EXISTS tweets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tweet_id TEXT UNIQUE,
  tweet_url TEXT,
  author_handle TEXT,
  author_name TEXT,
  text TEXT,
  raw_text TEXT,
  posted_at TEXT,
  likes INTEGER DEFAULT 0,
  reposts INTEGER DEFAULT 0,
  replies INTEGER DEFAULT 0,
  quotes INTEGER DEFAULT 0,
  views INTEGER DEFAULT 0,
  is_repost INTEGER DEFAULT 0,
  is_quote INTEGER DEFAULT 0,
  original_author_handle TEXT,
  original_tweet_url TEXT,
  source TEXT,
  source_name TEXT,
  scraped_at TEXT
);
```

### 10.2 candidates

```sql
CREATE TABLE IF NOT EXISTS candidates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  raw_term TEXT,
  canonical_term TEXT,
  category TEXT,
  first_seen_at TEXT,
  last_seen_at TEXT,
  mention_count INTEGER DEFAULT 0,
  unique_author_count INTEGER DEFAULT 0,
  total_likes INTEGER DEFAULT 0,
  max_likes INTEGER DEFAULT 0,
  score REAL DEFAULT 0,
  brand_risk TEXT,
  root_potential TEXT,
  created_at TEXT
);
```

### 10.3 candidate_mentions

```sql
CREATE TABLE IF NOT EXISTS candidate_mentions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  candidate_id INTEGER,
  tweet_id TEXT,
  author_handle TEXT,
  evidence_text TEXT,
  likes INTEGER DEFAULT 0,
  posted_at TEXT
);
```

### 10.4 authors

```sql
CREATE TABLE IF NOT EXISTS authors (
  handle TEXT PRIMARY KEY,
  name TEXT,
  category TEXT,
  weight REAL DEFAULT 1,
  notes TEXT
);
```

authors 表可选，但建议实现。

它用于给权威账号、官方账号、大博主加权。

## 11. 候选词抽取

不要把所有推文全文直接丢给 AI。

正确流程：

```txt
推文全文
↓
本地规则抽取候选词
↓
候选词聚合
↓
候选包交给 LLM 归并和判断
```

### 11.1 发布语境关键词

优先从包含这些词的推文中抽候选：

```txt
Introducing
Meet
launched
released
announcing
now available
open-source
new model
new SDK
new benchmark
leaked
spotted
```

中文：

```txt
发布
上线
开源
泄露
模型
新版本
基准测试
```

### 11.2 正则模式

可匹配：

```txt
[A-Z][A-Za-z0-9.-]+ \d+(\.\d+)?
[A-Z][A-Za-z0-9.-]+-[A-Za-z0-9.-]+
[A-Za-z0-9.-]+ SDK
[A-Za-z0-9.-]+ Agent
[A-Za-z0-9.-]+ Agents
[A-Za-z0-9.-]+ Bench
[A-Za-z0-9.-]+ Benchmark
[A-Za-z0-9.-]+ TTS
[A-Za-z0-9.-]+ VLM
[A-Za-z0-9.-]+ Code
[A-Za-z0-9.-]+ API
```

### 11.3 候选词过滤

过滤掉：

- 太短的词
- 普通英语词
- 单独的大厂名
- URL
- handle
- hashtag 噪音
- 已知老词
- 明显不是 AI/技术/产品相关的词

## 12. 候选词归一

归一分两层：

### 12.1 规则归一

本地先做简单 normalize：

- trim
- 去掉多余标点
- 大小写统一
- 去掉 Introducing / Meet 等前缀
- 去掉多余空格

### 12.2 LLM 归一

把候选词和证据推文打包给 LLM，让 LLM 输出：

```json
[
  {
    "canonical_term": "Claude Opus 4.7",
    "aliases": ["Opus 4.7", "Claude Opus 4.7"],
    "category": "model",
    "brand_risk": "high",
    "root_potential": "low",
    "reason": "大厂模型品牌延伸，适合做周边内容，不适合独立 root。"
  }
]
```

### 12.3 LLM 不应处理全量推文

每个候选词只给 3-10 条证据推文。

不要把几千条推文全部发给 LLM。

## 13. 评分规则

第一版可以使用简单评分：

```txt
score =
  unique_author_count * 3
+ log10(total_likes + 1) * 5
+ official_author_count * 8
+ high_weight_author_count * 5
+ search_backfill_author_count * 2
+ velocity_score
- brand_risk_penalty
- same_source_repost_penalty
```

### 13.1 velocity_score

```txt
6 小时内 >= 5 个独立账号：+8
12 小时内 >= 5 个独立账号：+5
24 小时内 >= 5 个独立账号：+3
```

### 13.2 brand_risk_penalty

如果是大厂品牌主词，扣分：

```txt
Claude
ChatGPT
Gemini
OpenAI
Google
Microsoft
Anthropic
Perplexity
```

但如果是生态衍生词，不要过度扣分：

```txt
OpenAI Agents SDK
Gemini Flash TTS
Claude Code workflow
```

### 13.3 same_source_repost_penalty

如果所有提及都来自同一个原推的转发，扣分。

这说明它可能只是单源扩散，不是多个独立账号自然提及。

## 14. LLM 使用策略

### 14.1 便宜模型用途

便宜模型用于：

- 候选词归并
- 判断类别
- 判断同义词
- 判断品牌风险
- 判断 root potential

可用模型：

```txt
Gemini Flash
GPT mini 系列
DeepSeek
Qwen API
本地 Qwen
```

### 14.2 好模型用途

好模型只用于最后生成报告。

输入应为结构化数据，而不是原始全量推文。

### 14.3 候选归并 Prompt

```txt
你是一个 AI 新词监控分析员。
请把输入中的候选词进行归并。

要求：
1. 合并同一概念的不同写法。
2. 不要把不同产品、模型、SDK 错误合并。
3. 输出 canonical_term、aliases、category、brand_risk、root_potential、reason。
4. category 可选：model、sdk、tool、benchmark、paper、dataset、workflow、company、unknown。
5. brand_risk 可选：low、medium、high。
6. root_potential 可选：low、medium、high。
7. 必须输出 JSON。
```

### 14.4 报告生成 Prompt

```txt
你是一个 AI 新词监控分析员。
请根据结构化数据生成中文 Markdown 晨报。

优先判断：
1. 传播强度
2. 是否为独立新词
3. 是否有 SEO/工具站/root 机会
4. 是否只是大厂品牌延伸
5. 是否只是同源转发

不要夸大。
不要把所有热词都说成机会。
每个判断必须引用证据账号和证据文本。

报告分为：
1. 强信号
2. Root 候选
3. 观察项
4. 噪音项
```

## 15. 报告生成

输出路径：

```txt
reports/YYYY-MM-DD.md
```

报告开头需要包含：

```md
# X 新词监控晨报

日期：2026-05-24
监控窗口：过去 24 小时
数据来源：X Lists + X Search 回查
抓取推文数：3264
候选词数：187
入选词数：24

说明：提及人数为监控池内提及，不代表全网真实提及人数。
```

每个词条格式：

```md
### 1. Claude Opus 4.7

- 分类：model
- 提及人数：12
- 总点赞量：18,420
- 最高点赞：6,800
- 提及账号：scaling01、alexalbert__、perplexity_ai、WesRoth
- 最早/最新：2026-04-16 20:34 -> 2026-04-17 06:18
- 品牌风险：high
- Root 潜力：low
- 证据：
  - scaling01：Claude Opus 4.7 leaking on Google Cloud it's time
  - alexalbert__：Claude Opus 4.7 is pretty good at Vending-Bench 2
- 判断：
  这是今天最强的模型发布/泄露链条之一，强度很高。但属于大厂成熟品牌延伸，不适合抢独立 root，更适合观察 benchmark、插件、教程、对比页等衍生需求。
```

## 16. 性能预估

### 16.1 单次运行时间

```txt
1 个 X List，滚 50-80 次：3-8 分钟
3-5 个 X List：15-40 分钟
20-50 个候选词搜索回查：10-30 分钟
AI 抽取/归并/报告：2-10 分钟
```

总计：

```txt
20-60 分钟
```

适合每天早上跑一次。

### 16.2 数据规模

每天几千条推文，SQLite 足够。

不需要 Postgres。

## 17. 抓取限制和风险

### 17.1 X 页面可能改版

DOM selector 不要写死。

尽量使用：

```txt
article
time[datetime]
a[href*="/status/"]
```

少依赖复杂 class name。

### 17.2 登录态可能失效

如果抓取失败，应提示用户：

```txt
请手动打开浏览器重新登录 X。
```

### 17.3 限流

不要高频抓。

建议：

```txt
每天 1-2 次
一次 20-60 分钟
不并发
```

### 17.4 数据不完整

这不是全网监控。

报告必须注明：

```txt
数据来源：自定义 X Lists + X Search 回查
提及人数不是全网提及人数
```

### 17.5 图片文字抓不到

第一版不做 OCR。

如果很多发布信息在截图里，后续再加 OCR。

### 17.6 视频/Spaces 不抓

第一版只抓文本推文。

## 18. 执行入口

建议命令：

```txt
npm run monitor
```

内部流程：

```txt
main.ts
  -> loadConfig()
  -> initDb()
  -> createBrowserContext()
  -> scrapeLists()
  -> extractCandidates()
  -> searchBackfill()
  -> normalizeCandidates()
  -> scoreCandidates()
  -> generateReport()
```

## 19. 第一版验收标准

第一版完成后，需要满足：

1. 第一次运行能打开浏览器并允许用户手动登录 X。
2. 第二次运行能复用登录态。
3. 能读取 `lists.json` 中多个 X List。
4. 能滚动抓取推文。
5. 能把推文写入 SQLite。
6. 能按 tweet_id 去重。
7. 能解析作者、正文、时间、URL、点赞。
8. 能从最近 24 小时推文中抽候选词。
9. 能对 Top 候选词做 X Search 回查。
10. 能统计提及人数、提及账号、点赞量、最早/最新时间。
11. 能调用 LLM 做归并和判断。
12. 能生成 `reports/YYYY-MM-DD.md`。

## 20. 实现注意事项

1. 不要一开始做过度工程。
2. 所有原始推文先落库，方便之后重新分析。
3. 不要把几千条推文全部丢给 LLM。
4. 不要并发打开很多 X 页面。
5. 不要用 class name 做强依赖。
6. 不要把强信号等同于 root 机会。
7. 不要把大厂品牌主词误判成适合注册域名的独立 root。
8. Search 回查很重要，它能补充账号池外的首发者和独立提及。
9. 第一版不追求完美解析转推/引用，但要保存 raw_text 和 tweet_url。
10. 报告里必须保留证据推文，方便人工判断。
