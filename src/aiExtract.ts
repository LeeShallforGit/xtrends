import { AppConfig, AiCanonicalTerm, AiExtractedTerm, CandidateTerm, Tweet } from "./types.js";
import { callDeepSeekJson } from "./deepseek.js";
import { truncateText } from "./utils.js";

type ExtractResponse = {
  terms: AiExtractedTerm[];
};

type MergeResponse = {
  terms: AiCanonicalTerm[];
};

const allowedCategories = new Set(["model", "sdk", "tool", "benchmark", "paper", "dataset", "workflow", "company", "unknown"]);

export async function extractCandidatesWithAi(tweets: Tweet[], config: AppConfig): Promise<CandidateTerm[]> {
  const usableTweets = tweets
    .filter((tweet) => tweet.text.trim() && tweet.tweet_id)
    .slice(0, config.aiMaxTweets);

  const batches = chunk(usableTweets, config.aiBatchSize);
  const extracted: AiExtractedTerm[] = [];

  for (const [index, batch] of batches.entries()) {
    console.log(`DeepSeek 提词 batch ${index + 1}/${batches.length}，推文 ${batch.length} 条`);
    const response = await extractBatch(batch);
    extracted.push(...sanitizeExtractedTerms(response.terms ?? []));
  }

  const highConfidence = extracted.filter(
    (term) => term.is_ai_relevant && term.is_new_or_hot && term.confidence >= config.aiMinConfidence
  );
  if (highConfidence.length === 0) return [];

  const canonicalTerms = await mergeTerms(highConfidence);
  return buildCandidateTermsFromAi(canonicalTerms, tweets, config);
}

async function extractBatch(tweets: Tweet[]): Promise<ExtractResponse> {
  return callDeepSeekJson<ExtractResponse>(
    [
      {
        role: "system",
        content:
          "你是 AI/Twitter 新词监控分析员。只做结构化实体提取，不写报告。必须输出 JSON object，格式为 {\"terms\": [...]}。不要把作者昵称、用户名、handle、媒体账号名当作新词。"
      },
      {
        role: "user",
        content: buildExtractPrompt(tweets)
      }
    ],
    { temperature: 0 }
  );
}

async function mergeTerms(terms: AiExtractedTerm[]): Promise<AiCanonicalTerm[]> {
  const compactTerms = terms.map((term) => ({
    term: term.term,
    aliases: term.aliases,
    category: term.category,
    confidence: term.confidence,
    reason: term.reason
  }));

  const response = await callDeepSeekJson<MergeResponse>(
    [
      {
        role: "system",
        content:
          "你是 AI 新词 canonicalization 工具。合并同一概念的不同写法，过滤噪音。必须输出 JSON object，格式为 {\"terms\": [...]}。"
      },
      {
        role: "user",
        content: buildMergePrompt(compactTerms)
      }
    ],
    { temperature: 0 }
  );

  return sanitizeCanonicalTerms(response.terms ?? []);
}

