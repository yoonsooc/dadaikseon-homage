import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import { INITIAL_MONITORS } from "@/config/monitors";

/** content/posts/*.mdx의 frontmatter */
export interface PostFrontmatter {
  title: string;
  /** 발행일(YYYY-MM-DD) */
  date: string;
  tags: string[];
  summary: string;
  /** 이 글을 대표로 띄우는 모니터의 ID(config/monitors.ts). 그 모니터 화면의 목록에도 실립니다. */
  featuredMonitorId: string;
}

export interface PostSummary extends PostFrontmatter {
  /** 파일 이름에서 확장자를 뗀 값. /posts/[slug] 경로가 됩니다. */
  slug: string;
}

export interface Post extends PostSummary {
  /** frontmatter를 뗀 MDX 본문 */
  content: string;
}

const POSTS_DIR = path.join(process.cwd(), "content", "posts");

/** 잘못된 frontmatter는 조용히 넘기지 않고 빌드를 멈춥니다. */
function parseFrontmatter(file: string, data: Record<string, unknown>): PostFrontmatter {
  const fail = (message: string): never => {
    throw new Error(`content/posts/${file}: ${message}`);
  };
  const text = (key: keyof PostFrontmatter): string => {
    const value = data[key];
    return typeof value === "string" && value.trim() !== ""
      ? value
      : fail(`frontmatter "${key}"는 비어 있지 않은 문자열이어야 합니다.`);
  };

  // YAML은 따옴표 없는 2026-11-01을 Date로 읽으므로 문자열로 되돌립니다.
  const date = data.date instanceof Date ? data.date.toISOString().slice(0, 10) : text("date");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail(`frontmatter "date"는 YYYY-MM-DD 형식이어야 합니다.`);

  const tags = data.tags;
  if (!Array.isArray(tags) || !tags.every((tag): tag is string => typeof tag === "string")) {
    return fail(`frontmatter "tags"는 문자열 배열이어야 합니다.`);
  }

  const featuredMonitorId = text("featuredMonitorId");
  if (!INITIAL_MONITORS.some((monitor) => monitor.id === featuredMonitorId)) {
    fail(`featuredMonitorId "${featuredMonitorId}"에 해당하는 모니터가 config/monitors.ts에 없습니다.`);
  }

  return { title: text("title"), date, tags, summary: text("summary"), featuredMonitorId };
}

function readPosts(): Post[] {
  return fs
    .readdirSync(POSTS_DIR)
    .filter((file) => file.endsWith(".mdx"))
    .map((file) => {
      const { data, content } = matter(fs.readFileSync(path.join(POSTS_DIR, file), "utf8"));
      return { slug: file.replace(/\.mdx$/, ""), ...parseFrontmatter(file, data), content };
    })
    .sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));
}

/** 모든 글의 메타데이터. 최신 글이 앞에 옵니다. */
export function getAllPosts(): PostSummary[] {
  return readPosts().map(({ slug, title, date, tags, summary, featuredMonitorId }) => ({
    slug,
    title,
    date,
    tags,
    summary,
    featuredMonitorId,
  }));
}

/**
 * 글 하나를 본문과 함께 돌려줍니다. 없으면 null입니다.
 * 디렉터리에서 읽은 목록 안에서만 찾으므로 slug로 파일 경로를 만들지 않습니다.
 */
export function getPost(slug: string): Post | null {
  return readPosts().find((post) => post.slug === slug) ?? null;
}
