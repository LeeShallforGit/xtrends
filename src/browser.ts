import path from "node:path";
import fs from "node:fs";
import { chromium, BrowserContext } from "playwright";
import { AppConfig } from "./types.js";

export async function createBrowserContext(config: AppConfig): Promise<BrowserContext> {
  const profilePath = path.resolve(process.cwd(), config.browserProfilePath);
  const executablePath = resolveBrowserExecutablePath(config);

  const context = await chromium.launchPersistentContext(profilePath, {
    ...(executablePath ? { executablePath } : {}),
    headless: config.headless,
    viewport: { width: 1440, height: 1000 },
    locale: "en-US",
    timezoneId: config.timezone,
    ignoreDefaultArgs: ["--enable-automation"],
    args: ["--disable-blink-features=AutomationControlled"]
  });

  await restoreXCookies(context);
  return context;
}

function resolveBrowserExecutablePath(config: AppConfig): string | undefined {
  const configured = config.browserExecutablePath?.trim();
  if (configured && fs.existsSync(configured)) return configured;

  const commonPaths = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"
  ];

  return commonPaths.find((candidate) => fs.existsSync(candidate));
}

async function restoreXCookies(context: BrowserContext): Promise<void> {
  const cookiesPath = path.join(process.cwd(), "data", "x-cookies.json");
  if (!fs.existsSync(cookiesPath)) return;

  try {
    const cookies = JSON.parse(fs.readFileSync(cookiesPath, "utf8"));
    if (Array.isArray(cookies) && cookies.length > 0) {
      await context.addCookies(cookies);
    }
  } catch {
    // Ignore malformed cookie backups; the persistent profile may still be usable.
  }
}
