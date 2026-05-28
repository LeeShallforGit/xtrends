export function cleanTweetText(raw: string): string {
  const dropExact = new Set([
    "Reply",
    "Repost",
    "Like",
    "View",
    "Views",
    "Show more",
    "Translate post",
    "Quote",
    "Share"
  ]);

  const lines = String(raw || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  let start = 0;
  const firstHandleIndex = lines.findIndex((line) => /^@\w{1,15}$/.test(line));
  if (firstHandleIndex >= 0) {
    start = firstHandleIndex + 1;
    if (lines[start] === "·") start += 1;
    if (/^\d+[smhd]$/.test(lines[start] || "")) start += 1;
  }

  while (start < lines.length) {
    const line = lines[start] || "";
    if (line === "Replying to" || /^@\w{1,15}$/.test(line) || line === "and" || line === "·") {
      start += 1;
      continue;
    }
    break;
  }

  return lines
    .slice(start)
    .filter((line) => {
      if (!line) return false;
      if (dropExact.has(line)) return false;
      if (/^@\w{1,15}$/.test(line)) return false;
      if (/^\d+[smhd]$/.test(line)) return false;
      if (/^\d{1,6}$/.test(line)) return false;
      if (line === "·") return false;
      if (line === "Replying to") return false;
      return true;
    })
    .join("\n")
    .trim();
}