function buildExtractPrompt(tweets: Tweet[]): string {
  const payload = tweets.map((tweet) => ({
    tweet_id: tweet.tweet_id,
    likes: tweet.likes,
    text: truncateText(tweet.text, 1000),
    hints: extractHintTerms(tweet.text)
  }));

  return [
    "从下面推文中提取值得监控的 AI 新词/项目/模型/产品/SDK/API/benchmark/论文/数据集/workflow 词。",
    "",
    "非常重要：一条推文可以、也经常应该提取多个 term。不要只选择最重要的一个；同一条推文里出现的多个模型、代号、产品、SDK 都要分别输出。",
    "如果推文是 roundup/list/leak thread，例如同时出现 GPT-5.6、Sonnet 4.8、Gemini 3.5 Pro、iris-alpha、ember-alpha、beacon-alpha，必须分别输出这些 term。",
    "输入里的 hints 是本地规则发现的疑似词，只作为召回提示；你需要验证、补充、去噪，但不要漏掉 hints 里明显有效的模型/代号/产品词。",
    "",
    "只输出真正的实体词或概念词。不要输出句子碎片、日期、数字、国家政治新闻、普通形容词、折扣促销、UI 文字、作者昵称、用户名、handle、媒体账号名。",
    "错误示例：Mythos 1 is、Mythos 1 for、GPT 5.6 and、February 3、U.S.-Iran、WITH 95、Room 273 699、Vismay Shrouty、AlLeakWire、BuildZaFuture。",
    "正确示例：Mythos 1、claude-mythos-1-preview、GPT-5.6、GPT-5.6 Pro、Sonnet 4.8、Gemini 3.5 Pro、iris-alpha、ember-alpha、beacon-alpha、OpenAI Agents SDK、browser agents、Terminal-Bench。",
    "",
    "每个 term 字段要求：",
    "- term: 最好的词面，短而准",
    "- aliases: 同批推文中出现的别名",
    "- category: model/sdk/tool/benchmark/paper/dataset/workflow/company/unknown",
    "- is_ai_relevant: 是否与 AI/开发者工具/技术产品相关",
    "- is_new_or_hot: 是否像新发布、泄露、热点、快速传播或值得观察",
    "- confidence: 0-1",
    "- reason: 简短理由",
    "- tweet_ids: 支撑该词的 tweet_id 数组",
    "",
    "返回 JSON：{\"terms\":[...]}",
    "",
    JSON.stringify({ tweets: payload })
  ].join("\n");
}

function buildMergePrompt(terms: Array<Record<string, unknown>>): string {
  return [
    "把下面候选词归并成 canonical terms。",
    "",
    "要求：",
    "1. 合并同一概念的碎片和别名，例如 Mythos 1 is / Mythos 1 for -> Mythos 1。",
    "2. GPT-5.6 / GPT 5.6 / GPT 5.6 is -> GPT-5.6。",
    "3. 不要错误合并同一推文里并列出现的不同模型/代号，例如 GPT-5.6、Sonnet 4.8、Gemini 3.5 Pro、iris-alpha、ember-alpha、beacon-alpha 应该保留为不同 canonical terms。",
    "4. 不要错误合并不同产品，例如 Claude Code 和 Claude Opus 不是同一个。",
    "5. 过滤非 AI 技术词、日期、纯政治新闻、纯数字噪音、促销折扣。",
    "6. canonical_term 必须短、自然、能作为关键词。",
    "",
    "每个输出项字段：canonical_term, aliases, category, is_ai_relevant, is_new_or_hot, confidence, reason。",
    "返回 JSON：{\"terms\":[...]}",
    "",
    JSON.stringify({ terms })
  ].join("\n");
}

