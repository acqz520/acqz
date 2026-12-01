import fs from "node:fs";
import path from "node:path";
import { getCollection } from "astro:content";
import { getSortedPosts } from "@/utils/getSortedPosts";
import { getPostUrl } from "@/utils/getPostPaths";
import config from "@/config";

/**
 * Built at deploy time: everything /api/ask may use to answer questions
 * about the site. Posts and pages come from the content collections; the
 * playground works come from public/playground (order.txt + work.json).
 */

const PLAYGROUND = path.resolve("public/playground");
const MAX_TEXT = 4000;

/** Markdown -> plain-ish text, short enough to fit in the model prompt. */
function plain(md: string | undefined) {
  return (md ?? "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/^#+\s*/gm, "")
    .replace(/[*_`>]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_TEXT);
}

function readWorks() {
  const order = fs
    .readFileSync(path.join(PLAYGROUND, "order.txt"), "utf8")
    .split("\n")
    .map(l => l.trim())
    .filter(l => l && !l.startsWith("#"));
  const seen = new Set<string>();
  const works = [];
  for (const slug of order) {
    if (seen.has(slug)) continue;
    seen.add(slug);
    const file = path.join(PLAYGROUND, "works", slug, "work.json");
    if (!fs.existsSync(file)) continue;
    const w = JSON.parse(fs.readFileSync(file, "utf8"));
    works.push({
      no: works.length + 1,
      slug,
      title: w.title,
      titleEn: w.titleEn,
      url: `/playground/works/${slug}/`,
      summary: w.summary,
      tags: w.tags ?? [],
    });
  }
  return works;
}

export async function GET() {
  const posts = getSortedPosts(await getCollection("posts"));
  const pages = await getCollection("pages");

  const body = {
    site: {
      title: config.site.title,
      url: config.site.url,
      description: config.site.description,
    },
    pages: [
      ...pages.map(p => ({
        title: p.data.title,
        url: `/${p.id}/`,
        text: plain(p.body),
      })),
      {
        title: "Playground（好玩代码铺）",
        url: "/playground/",
        text: "一个可以在线试玩、下载源码、再交给 AI 改造的静态作品展厅。",
      },
      {
        title: "Guestbook",
        url: "/guestbook/",
        text: "留言板，用 GitHub 账号登录留言。",
      },
    ],
    posts: posts.map(p => ({
      title: p.data.title,
      url: getPostUrl(p.id, p.filePath, config.site.lang),
      date: p.data.pubDatetime.toISOString().slice(0, 10),
      tags: p.data.tags,
      description: p.data.description,
      text: plain(p.body),
    })),
    works: readWorks(),
  };

  return new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}
