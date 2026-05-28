import { createBrowserContext } from "./browser.js";
import { loadConfig } from "./config.js";
import { runMonitor } from "./runMonitor.js";

async function main(): Promise<void> {
  const config = loadConfig();
  const context = await createBrowserContext(config);

  try {
    await runMonitor(context);
  } finally {
    await context.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
});
