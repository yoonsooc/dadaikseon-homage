import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MDXRemote } from "next-mdx-remote/rsc";
import rehypePrettyCode from "rehype-pretty-code";
import remarkGfm from "remark-gfm";
import { FocusMonitor, PostDrawer } from "@/components/ui/PostDrawer";
import { INITIAL_MONITORS } from "@/config/monitors";
import { getAllPosts, getPost } from "@/lib/mdx";
import { postTitle } from "@/lib/title";

type Props = PageProps<"/posts/[slug]">;

// 정적 내보내기에서는 요청 시점에 그릴 서버가 없으므로, 목록 밖의 주소는 HTML을 만들지 않습니다.
// 호스트(Cloudflare Pages, `npm run preview`)가 그 주소에 out/404.html을 404로 줍니다.
// 서버 배포(Cache Components)로 되돌리면 이 줄은 지웁니다. 그 모드에서는 빌드 오류입니다(docs/deploy.md).
export const dynamicParams = false;

export function generateStaticParams() {
  return getAllPosts().map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const post = getPost((await params).slug);
  if (!post) return {};
  return {
    // 제목에 사이트 이름이 들어 있는 글은 레이아웃 템플릿을 건너뜁니다("… — GRID SYSTEM — GRID SYSTEM" 방지).
    title: postTitle(post.title),
    description: post.summary,
    openGraph: {
      type: "article",
      title: post.title,
      description: post.summary,
      publishedTime: post.date,
      tags: post.tags,
    },
  };
}

/**
 * MDX 본문을 컴파일해 렌더링합니다. 빌드 때 한 번 돌아 결과가 글마다의 HTML에 들어갑니다.
 * (Cache Components로 되돌리면 컴파일 과정이 현재 시각을 읽어 빌드가 멈추므로 `"use cache"`와 `cacheLife("max")`를 다시 붙입니다.)
 */
async function PostBody({ source }: { source: string }) {
  return (
    <MDXRemote
      source={source}
      options={{
        mdxOptions: {
          remarkPlugins: [remarkGfm],
          rehypePlugins: [[rehypePrettyCode, { theme: "github-dark-high-contrast" }]],
        },
      }}
    />
  );
}

async function PostArticle({ params }: Pick<Props, "params">) {
  const { slug } = await params;
  const post = getPost(slug);
  // dynamicParams = false라 목록 밖의 주소는 여기 오지 않습니다. 타입을 좁히고, 글 파일이 빌드 중에 사라진 경우를 막습니다.
  if (!post) notFound();

  const monitor = INITIAL_MONITORS.find((item) => item.id === post.featuredMonitorId);
  const others = getAllPosts().filter((item) => item.slug !== post.slug);

  return (
    <>
      <FocusMonitor monitorId={post.featuredMonitorId} />
      <article className="post-article">
        <header>
          <p className="post-meta">
            {monitor && <span>{monitor.codeName}</span>}
            <time dateTime={post.date}>{post.date.replaceAll("-", ".")}</time>
          </p>
          <h1>{post.title}</h1>
          <p className="post-summary">{post.summary}</p>
          <ul className="post-tags" aria-label="태그">
            {post.tags.map((tag) => (
              <li key={tag}>#{tag}</li>
            ))}
          </ul>
        </header>
        <div className="post-body">
          <PostBody source={post.content} />
        </div>
      </article>
      <nav className="post-index" aria-label="다른 글">
        <h2>Other logs</h2>
        <ul>
          {others.map((item) => (
            <li key={item.slug}>
              <Link href={`/posts/${item.slug}`}>
                <time dateTime={item.date}>{item.date.replaceAll("-", ".")}</time>
                <span>{item.title}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}

// 글마다 빌드 때 본문까지 채운 HTML(out/posts/<slug>.html)이 만들어집니다. 다른 글로 옮길 때는 패널 틀이 먼저 보이고,
// 그 글의 데이터(RSC 페이로드)를 받는 동안 본문 자리에 LOADING LOG…가 보일 수 있습니다.
export default function PostPage({ params }: Props) {
  return (
    <PostDrawer>
      <Suspense fallback={<p className="post-loading">LOADING LOG…</p>}>
        <PostArticle params={params} />
      </Suspense>
    </PostDrawer>
  );
}