function buildCandidateTermsFromAi(terms: AiCanonicalTerm[], tweets: Tweet[], config: AppConfig): CandidateTerm[] {
  const candidates: CandidateTerm[] = [];

  for (const term of terms) {
    if (!term.is_ai_relevant || !term.is_new_or_hot || term.confidence < config.aiMinConfidence) continue;

    const aliases = unique([term.canonical_term, ...term.aliases].map(normalizeAlias).filter(Boolean));
    const matches = tweets.filter((tweet) => aliases.some((alias) => includesTerm(tweet.text, alias)));
    if (matches.length === 0) continue;

    const mentions = matches.map((tweet) => ({
      tweet_id: tweet.tweet_id,
      tweet_url: tweet.tweet_url,
      author_handle: tweet.author_handle,
      evidence_text: truncateText(tweet.text),
      likes: tweet.likes,
      posted_at: tweet.posted_at,
      source: tweet.source,
      source_name: tweet.source_name
    }));
    const authors = new Set(mentions.map((mention) => mention.author_handle).filter(Boolean));
    const searchMentions = mentions.filter((mention) => mention.source === "search");
    const searchAuthors = new Set(searchMentions.map((mention) => mention.author_handle).filter(Boolean));
    const totalLikes = matches.reduce((sum, tweet) => sum + tweet.likes, 0);
    const maxLikes = Math.max(...matches.map((tweet) => tweet.likes), 0);
    const brandRisk = inferBrandRisk(term.canonical_term);
    const rootPotential = inferRootPotential(term.canonical_term, brandRisk, term.category);

    candidates.push({
      raw_term: aliases[0],
      canonical_term: term.canonical_term,
      category: normalizeCategory(term.category),
      first_seen_at: minIso(matches.map((tweet) => tweet.posted_at)),
      last_seen_at: maxIso(matches.map((tweet) => tweet.posted_at)),
      mention_count: matches.length,
      unique_author_count: authors.size,
      total_likes: totalLikes,
      max_likes: maxLikes,
      search_post_count: searchMentions.length,
      search_unique_author_count: searchAuthors.size,
      score: scoreAiTerm({
        uniqueAuthors: authors.size,
        totalLikes,
        mentions: matches.length,
        searchAuthors: searchAuthors.size,
        confidence: term.confidence,
        brandRisk,
        rootPotential
      }),
      brand_risk: brandRisk,
      root_potential: rootPotential,
      reason: `AI 提取：${term.reason}；置信度 ${term.confidence}`,
      mentions: mentions.sort((a, b) => b.likes - a.likes).slice(0, config.maxEvidencePerTerm)
    });
  }

  return candidates.sort((a, b) => b.score - a.score);
}

function sanitizeExtractedTerms(terms: AiExtractedTerm[]): AiExtractedTerm[] {
  return terms
    .map((term) => ({
      term: normalizeCanonical(term.term),
      aliases: unique((term.aliases ?? []).map(normalizeAlias).filter(Boolean)),
      category: normalizeCategory(term.category),
      is_ai_relevant: Boolean(term.is_ai_relevant),
      is_new_or_hot: Boolean(term.is_new_or_hot),
      confidence: clamp(Number(term.confidence) || 0, 0, 1),
      reason: String(term.reason ?? "").slice(0, 300),
      tweet_ids: Array.isArray(term.tweet_ids) ? term.tweet_ids.map(String) : []
    }))
    .filter((term) => term.term.length >= 2 && term.term.length <= 80);
}

function sanitizeCanonicalTerms(terms: AiCanonicalTerm[]): AiCanonicalTerm[] {
  return terms
    .map((term) => ({
      canonical_term: normalizeCanonical(term.canonical_term),
      aliases: unique((term.aliases ?? []).map(normalizeAlias).filter(Boolean)),
      category: normalizeCategory(term.category),
      is_ai_relevant: Boolean(term.is_ai_relevant),
      is_new_or_hot: Boolean(term.is_new_or_hot),
      confidence: clamp(Number(term.confidence) || 0, 0, 1),
      reason: String(term.reason ?? "").slice(0, 300)
    }))
    .filter((term) => term.canonical_term.length >= 2 && term.canonical_term.length <= 80);
}

