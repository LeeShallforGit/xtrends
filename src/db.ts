import path from "node:path";
import Database from "better-sqlite3";
import { CandidateTerm, Tweet } from "./types.js";
import { todayInTimezone } from "./utils.js";

export type AppDb = {
  db: Database.Database;
  upsertTweets: (tweets: Tweet[]) => number;
  getRecentTweets: (hoursBack: number) => Tweet[];
  replaceCandidates: (terms: CandidateTerm[], analysisDate?: string) => void;
  close: () => void;
};

export function initDb(cwd = process.cwd()): AppDb {
  const dbPath = path.join(cwd, "data", "tweets.sqlite");
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");

  db.exec(`
    CREATE TABLE IF NOT EXISTS tweets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tweet_id TEXT UNIQUE,
      tweet_url TEXT,
      author_handle TEXT,
      author_name TEXT,
      text TEXT,
      raw_text TEXT,
      posted_at TEXT,
      likes INTEGER DEFAULT 0,
      reposts INTEGER DEFAULT 0,
      replies INTEGER DEFAULT 0,
      quotes INTEGER DEFAULT 0,
      views INTEGER DEFAULT 0,
      is_repost INTEGER DEFAULT 0,
      is_quote INTEGER DEFAULT 0,
      original_author_handle TEXT,
      original_tweet_url TEXT,
      source TEXT,
      source_name TEXT,
      scraped_at TEXT
    );

    CREATE TABLE IF NOT EXISTS candidates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      raw_term TEXT,
      canonical_term TEXT,
      category TEXT,
      first_seen_at TEXT,
      last_seen_at TEXT,
      mention_count INTEGER DEFAULT 0,
      unique_author_count INTEGER DEFAULT 0,
      total_likes INTEGER DEFAULT 0,
      max_likes INTEGER DEFAULT 0,
      search_post_count INTEGER DEFAULT 0,
      search_unique_author_count INTEGER DEFAULT 0,
      score REAL DEFAULT 0,
      brand_risk TEXT,
      root_potential TEXT,
      reason TEXT,
      analysis_date TEXT,
      created_at TEXT
    );

    CREATE TABLE IF NOT EXISTS candidate_mentions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      candidate_id INTEGER,
      tweet_id TEXT,
      tweet_url TEXT,
      author_handle TEXT,
      evidence_text TEXT,
      likes INTEGER DEFAULT 0,
      posted_at TEXT,
      source TEXT,
      source_name TEXT,
      analysis_date TEXT
    );
  `);
  ensureColumn(db, "candidates", "search_post_count", "INTEGER DEFAULT 0");
  ensureColumn(db, "candidates", "search_unique_author_count", "INTEGER DEFAULT 0");
  ensureColumn(db, "candidates", "analysis_date", "TEXT");
  ensureColumn(db, "candidate_mentions", "source", "TEXT");
  ensureColumn(db, "candidate_mentions", "source_name", "TEXT");
  ensureColumn(db, "candidate_mentions", "analysis_date", "TEXT");

  const upsert = db.prepare(`
    INSERT INTO tweets (
      tweet_id, tweet_url, author_handle, author_name, text, raw_text, posted_at,
      likes, reposts, replies, quotes, views, is_repost, is_quote,
      original_author_handle, original_tweet_url, source, source_name, scraped_at
    ) VALUES (
      @tweet_id, @tweet_url, @author_handle, @author_name, @text, @raw_text, @posted_at,
      @likes, @reposts, @replies, @quotes, @views, @is_repost, @is_quote,
      @original_author_handle, @original_tweet_url, @source, @source_name, @scraped_at
    )
    ON CONFLICT(tweet_id) DO UPDATE SET
      tweet_url = excluded.tweet_url,
      author_handle = excluded.author_handle,
      author_name = excluded.author_name,
      text = excluded.text,
      raw_text = excluded.raw_text,
      posted_at = excluded.posted_at,
      likes = MAX(tweets.likes, excluded.likes),
      reposts = MAX(tweets.reposts, excluded.reposts),
      replies = MAX(tweets.replies, excluded.replies),
      quotes = MAX(tweets.quotes, excluded.quotes),
      views = MAX(tweets.views, excluded.views),
      is_repost = excluded.is_repost,
      is_quote = excluded.is_quote,
      original_author_handle = excluded.original_author_handle,
      original_tweet_url = excluded.original_tweet_url,
      source = excluded.source,
      source_name = excluded.source_name,
      scraped_at = excluded.scraped_at
  `);

  const upsertMany = db.transaction((tweets: Tweet[]) => {
    let changed = 0;
    for (const tweet of tweets) {
      const result = upsert.run(tweet);
      changed += result.changes;
    }
    return changed;
  });

  const getRecent = db.prepare(`
    SELECT
      tweet_id, tweet_url, author_handle, author_name, text, raw_text, posted_at,
      likes, reposts, replies, quotes, views, is_repost, is_quote,
      original_author_handle, original_tweet_url, source, source_name, scraped_at
    FROM tweets
    WHERE posted_at = '' OR posted_at >= @cutoff
    ORDER BY posted_at DESC
  `);

  const candidateIdsForDate = db.prepare("SELECT id FROM candidates WHERE COALESCE(analysis_date, date(created_at)) = @analysis_date");
  const clearCandidatesForDate = db.prepare("DELETE FROM candidates WHERE COALESCE(analysis_date, date(created_at)) = @analysis_date");
  const clearMentionsForCandidate = db.prepare("DELETE FROM candidate_mentions WHERE candidate_id = @candidate_id");
  const insertCandidate = db.prepare(`
    INSERT INTO candidates (
      raw_term, canonical_term, category, first_seen_at, last_seen_at, mention_count,
      unique_author_count, total_likes, max_likes, search_post_count, search_unique_author_count,
      score, brand_risk, root_potential,
      reason, analysis_date, created_at
    ) VALUES (
      @raw_term, @canonical_term, @category, @first_seen_at, @last_seen_at, @mention_count,
      @unique_author_count, @total_likes, @max_likes, @search_post_count, @search_unique_author_count,
      @score, @brand_risk, @root_potential,
      @reason, @analysis_date, datetime('now')
    )
  `);
  const insertMention = db.prepare(`
    INSERT INTO candidate_mentions (
      candidate_id, tweet_id, tweet_url, author_handle, evidence_text, likes, posted_at, source, source_name, analysis_date
    ) VALUES (
      @candidate_id, @tweet_id, @tweet_url, @author_handle, @evidence_text, @likes, @posted_at, @source, @source_name, @analysis_date
    )
  `);

  const replaceCandidates = db.transaction((terms: CandidateTerm[], analysisDate?: string) => {
    const analysis_date = analysisDate ?? todayInTimezone("Asia/Shanghai");
    const oldIds = candidateIdsForDate.all({ analysis_date }) as Array<{ id: number }>;
    for (const item of oldIds) {
      clearMentionsForCandidate.run({ candidate_id: item.id });
    }
    clearCandidatesForDate.run({ analysis_date });

    for (const term of terms) {
      const result = insertCandidate.run({ ...term, analysis_date });
      const candidateId = Number(result.lastInsertRowid);
      for (const mention of term.mentions) {
        insertMention.run({ candidate_id: candidateId, analysis_date, ...mention });
      }
    }
  });

  return {
    db,
    upsertTweets: upsertMany,
    getRecentTweets(hoursBack: number): Tweet[] {
      const cutoff = new Date(Date.now() - hoursBack * 60 * 60 * 1000).toISOString();
      return getRecent.all({ cutoff }) as Tweet[];
    },
    replaceCandidates,
    close: () => db.close()
  };
}

function ensureColumn(db: Database.Database, table: string, column: string, definition: string): void {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!columns.some((item) => item.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}
