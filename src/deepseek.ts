import { loadEnv } from "./env.js";

type DeepSeekMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export async function callDeepSeekJson<T>(messages: DeepSeekMessage[], options?: { temperature?: number }): Promise<T> {
  loadEnv();

  const apiKey = process.env.DEEPSEEK_API_KEY;
  const model = process.env.DEEPSEEK_MODEL || "deepseek-v4-flash";
  if (!apiKey || apiKey.includes("填") || apiKey.includes("your_")) {
    throw new Error("请先在 .env 里填写 DEEPSEEK_API_KEY。");
  }

  const response = await fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      messages,
      response_format: { type: "json_object" },
      temperature: options?.temperature ?? 0.1,
      stream: false
    })
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`DeepSeek API 请求失败：${response.status} ${body}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error("DeepSeek API 没有返回 message.content。");

  return parseJsonContent<T>(content);
}

function parseJsonContent<T>(content: string): T {
  const trimmed = content.trim();
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    const match = trimmed.match(/\{[\s\S]*\}/);
    if (!match) throw new Error(`无法解析 DeepSeek JSON 输出：${trimmed.slice(0, 500)}`);
    return JSON.parse(match[0]) as T;
  }
}
