# X 新词监控晨报工具需求文档

## 1. 项目目标

做一个本地运行的 X/Twitter 新词监控工具，用于每天自动抓取一批 AI 博主、AI 项目方、研究员、开发者、投资人账号的最新内容，识别当天出现的新模型、新产品、新 SDK、新 benchmark、新论文、新工具、新概念，并生成 Markdown 晨报。

本项目不做公开产品，只供个人本地使用。

核心目标不是全网监控，而是尽早发现有价值的新词、概念词、产品词和 SEO/root 机会。

## 2. 核心使用场景

用户每天早上或固定时间运行一次本地脚本，脚本自动完成：

1. 打开本地 X 登录态。
2. 抓取指定 X Lists 最近 24 小时内容。
3. 解析推文文本、账号、时间、点赞、转发、引用、URL。
4. 从内容中发现候选新词。
5. 对候选新词进行 X Search 回查。
6. 统计提及人数、提及账号、点赞量、最早/最新时间。
7. 生成一份中文 Markdown 晨报。

## 3. 不做什么

第一版只针对 X/Twitter。

第一版不做：

- GitHub 监控
- Hugging Face 监控
- Product Hunt 监控
- Reddit 监控
- arXiv 监控
- 域名可用性检查
- SEO 搜索量检查
- 图片 OCR
- 视频/Spaces 抓取
- 全网实时监控
- 公开 SaaS 产品
- X 官方 API 接入

## 4. 数据来源

主要数据来源：

- 用户维护的 X private Lists
- X Search 回查页面

推荐优先使用 X Lists，不建议逐个账号刷主页。

原因：

- 账号池可能有几百到上千个账号。
- 一个一个账号刷主页成本高、慢、容易触发限制。
- X List timeline 更接近正常用户浏览行为。
- 大号转发小号内容时，List 中也能看到小号原始内容。

## 5. 账号池策略

账号池不要求完整，因为新词常见传播路径是：

```txt
小号或项目方首发
↓
中型博主转发/引用
↓
大博主二次扩散
↓
更大范围传播
```

所以系统需要采用：

```txt
种子账号池 + 转发扩散捕获 + 候选词搜索回查
```

第一轮从种子账号池发现候选词，第二轮用候选词去 X Search 回查，补充账号池外的项目方、小号、素人和其他独立提及。

## 6. 监控对象

建议用户把账号分成多个 X private List，例如：

- ai-builders
- ai-researchers
- ai-infra
- ai-devtools
- ai-founders
- seo-indie
- vc-ai
- chinese-ai

每个 List 建议 100-300 个账号。

如果账号较多，可以维护多个 List，而不是一个超大 List。

## 7. 输出内容

每日生成：

```txt
reports/YYYY-MM-DD.md
```

晨报包括：

- 日期
- 监控窗口
- 数据来源
- 抓取推文数
- 候选词数
- 入选词数
- 强信号
- root 候选
- 观察项
- 噪音项

## 8. 每个词条需要包含的信息

每个入选词条需要包含：

- 词名
- 分类
- 提及人数
- 总点赞量
- 最高点赞量
- 提及账号
- 最早/最新时间
- 证据推文
- 判断理由
- 是否适合做独立 root
- 品牌风险
- 是否只是同源转发
- 是否需要继续观察

## 9. 报告分类

### 9.1 强信号

强信号是当天传播强、确定性高、值得关注的词。

满足以下条件之一：

- 多个独立账号提及。
- 有官方账号参与。
- 有权威账号参与。
- 短时间内快速扩散。
- 点赞、转发、引用明显高。
- 方向明确，例如模型发布、SDK 发布、benchmark 爆发、工具发布。

强信号不一定适合做 root。

例如大厂模型发布：

```txt
Claude Opus 4.7
Gemini 3.1 Flash TTS
```

这类词热度高，但品牌风险高，不适合直接做独立站 root。

### 9.2 Root 候选

Root 候选是更适合做 SEO 新站、工具站、教程站、目录站、模板站的词。

判断标准：

- 词形独立。
- 不只是大厂品牌主词。
- 能长出用户搜索需求。
- 可以衍生工具、教程、模板、对比页、目录页。
- 当前竞争可能还没完全起来。
- 不只是同一条发布推文的转发。

例如：

```txt
voice agents workflow
sandbox agents
browser agents
agent workflow
Hermes Agent skills
```

### 9.3 观察项

观察项是提及不多，但方向有意思，需要继续看的词。

特征：

- 当前提及人数少。
- 可能是早期信号。
- 有清晰场景。
- 有后续扩散可能。
- 目前证据不足以放入强信号或 root 候选。

### 9.4 噪音项

噪音项包括：

- 老词
- 纯品牌词
- 过于宽泛的词
- 政治/娱乐/无关内容
- 玩笑梗
- 纯转发无独立扩散
- 只有单一来源的软广
- 没有产品/模型/SDK/工具属性的普通话题

## 10. 提及人数定义

提及人数不是全网提及人数。

