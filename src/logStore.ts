export type LogEntry = {
  id: number;
  level: "info" | "error";
  message: string;
  created_at: string;
};

const maxEntries = 2000;
const entries: LogEntry[] = [];
let nextId = 1;
let patched = false;

export function addLog(level: "info" | "error", message: string): void {
  entries.push({
    id: nextId++,
    level,
    message,
    created_at: new Date().toISOString()
  });

  if (entries.length > maxEntries) entries.splice(0, entries.length - maxEntries);
}

export function getLogs(afterId = 0): LogEntry[] {
  return entries.filter((entry) => entry.id > afterId);
}

export function patchConsoleForLogs(): void {
  if (patched) return;
  patched = true;

  const originalLog = console.log.bind(console);
  const originalError = console.error.bind(console);

  console.log = (...args: unknown[]) => {
    addLog("info", formatArgs(args));
    originalLog(...args);
  };

  console.error = (...args: unknown[]) => {
    addLog("error", formatArgs(args));
    originalError(...args);
  };
}

function formatArgs(args: unknown[]): string {
  return args
    .map((arg) => {
      if (typeof arg === "string") return arg;
      if (arg instanceof Error) return arg.stack ?? arg.message;
      try {
        return JSON.stringify(arg);
      } catch {
        return String(arg);
      }
    })
    .join(" ");
}
