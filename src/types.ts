export type AppConfig = {
  hoursBack: number;
  targetTweetCount: number;
  targetTweetCountPerList: number;
  maxScrollsPerList: number;
  maxScrollsPerSearch: number;
  maxSearchCandidates: number;
  scrollDelayMs: number;
  browserProfilePath: string;
  headless: boolean;
  timezone: string;
  enableSearchBackfill: boolean;
  maxEvidencePerTerm: number;
  minCandidateMentions: number;
  aiBatchSize: number;
  aiMaxTweets: number;
  aiMinConfidence: number;
  reportLanguage: "zh" | "en";
  browserExecutablePath?: string;
};

export type XListConfig = {
  name: string;
  url: string;
};

export type Tweet = {
  tweet_id: string;
  tweet_url: string;
  author_handle: string;
  author_name: string;
  text: string;
  raw_text: string;
  posted_at: string;
  likes: number;
  reposts: number;
  replies: number;
  quotes: number;
  views: number;
  is_repost: number;
  is_quote: number;
  original_author_handle: string;
  original_tweet_url: string;
  source: "list" | "search";
  source_name: string;
  scraped_at: string;
};

export type CandidateMention = {
  tweet_id: string;
  tweet_url: string;
  author_handle: string;
  evidence_text: string;
  likes: number;
  posted_at: string;
  source: "list" | "search";
  source_name: string;
};

export type CandidateTerm = {
  raw_term: string;
  canonical_term: string;
  category: string;
  first_seen_at: string;
  last_seen_at: string;
  mention_count: number;
  unique_author_count: number;
  total_likes: number;
  max_likes: number;
  search_post_count: number;
  search_unique_author_count: number;
  score: number;
  brand_risk: "low" | "medium" | "high";
  root_potential: "low" | "medium" | "high";
  reason: string;
  mentions: CandidateMention[];
};

export type AiExtractedTerm = {
  term: string;
  aliases: string[];
  category: string;
  is_ai_relevant: boolean;
  is_new_or_hot: boolean;
  confidence: number;
  reason: string;
  tweet_ids: string[];
};

export type AiCanonicalTerm = {
  canonical_term: string;
  aliases: string[];
  category: string;
  is_ai_relevant: boolean;
  is_new_or_hot: boolean;
  confidence: number;
  reason: string;
};
