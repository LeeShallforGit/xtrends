import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import fs from "node:fs";
import path from "node:path";
import { loadConfig } from "./config.js";
import { createBrowserContext } from "./browser.js";

const config = loadConfig();
const context = await createBrowserContext(config);
const page = context.pages()[0] ?? await context.newPage();

await page.goto("https://x.com/i/flow/login", { waitUntil: "domcontentloaded" });
console.log("浏览器已打开。请手动登录 X。");
console.log("确认能看到 X 首页或你的 List 页面后，回到这个终端按 Enter；不要用 Ctrl+C。");

const rl = readline.createInterface({ input, output });
await rl.question("登录完成后按 Enter 保存登录态并关闭浏览器...");
rl.close();

const cookies = await context.cookies("https://x.com");
const hasAuthToken = cookies.some((cookie) => cookie.name === "auth_token");
if (hasAuthToken) {
  fs.mkdirSync(path.join(process.cwd(), "data"), { recursive: true });
  fs.writeFileSync(path.join(process.cwd(), "data", "x-cookies.json"), JSON.stringify(cookies, null, 2), "utf8");
}

await context.close();

if (!hasAuthToken) {
  console.log("没有检测到 X auth_token cookie，登录态还没有保存成功。请重新运行 npm run login，并确认不是只登录了 Google/Apple，而是真的进入了 X 首页。");
  process.exitCode = 1;
} else {
  console.log("已检测到 X 登录 cookie，并保存登录态到 chrome-profile/。现在可以运行 npm run monitor。");
}
