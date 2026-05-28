import { CandidateTerm, Tweet } from "./types.js";
import { truncateText } from "./utils.js";

const brandTerms = [
  "Claude",
  "ChatGPT",
  "Gemini",
  "OpenAI",
  "Google",
  "Microsoft",
  "Anthropic",
  "Perplexity",
  "DeepSeek",
  "Meta",
  "Llama"
];

const releaseKeywords = [
  "introducing",
  "meet",
  "launched",
  "released",
  "announcing",
  "now available",
  "open-source",
  "open source",
  "new model",
  "new sdk",
  "new benchmark",
  "leaked",
  "spotted",
  "发布",
  "上线",
  "开源",
  "泄露",
  "模型",
  "新版本",
  "基准测试"
];

const promoNoise = ["discount", "coupon", "sale", "% off", "折扣", "优惠", "促销", "限时"];

const stopTerms = new Set([
  "AI",
  "API",
  "SDK",
  "LLM",
  "ML",
  "GPU",
  "New",
  "Today",
  "The",
  "This",
  "That",
  "You",
  "Post",
  "Sign",
  "Follow",
  "Subscribe"
]);

export function extractCandidates(tweets: Tweet[], maxEvidencePerTerm: number): CandidateTerm[] {
  const buckets = new Map<string, CandidateTerm>();

  for (const tweet of tweets) {
    if (isPromotionalNoise(tweet.text)) continue;

    const terms = extractTermsFromText(tweet.text);
    for (const rawTerm of terms) {
      const canonical = normalizeTerm(rawTerm);
      if (!isUsefulTerm(canonical)) continue;

      const key = canonical.toLowerCase();
      const existing = buckets.get(key);
      const mention = {
        tweet_id: tweet.tweet_id,
        tweet_url: tweet.tweet_url,
        author_handle: tweet.author_handle,
        evidence_text: truncateText(tweet.text),
        likes: tweet.likes,
        posted_at: tweet.posted_at,
        source: tweet.source,
        source_name: tweet.source_name
      };

      if (!existing) {
        buckets.set(key, {
          raw_term: rawTerm,
          canonical_term: canonical,
          category: inferCategory(canonical),
          first_seen_at: tweet.posted_at,
          last_seen_at: tweet.posted_at,
          mention_count: 1,
          unique_author_count: tweet.author_handle ? 1 : 0,
          total_likes: tweet.likes,
          max_likes: tweet.likes,
          search_post_count: tweet.source === "search" ? 1 : 0,
          search_unique_author_count: tweet.source === "search" && tweet.author_handle ? 1 : 0,
          score: 0,
          brand_risk: inferBrandRisk(canonical),
          root_potential: inferRootPotential(canonical),
          reason: "",
          mentions: [mention]
        });
      } else {
        existing.mention_count += 1;
        existing.total_likes += tweet.likes;
        existing.max_likes = Math.max(existing.max_likes, tweet.likes);
        existing.first_seen_at = earlier(existing.first_seen_at, tweet.posted_at);
        existing.last_seen_at = later(existing.last_seen_at, tweet.posted_at);

        if (!existing.mentions.some((item) => item.tweet_id === tweet.tweet_id)) {
          existing.mentions.push(mention);
        }
      }
    }
  }

  const terms = Array.from(buckets.values()).map((term) => {
    const authors = new Set(term.mentions.map((mention) => mention.author_handle).filter(Boolean));
    const searchMentions = term.mentions.filter((mention) => mention.source === "search");
    const searchAuthors = new Set(searchMentions.map((mention) => mention.author_handle).filter(Boolean));
    term.unique_author_count = authors.size;
    term.search_post_count = searchMentions.length;
    term.search_unique_author_count = searchAuthors.size;
    term.score = scoreTerm(term);
    term.reason = buildReason(term);
    term.mentions = term.mentions
      .sort((a, b) => b.likes - a.likes)
      .slice(0, maxEvidencePerTerm);
    return term;
  });

  return terms.sort((a, b) => b.score - a.score);
}

