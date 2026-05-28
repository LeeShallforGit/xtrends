# X 新词监控晨报工具

本地运行的一次性 X/Twitter 新词监控脚本。当前流程先完成抓取、入库、DeepSeek AI 提词归并和 Markdown 报告闭环。X Search 回查代码保留，但默认关闭。

## 一键运行

```bash
npm run app
```

这个命令会启动 Dashboard，并打开 X 浏览器会话。你确认登录后回终端按 Enter，程序会自动完成抓 List、DeepSeek AI 提词和报告生成。Dashboard 里有“运行日志”标签，可以边跑边看进度。

## 使用方式

1. 安装依赖：

```bash
npm install
```

2. 把 `lists.json` 里的 URL 换成你的 X List URL：

```json
[
  {
    "name": "ai-builders",
    "url": "https://x.com/i/lists/你的list_id"
  }
]
```

3. 第一次登录：

```bash
npm run login
```

浏览器打开后手动登录 X，登录态会保存在 `chrome-profile/`。

如果第三方登录提示“browser or app may not be secure”，优先用 X 的邮箱/用户名/手机号 + 密码登录，不要走 Google 登录。工具默认会尽量使用本机 Chrome；也可以在 `config.json` 里修改 `browserExecutablePath` 指向 Edge 或其他 Chrome 路径。

4. 跑一次监控：

```bash
npm run monitor
```

如果登录态关闭后恢复不稳定，可以用同一个浏览器会话直接登录并抓取。这个命令会在抓取完成后自动调用 DeepSeek 做 AI 提词和归并：

```bash
npm run monitor:live
```

5. 打开本地 Dashboard：

```bash
npm run dashboard
```

然后访问 `http://localhost:4173`。页面包含全部推文、提取词排名和 Search 回查数据，支持今天、昨天、近三天、本周和全部筛选。

如果抓取中途停了，但 `tweets.sqlite` 里已经有推文，可以先只用规则重算候选词和报告：

```bash
npm run analyze
```

## DeepSeek AI 提词

把 DeepSeek key 填到 `.env`：

```txt
DEEPSEEK_API_KEY=你的key
DEEPSEEK_MODEL=deepseek-v4-flash
```

然后运行：

```bash
npm run analyze:ai
```

这个命令会读取 `data/tweets.sqlite` 里最近 24 小时的推文，分批调用 DeepSeek 做结构化提词，再做一次跨批 canonical 归并，最后重写当天 `candidates` / `candidate_mentions` 并生成报告。日常使用时，`npm run monitor:live` 已经会自动执行这一步；`analyze:ai` 主要用于不重新抓取、只重算 AI 结果。

当前推荐 `deepseek-v4-flash`：这个任务只是实体提取、去噪和归并，不需要高强度推理；flash 成本更低。`deepseek-v4-pro` 更适合复杂推理或长文分析。旧模型名 `deepseek-chat` / `deepseek-reasoner` 只是兼容别名，官方文档显示会在 2026-07-24 废弃。

输出：

- 原始数据：`data/tweets.sqlite`
- 当日报告：`reports/YYYY-MM-DD.md`

## 当前第一版边界

- 只抓 `lists.json` 里的 X Lists。
- 默认每个 List 目标约 1200 条推文，最多滚动 150 次，每次滚动后等待 3 秒，实际数量取决于 List 内容和 X 页面返回。
- 会对 Top 候选关键词做 X Search 回查，报告里的 `Search 回查抓到 posts` 是脚本滚动抓到的近似值，不是 X 全网总量。
- 报告里的证据文本保留原文，不翻译。
- 候选词由本地规则抽取，后续再接 DeepSeek 做归并和判断。
- 暂不做官方 API、OCR、域名检查、SEO 搜索量检查。