function normalizeCanonical(value: string): string {
  return normalizeAlias(value)
    .replace(/\b(is|are|for|and|in|with|by|from|to|of|on)$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeAlias(value: string): string {
  return String(value ?? "")
    .replace(/[\r\n]+/g, " ")
    .replace(/[：:，,。.!！?？;；]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeCategory(value: string): string {
  const category = String(value ?? "unknown").toLowerCase();
  return allowedCategories.has(category) ? category : "unknown";
}

function includesTerm(text: string, term: string): boolean {
  const lowerText = text.toLowerCase();
  const lowerTerm = term.toLowerCase();
  if (/^[a-z0-9 .+-]+$/i.test(term)) {
    const escaped = lowerTerm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
    return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i").test(text);
  }
  return lowerText.includes(lowerTerm);
}

function extractHintTerms(text: string): string[] {
  const hints = new Set<string>();
  const patterns = [
    /\b[A-Z][A-Za-z0-9.+-]+\s+\d+(?:\.\d+)?(?:\s+(?:Pro|Flash|Mini|Max|Preview|Extended|Code|Reasoning))?\b/g,
    /\b[A-Z]{2,}[A-Za-z0-9.+-]*-\d+(?:\.\d+)?\b/g,
    /\b[A-Za-z0-9]+-[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*\b/g,
    /\b(?:iris|ember|beacon|alpha|beta|canary|sonnet|opus|gemini|gpt|claude|grok|qwen|llama|deepseek)[A-Za-z0-9 .+-]*\d+(?:\.\d+)?(?:\s+Pro)?\b/gi,
    /\b(?:[A-Z][A-Za-z0-9.+-]*\s+){1,4}(?:SDK|API|Agent|Agents|Bench|Benchmark|Eval|TTS|VLM|Code|Studio|Cloud|Preview)\b/g,
    /\b(?:browser|voice|sandbox|coding|agent|agents|ai|llm|mcp|workflow|workflows|long-running)[ -](?:agents?|workflow|workflows|tools?|sdk|server|servers|browser|sandbox|automation|environments?)\b/gi
  ];

  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const value = normalizeCanonical(match[0]);
      if (isGoodHint(value)) hints.add(value);
    }
  }

  return Array.from(hints).slice(0, 20);
}

function isGoodHint(value: string): boolean {
  if (value.length < 3 || value.length > 80) return false;
  if (/^\d+(?:\.\d+)?$/.test(value)) return false;
  if (/^(May|June|July|February|Current|Internal|Coming|OpenAI researchers)$/i.test(value)) return false;
  if (/\b(is|are|for|and|in|with|by|from|to|of|on)$/i.test(value)) return false;
  return true;
}

function scoreAiTerm(input: {
  uniqueAuthors: number;
  totalLikes: number;
  mentions: number;
  searchAuthors: number;
  confidence: number;
  brandRisk: "low" | "medium" | "high";
  rootPotential: "low" | "medium" | "high";
}): number {
  const brandPenalty = input.brandRisk === "high" ? 8 : input.brandRisk === "medium" ? 3 : 0;
  const rootBoost = input.rootPotential === "high" ? 5 : input.rootPotential === "medium" ? 2 : 0;
  return (
    input.uniqueAuthors * 3 +
    Math.log10(input.totalLikes + 1) * 5 +
    Math.min(input.mentions, 10) +
    Math.min(input.searchAuthors, 20) * 1.5 +
    input.confidence * 10 +
    rootBoost -
    brandPenalty
  );
}

function inferBrandRisk(term: string): "low" | "medium" | "high" {
  const brands = ["Claude", "ChatGPT", "Gemini", "OpenAI", "Google", "Microsoft", "Anthropic", "Perplexity", "DeepSeek"];
  const matched = brands.some((brand) => new RegExp(`\\b${brand}\\b`, "i").test(term));
  if (!matched) return "low";
  if (/\b(SDK|API|workflow|agents?|tools?|benchmark|plugin|extension)\b/i.test(term)) return "medium";
  return "high";
}

function inferRootPotential(term: string, brandRisk: "low" | "medium" | "high", category: string): "low" | "medium" | "high" {
  if (brandRisk === "high") return "low";
  if (["workflow", "sdk", "tool", "benchmark", "dataset"].includes(category)) return brandRisk === "medium" ? "medium" : "high";
  if (/\b(agents?|workflow|tools?|sdk|api|server|benchmark|template|automation)\b/i.test(term)) return "high";
  return "medium";
}

function minIso(values: string[]): string {
  return values.filter(Boolean).sort()[0] ?? "";
}

function maxIso(values: string[]): string {
  return values.filter(Boolean).sort().at(-1) ?? "";
}

function unique(values: string[]): string[] {
  return Array.from(new Set(values));
}

function chunk<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
