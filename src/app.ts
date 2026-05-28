import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import fs from "node:fs";
import path from "node:path";
import { createBrowserContext } from "./browser.js";
import { loadConfig, loadLists } from "./config.js";
import { patchConsoleForLogs } from "./logStore.js";
import { runMonitor } from "./runMonitor.js";
import { startDashboardServer } from "./dashboard.js";

patchConsoleForLogs();

async function main(): Promise<void> {
  const dashboard = await startDashboardServer();
  console.log(`可以打开 Dashboard 查看运行日志：${dashboard.url}`);

  const config = loadConfig();
  const lists = loadLists();
  const context = await createBrowserContext(config);
  const page = context.pages()[0] ?? await context.newPage();

  try {
    await page.goto(lists[0]?.url ?? "https://x.com/home", { waitUntil: "domcontentloaded" });
    console.log("浏览器已打开。请在这个浏览器里确认已经登录 X，并且能看到你的 List 或 X 首页。");
    console.log("确认后回到终端按 Enter，程序会不关闭浏览器，直接在同一个会话里开始抓取。");

    const rl = readline.createInterface({ input, output });
    await rl.question("确认已登录后按 Enter 开始抓取...");
    rl.close();

    const cookies = await context.cookies("https://x.com");
    const hasAuthToken = cookies.some((cookie) => cookie.name === "auth_token");
    if (hasAuthToken) {
      fs.mkdirSync(path.join(process.cwd(), "data"), { recursive: true });
      fs.writeFileSync(path.join(process.cwd(), "data", "x-cookies.json"), JSON.stringify(cookies, null, 2), "utf8");
    } else {
      console.log("警告：没有检测到 X auth_token cookie，但仍会尝试使用当前页面会话继续抓取。");
    }

    await runMonitor(context);
    console.log(`全部完成。刷新 Dashboard 查看结果：${dashboard.url}`);
  } finally {
    await context.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
});
