import { json, readBody, visitorId, type Ctx } from "./_shared";

/**
 * POST /api/ask { question } -> { answer, links }
 *
 * Answers questions about this site with Workers AI, grounded only in
 * /ask-corpus.json (built from the posts, pages and playground works).
 * Each visitor gets PER_VISITOR questions a day and the whole site
 * PER_DAY, so the free Workers AI allowance cannot be drained.
 */
const MODEL = "@cf/zai-org/glm-4.7-flash";
const PER_VISITOR = 20;
const PER_DAY = 300;
const MAX_QUESTION = 300;

type Corpus = {
  site: { title: string; url: string; description: string };
  pages: { title: string; url: string; text: string }[];
  posts: { title: string; url: string; date: string; tags: string[]; description: string; text: string }[];
  works: { no: number; slug: string; title: string; titleEn: string; url: string; summary: string; tags: string[] }[];
};

let corpusText: { origin: string; text: string } | null = null;

async function loadCorpus(env: Ctx["env"], origin: string) {
  if (corpusText?.origin === origin) return corpusText.text;
  const res = await env.ASSETS.fetch(new URL("/ask-corpus.json", origin).toString());
  if (!res.ok) throw new Error(`ask-corpus.json ${res.status}`);
  const c = (await res.json()) as Corpus;
  const abs = (u: string) => new URL(u, origin).toString();
  const lines = [
    `# 网站：${c.site.title}（${abs("/")}）`,
    c.site.description,
    "",
    "## 页面",
    ...c.pages.map(p => `### ${p.title}（${abs(p.url)}）\n${p.text}`),
    "",
    "## 文章",
    ...c.posts.map(
      p => `### ${p.title}（${abs(p.url)}，${p.date}，标签：${p.tags.join("、")}）\n${p.description}\n${p.text}`
    ),
    "",
    "## Playground 作品（好玩代码铺，可在线试玩、下载源码）",
    ...c.works.map(
      w => `- ${String(w.no).padStart(3, "0")} ${w.title}（${w.titleEn}，${abs(w.url)}）标签：${w.tags.join("、")}。${w.summary}`
    ),
  ];
  corpusText = { origin, text: lines.join("\n") };
  return corpusText.text;
}

async function takeQuota(env: Ctx["env"], visitor: string) {
  const day = new Date().toISOString().slice(0, 10);
  const bump = (who: string) =>
    env.DB.prepare(
      `INSERT INTO ask_quota (day, visitor, n) VALUES (?, ?, 1)
       ON CONFLICT(day, visitor) DO UPDATE SET n = n + 1
       RETURNING n`
    )
      .bind(day, who)
      .first<{ n: number }>();
  const mine = await bump(visitor);
  if ((mine?.n ?? 0) > PER_VISITOR) return "今天你已经问了很多啦，明天再来吧。";
  const all = await bump("*");
  if ((all?.n ?? 0) > PER_DAY) return "今天的提问额度用完了，明天再来吧。";
  return null;
}

export async function onRequestPost({ request, env }: Ctx) {
  const { question } = await readBody(request);
  const q = typeof question === "string" ? question.trim() : "";
  if (!q) return json({ error: "请输入问题。" }, 400);
  if (q.length > MAX_QUESTION) return json({ error: `问题请控制在 ${MAX_QUESTION} 字以内。` }, 400);

  const limited = await takeQuota(env, await visitorId(request));
  if (limited) return json({ error: limited }, 429);

  const origin = new URL(request.url).origin;
  const corpus = await loadCorpus(env, origin);

  const system = [
    "你是个人网站 acqz 的导览助手，帮访客了解这个网站里有什么。",
    "只根据下面「网站资料」回答；资料里没有的内容，直说这个网站里没有提到，不要编造作品、文章或经历。",
    "提到某件作品或某篇文章时，用 Markdown 链接写出它的完整网址，比如 [全球订单大屏](https://...)。",
    "用访客提问的语言回答，简洁友好，一般不超过 150 字。",
    "",
    "<网站资料>",
    corpus,
    "</网站资料>",
  ].join("\n");

  let answer = "";
  try {
    const r = await env.AI.run(MODEL, {
      messages: [
        { role: "system", content: system },
        { role: "user", content: q },
      ],
      max_tokens: 600,
      temperature: 0.3,
      chat_template_kwargs: { enable_thinking: false },
    });
    answer = (r?.choices?.[0]?.message?.content ?? r?.response ?? "").trim();
  } catch (e) {
    console.error("ask: AI.run failed", e);
    return json({ error: "AI 暂时没反应，过一会儿再试试。" }, 502);
  }
  if (!answer) return json({ error: "AI 没给出回答，换个问法试试。" }, 502);
  return json({ answer });
}
