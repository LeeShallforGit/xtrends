import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { URL } from "node:url";
import Database from "better-sqlite3";
import { pathToFileURL } from "node:url";
import { loadConfig } from "./config.js";
import { getLogs } from "./logStore.js";
import { todayInTimezone } from "./utils.js";

const defaultPort = Number(process.env.PORT ?? 4173);
const cwd = process.cwd();
const dbPath = path.join(cwd, "data", "tweets.sqlite");
const publicDir = path.join(cwd, "public");
const config = loadConfig();

type DateRange = {
  label: string;
  startIso?: string;
  endIso?: string;
  dates?: string[];
};

export type DashboardServer = {
  port: number;
  url: string;
  server: http.Server;
};

export async function startDashboardServer(startPort = defaultPort): Promise<DashboardServer> {
  const server = http.createServer((req, res) => {
    void handleRequest(req, res, startPort).catch((error) => {
      sendJson(res, 500, { error: error instanceof Error ? error.message : String(error) });
    });
  });

  const port = await listenWithFallback(server, startPort);
  const url = `http://localhost:${port}`;
  console.log(`Dashboard 已启动：${url}`);
  return { port, url, server };
}

async function handleRequest(req: http.IncomingMessage, res: http.ServerResponse, port: number): Promise<void> {
  const requestUrl = new URL(req.url ?? "/", `http://localhost:${port}`);

  if (requestUrl.pathname === "/" || requestUrl.pathname === "/dashboard.html") {
    return sendFile(res, path.join(publicDir, "dashboard.html"), "text/html; charset=utf-8");
  }

  if (requestUrl.pathname === "/api/summary") {
    const db = openDb();
    try {
      const range = getRange(requestUrl.searchParams.get("range") ?? "today");
      return sendJson(res, 200, {
        range,
        tweets: countTweets(db, range),
        terms: countTerms(db, range),
        backfilledTerms: countBackfilledTerms(db, range)
      });
    } finally {
      db.close();
    }
  }

  if (requestUrl.pathname === "/api/tweets") {
    const db = openDb();
    try {
      const range = getRange(requestUrl.searchParams.get("range") ?? "today");
      const rows = getTweets(db, range);
      return sendJson(res, 200, { range, rows });
    } finally {
      db.close();
    }
  }

  if (requestUrl.pathname === "/api/terms") {
    const db = openDb();
    try {
      const range = getRange(requestUrl.searchParams.get("range") ?? "today");
      const rows = getTerms(db, range);
      return sendJson(res, 200, { range, rows });
    } finally {
      db.close();
    }
  }

  if (requestUrl.pathname === "/api/backfill") {
    const db = openDb();
    try {
      const range = getRange(requestUrl.searchParams.get("range") ?? "today");
      const rows = getBackfillTerms(db, range);
      return sendJson(res, 200, { range, rows });
    } finally {
      db.close();
    }
  }

  if (requestUrl.pathname === "/api/logs") {
    const afterId = Number(requestUrl.searchParams.get("after") ?? 0);
    return sendJson(res, 200, { rows: getLogs(Number.isFinite(afterId) ? afterId : 0) });
  }

  return sendJson(res, 404, { error: "Not found" });
}

function openDb(): Database.Database {
  if (!fs.existsSync(dbPath)) {
    throw new Error("还没有 data/tweets.sqlite，请先跑一次 npm run monitor:live。");
  }

  const db = new Database(dbPath);
  ensureDashboardColumns(db);
  return db;
}

function ensureDashboardColumns(db: Database.Database): void {
  const candidates = tableColumns(db, "candidates");
  const mentions = tableColumns(db, "candidate_mentions");
  if (!candidates.includes("analysis_date")) {
    db.exec("ALTER TABLE candidates ADD COLUMN analysis_date TEXT");
  }
  if (!mentions.includes("analysis_date")) {
    db.exec("ALTER TABLE candidate_mentions ADD COLUMN analysis_date TEXT");
  }
}

function tableColumns(db: Database.Database, table: string): string[] {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((row) => row.name);
}

function getTweets(db: Database.Database, range: DateRange): unknown[] {
  const where = tweetWhere(range);
  return db
    .prepare(
      `
      SELECT tweet_id, tweet_url, author_handle, author_name, text, posted_at, likes, reposts,
             replies, quotes, views, source, source_name, scraped_at
      FROM tweets
      ${where.sql}
      ORDER BY COALESCE(posted_at, scraped_at) DESC
      LIMIT 2000
    `
    )
    .all(where.params);
}

function getTerms(db: Database.Database, range: DateRange): unknown[] {
  const where = candidateWhere(range);
  return db
    .prepare(
      `
      SELECT id, canonical_term, raw_term, category, first_seen_at, last_seen_at, mention_count,
             unique_author_count, total_likes, max_likes, search_post_count,
             search_unique_author_count, score, brand_risk, root_potential, reason,
             COALESCE(analysis_date, date(created_at)) AS analysis_date,
             (
               SELECT cm.tweet_url
               FROM candidate_mentions cm
               WHERE cm.candidate_id = candidates.id
               ORDER BY cm.likes DESC, cm.posted_at DESC
               LIMIT 1
             ) AS top_tweet_url,
             (
               SELECT cm.evidence_text
               FROM candidate_mentions cm
               WHERE cm.candidate_id = candidates.id
               ORDER BY cm.likes DESC, cm.posted_at DESC
               LIMIT 1
             ) AS top_evidence_text,
             (
               SELECT cm.likes
               FROM candidate_mentions cm
               WHERE cm.candidate_id = candidates.id
               ORDER BY cm.likes DESC, cm.posted_at DESC
               LIMIT 1
             ) AS top_evidence_likes
      FROM candidates
      ${where.sql}
      ORDER BY score DESC, unique_author_count DESC, total_likes DESC
      LIMIT 1000
    `
    )
    .all(where.params);
}