它的定义是：

```txt
在用户监控的 X Lists + X Search 回查结果中，有多少个不同账号提到该词。
```

报告中需要注明：

```txt
提及人数为监控池内提及，不代表全网真实提及人数。
```

## 11. 点赞量定义

每个候选词需要统计：

- 总点赞量
- 最高单条点赞量
- 平均点赞量，可选
- 权威账号点赞贡献，可选

点赞量只作为辅助信号，不作为唯一判断标准。

## 12. 候选词范围

优先关注以下类型：

### 12.1 模型名

例如：

```txt
Claude Opus 4.7
Gemini 3.1
Qwen3.6-35B-A3B
GPT-Rosalind
```

### 12.2 SDK / 框架 / API

例如：

```txt
OpenAI Agents SDK
Vercel Sandbox
MCP server
Browser agents
Voice agents
```

### 12.3 工具/产品

例如：

```txt
Hermes Agent
Blaxel
Cline
Cursor
```

### 12.4 Benchmark / Eval

例如：

```txt
Vending-Bench 2
SWE-bench
Terminal-Bench
ARC-AGI
```

### 12.5 论文/数据集

例如：

```txt
Meow-10K
new dataset
new eval
new benchmark
```

### 12.6 Workflow / 新概念词

例如：

```txt
long-running agents
browser agents
sandbox agents
voice agents
AI coding workflow
```

## 13. 候选词归并要求

系统需要把近义写法合并为统一 canonical term。

例如：

```txt
Claude Opus 4.7
Opus 4.7
Introducing Claude Opus 4.7
```

合并为：

```txt
Claude Opus 4.7
```

例如：

```txt
OpenAI Agents SDK
Agents SDK
OpenAI Agent SDK
```

合并为：

```txt
OpenAI Agents SDK
```

但不要错误合并：

```txt
Claude Code
Claude Opus
Claude Desktop
```

这些是不同概念。

## 14. 品牌风险判断

报告需要判断该词是否适合做独立 root。

高品牌风险词：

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

大厂品牌主词通常不适合直接做独立站 root。

但大厂生态衍生词可以继续观察，例如：

```txt
OpenAI Agents SDK
Gemini Flash TTS
Claude Code workflow
```

这类词可能适合做：

- 教程页
- 使用指南
- 对比页
- 工具合集
- workflow 站
- 二级长尾词

## 15. 晨报示例格式

```md
# X 新词监控晨报

日期：2026-05-24
监控窗口：过去 24 小时
数据来源：X Lists + X Search 回查
抓取推文数：3264
候选词数：187
入选词数：24

## 强信号

### 1. Claude Opus 4.7

- 提及人数：12
- 总点赞量：18,420
- 最高点赞：6,800
- 提及账号：scaling01、alexalbert__、perplexity_ai、WesRoth
- 最早/最新：2026-04-16 20:34 -> 2026-04-17 06:18
- 证据：
  - scaling01：Claude Opus 4.7 leaking on Google Cloud it's time
  - alexalbert__：Claude Opus 4.7 is pretty good at Vending-Bench 2
- 判断：
  这是今天最强的模型发布/泄露链条之一，强度很高。但属于大厂成熟品牌延伸，不适合抢独立 root，更适合观察 benchmark、插件、教程、对比页等衍生需求。

## Root 候选

### 1. OpenAI Agents SDK

- 提及人数：6
- 总点赞量：4,210
- 提及账号：OpenAIDevs、TheRealAdamG、mattturck、ycombinator
- 最早/最新：2026-04-16 02:15 -> 2026-04-17 00:00
- 证据：
  - OpenAIDevs：With the Agents SDK and Vercel Sandbox...
  - ycombinator：Blaxel is officially a first-class sandbox provider...
- 判断：
  这是一个值得继续挖的生态 root。主词有品牌风险，不建议直接做主词站；但 sandbox agents、voice agents、browser agents、agent workflow 等二级词值得继续查。
```

## 16. 第一版交付标准

第一版需要完成：

1. 能打开本地 X 登录态。
2. 能抓取多个 X List 最近推文。
3. 能存入 SQLite。
4. 能解析作者、时间、正文、URL、点赞。
5. 能抽取候选新词。
6. 能对 Top 候选做 X Search 回查。
7. 能合并统计提及人数、账号、点赞量、最早/最新。
8. 能调用 LLM 生成 Markdown 晨报。
9. 能输出到 `reports/YYYY-MM-DD.md`。

## 17. 最重要的原则

1. 不追求全量，只追求早发现有价值的新词。
2. 不逐个账号主页硬刷，优先用 X List。
3. 不把全部推文直接丢给 AI，先用规则过滤。
4. 不并发高频抓，保持本地真人浏览节奏。
5. 所有原始数据先落库，方便重新分析。
6. 提及人数要注明是监控池内提及，不是全网提及。
7. 强信号不等于 root 候选，报告里必须分开判断。
8. 对大厂品牌词保持谨慎，不要把热度误判成可做站机会。