function extractTermsFromText(text: string): string[] {
  const found = new Set<string>();
  const normalizedText = text.replace(/[“”]/g, '"');

  const patterns = [
    /\b[A-Z][A-Za-z0-9.+-]+\s+\d+(?:\.\d+)?(?:\s+[A-Za-z0-9.+-]+)?\b/g,
    /\b[A-Z][A-Za-z0-9.+-]+-[A-Za-z0-9.+-]+\b/g,
    /\b(?:[A-Z][A-Za-z0-9.+-]*\s+){1,4}(?:SDK|API|Agent|Agents|Bench|Benchmark|Eval|TTS|VLM|Code|Studio|Cloud|Preview)\b/g,
    /\b(?:browser|voice|sandbox|coding|agent|agents|ai|llm|mcp|workflow|workflows|long-running)[ -](?:agents?|workflow|workflows|tools?|sdk|server|servers|browser|sandbox|automation|environments?)\b/gi,
    /\b[A-Za-z0-9.+-]+(?:AI|GPT|LLM|VLM|Bench|Eval|Agent|Agents|SDK|TTS)\b/g
  ];

  for (const pattern of patterns) {
    for (const match of normalizedText.matchAll(pattern)) {
      found.add(match[0]);
    }
  }

  for (const quoted of normalizedText.matchAll(/"([^"\n]{3,60})"/g)) {
    const value = quoted[1]?.trim();
    if (value && /[A-Za-z]/.test(value) && hasLaunchContext(normalizedText)) found.add(value);
  }

  return Array.from(found);
}

function normalizeTerm(term: string): string {
  return term
    .replace(/^(Introducing|Meet|Announcing)\s+/i, "")
    .replace(/[：:，,。.!！?？;；]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function isUsefulTerm(term: string): boolean {
  if (term.length < 4 || term.length > 80) return false;
  if (stopTerms.has(term)) return false;
  if (/^https?:\/\//i.test(term)) return false;
  if (/^@\w+/.test(term)) return false;
  if (/^\d+(?:\.\d+)?$/.test(term)) return false;
  if (brandTerms.some((brand) => term.toLowerCase() === brand.toLowerCase())) return false;
  return true;
}

function hasLaunchContext(text: string): boolean {
  const lower = text.toLowerCase();
  return releaseKeywords.some((keyword) => lower.includes(keyword.toLowerCase()));
}

function isPromotionalNoise(text: string): boolean {
  const lower = text.toLowerCase();
  return promoNoise.some((word) => lower.includes(word.toLowerCase()));
}

function inferCategory(term: string): string {
  if (/\b(SDK|API)\b/i.test(term)) return "sdk";
  if (/\b(Bench|Benchmark|Eval)\b/i.test(term)) return "benchmark";
  if (/\b(Agent|Agents|workflow|workflows)\b/i.test(term)) return "workflow";
  if (/\b(TTS|VLM|Code|Studio|Cloud)\b/i.test(term)) return "tool";
  if (/\d+(?:\.\d+)?/.test(term)) return "model";
  return "unknown";
}

function inferBrandRisk(term: string): "low" | "medium" | "high" {
  const matched = brandTerms.some((brand) => new RegExp(`\\b${escapeRegex(brand)}\\b`, "i").test(term));
  if (!matched) return "low";
  if (/\b(SDK|API|workflow|workflows|agents?|tools?|guide|benchmark)\b/i.test(term)) return "medium";
  return "high";
}

function inferRootPotential(term: string): "low" | "medium" | "high" {
  const brandRisk = inferBrandRisk(term);
  if (brandRisk === "high") return "low";
  if (/\b(workflow|workflows|agents?|tools?|sdk|server|servers|benchmark|automation)\b/i.test(term)) {
    return brandRisk === "medium" ? "medium" : "high";
  }
  return "medium";
}

function scoreTerm(term: CandidateTerm): number {
  const brandPenalty = term.brand_risk === "high" ? 8 : term.brand_risk === "medium" ? 3 : 0;
  const rootBoost = term.root_potential === "high" ? 4 : term.root_potential === "medium" ? 2 : 0;
  const categoryBoost = term.category === "unknown" ? 0 : 2;
  return (
    term.unique_author_count * 3 +
    Math.log10(term.total_likes + 1) * 5 +
    Math.min(term.mention_count, 10) +
    Math.min(term.search_unique_author_count, 20) * 1.5 +
    rootBoost +
    categoryBoost -
    brandPenalty
  );
}

function buildReason(term: CandidateTerm): string {
  const parts = [
    `${term.unique_author_count} 个监控池账号提及`,
    `总点赞 ${term.total_likes}`,
    `分类 ${term.category}`,
    `品牌风险 ${term.brand_risk}`,
    `关键词 root 潜力 ${term.root_potential}`
  ];
  return parts.join("；");
}

function earlier(a: string, b: string): string {
  if (!a) return b;
  if (!b) return a;
  return a <= b ? a : b;
}

function later(a: string, b: string): string {
  if (!a) return b;
  if (!b) return a;
  return a >= b ? a : b;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