function getBackfillTerms(db: Database.Database, range: DateRange): unknown[] {
  const where = candidateWhere(range, "c");
  const terms = db
    .prepare(
      `
      SELECT c.id, c.canonical_term, c.category, c.mention_count, c.unique_author_count,
             c.search_post_count, c.search_unique_author_count, c.total_likes, c.max_likes,
             c.score, c.brand_risk, c.root_potential, c.reason,
             COALESCE(c.analysis_date, date(c.created_at)) AS analysis_date
      FROM candidates c
      ${where.sql}
        ${where.sql ? "AND" : "WHERE"} c.search_post_count > 0
      ORDER BY c.search_post_count DESC, c.score DESC
      LIMIT 300
    `
    )
    .all(where.params) as Array<Record<string, unknown> & { id: number }>;

  const mentionStmt = db.prepare(`
    SELECT tweet_url, author_handle, evidence_text, likes, posted_at, source, source_name
    FROM candidate_mentions
    WHERE candidate_id = @candidate_id
    ORDER BY likes DESC, posted_at DESC
    LIMIT 8
  `);

  return terms.map((term) => ({
    ...term,
    mentions: mentionStmt.all({ candidate_id: term.id })
  }));
}

function countTweets(db: Database.Database, range: DateRange): number {
  const where = tweetWhere(range);
  const row = db.prepare(`SELECT COUNT(*) AS count FROM tweets ${where.sql}`).get(where.params) as { count: number };
  return row.count;
}

function countTerms(db: Database.Database, range: DateRange): number {
  const where = candidateWhere(range);
  const row = db.prepare(`SELECT COUNT(*) AS count FROM candidates ${where.sql}`).get(where.params) as { count: number };
  return row.count;
}

function countBackfilledTerms(db: Database.Database, range: DateRange): number {
  const where = candidateWhere(range);
  const row = db
    .prepare(`SELECT COUNT(*) AS count FROM candidates ${where.sql} ${where.sql ? "AND" : "WHERE"} search_post_count > 0`)
    .get(where.params) as { count: number };
  return row.count;
}

function tweetWhere(range: DateRange): { sql: string; params: Record<string, unknown> } {
  if (!range.startIso) return { sql: "", params: {} };
  if (range.endIso) {
    return {
      sql: "WHERE COALESCE(posted_at, scraped_at) >= @startIso AND COALESCE(posted_at, scraped_at) < @endIso",
      params: { startIso: range.startIso, endIso: range.endIso }
    };
  }
  return {
    sql: "WHERE COALESCE(posted_at, scraped_at) >= @startIso",
    params: { startIso: range.startIso }
  };
}

function candidateWhere(range: DateRange, alias?: string): { sql: string; params: Record<string, unknown> } {
  if (!range.dates || range.dates.length === 0) return { sql: "", params: {} };
  const prefix = alias ? `${alias}.` : "";
  const placeholders = range.dates.map((_, index) => `@date${index}`).join(", ");
  return {
    sql: `WHERE COALESCE(${prefix}analysis_date, date(${prefix}created_at)) IN (${placeholders})`,
    params: Object.fromEntries(range.dates.map((date, index) => [`date${index}`, date]))
  };
}

function getRange(kind: string): DateRange {
  const today = todayInTimezone(config.timezone);
  if (kind === "all") return { label: "全部" };
  if (kind === "yesterday") {
    const date = addDays(today, -1);
    return { label: "昨天", startIso: dayStartIso(date), endIso: dayStartIso(today), dates: [date] };
  }
  if (kind === "3days") {
    const start = addDays(today, -2);
    return { label: "近三天", startIso: dayStartIso(start), dates: listDates(start, today) };
  }
  if (kind === "week") {
    const start = weekStart(today);
    return { label: "本周", startIso: dayStartIso(start), dates: listDates(start, today) };
  }
  return { label: "今天", startIso: dayStartIso(today), endIso: dayStartIso(addDays(today, 1)), dates: [today] };
}

function dayStartIso(date: string): string {
  return new Date(`${date}T00:00:00+08:00`).toISOString();
}

function addDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day + days));
  return value.toISOString().slice(0, 10);
}

function listDates(start: string, end: string): string[] {
  const dates: string[] = [];
  let cursor = start;
  while (cursor <= end) {
    dates.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return dates;
}

function weekStart(date: string): string {
  const value = new Date(`${date}T00:00:00+08:00`);
  const day = value.getUTCDay() || 7;
  return addDays(date, 1 - day);
}

function sendFile(res: http.ServerResponse, filePath: string, contentType: string): void {
  if (!fs.existsSync(filePath)) {
    sendJson(res, 404, { error: "File not found" });
    return;
  }
  res.writeHead(200, { "Content-Type": contentType });
  res.end(fs.readFileSync(filePath));
}

function sendJson(res: http.ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

function listenWithFallback(server: http.Server, startPort: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const tryPort = (port: number) => {
      const onError = (error: NodeJS.ErrnoException) => {
        server.off("listening", onListening);
        if (error.code === "EADDRINUSE" && port < startPort + 20) {
          tryPort(port + 1);
          return;
        }
        reject(error);
      };
      const onListening = () => {
        server.off("error", onError);
        resolve(port);
      };

      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(port);
    };

    tryPort(startPort);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void startDashboardServer().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
