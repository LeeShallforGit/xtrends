export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function todayInTimezone(timezone: string): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
  return formatter.format(new Date());
}

export function parseCount(input: string): number {
  const s = input.trim().replace(/,/g, "");
  if (!s) return 0;

  const lower = s.toLowerCase();
  const value = Number.parseFloat(lower);
  if (!Number.isFinite(value)) return 0;

  if (lower.endsWith("k")) return Math.round(value * 1_000);
  if (lower.endsWith("m")) return Math.round(value * 1_000_000);
  if (lower.endsWith("b")) return Math.round(value * 1_000_000_000);
  if (s.endsWith("万")) return Math.round(value * 10_000);

  const n = Number.parseInt(s, 10);
  return Number.isFinite(n) ? n : 0;
}

export function truncateText(text: string, max = 260): string {
  const compact = text.replace(/\s+/g, " ").trim();
  if (compact.length <= max) return compact;
  return `${compact.slice(0, max - 1)}…`;
}
