import { initDb } from "./db.js";
import { cleanTweetText } from "./textClean.js";

const db = initDb();

try {
  const rows = db.db
    .prepare("SELECT tweet_id, raw_text FROM tweets WHERE raw_text IS NOT NULL AND raw_text != ''")
    .all() as Array<{ tweet_id: string; raw_text: string }>;
  const update = db.db.prepare("UPDATE tweets SET text = @text WHERE tweet_id = @tweet_id");
  const tx = db.db.transaction(() => {
    for (const row of rows) {
      update.run({ tweet_id: row.tweet_id, text: cleanTweetText(row.raw_text) });
    }
  });

  tx();
  console.log(`已重清洗 ${rows.length} 条推文正文。`);
} finally {
  db.close();
}
