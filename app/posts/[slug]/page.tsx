import { Suspense } from "react";
import type { Metadata } from "next";
import { cacheLife } from "next/cache";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MDXRemote } from "next-mdx-remote/rsc";
import rehypePrettyCode from "rehype-pretty-code";
import remarkGfm from "remark-gfm";
import { FocusMonitor, PostDrawer } from "@/components/ui/PostDrawer";
import { INITIAL_MONITORS } from "@/config/monitors";
import { getAllPosts, getPost } from "@/lib/mdx";

type Props = PageProps<"/posts/[slug]">;

export function generateStaticParams() {
  return getAllPosts().map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const post = getPost((await params).slug);
  if (!post) return {};
  return {
    title: post.title,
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
 * MDX 본문을 컴파일해 렌더링합니다. 컴파일 과정(구문 강조 포함)이 내부에서 현재 시각을 읽기 때문에,
 * Cache Components에서는 결과를 캐시해야 정적 프리렌더에 포함됩니다. 본문 문자열이 캐시 키입니다.
 */
async function PostBody({ source }: { source: string }) {
  "use cache";
  cacheLife("max");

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
  // generateStaticParams에 없는 주소는 요청 시점에 여기로 옵니다. Cache Components에서는 패널 틀(셸)이
  // 먼저 200으로 나간 뒤라 상태 코드는 404가 되지 않고, Next.js가 `noindex` 메타를 넣어 색인에서 뺍니다.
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

// 패널 틀은 주소와 무관하게 바로 그려지고(링크를 누르는 즉시 나타남), 글 본문만 params를 기다립니다.
// 목록에 있는 글은 빌드 때 본문까지 채워진 정적 HTML로 만들어집니다.
export default function PostPage({ params }: Props) {
  return (
    <PostDrawer>
      <Suspense fallback={<p className="post-loading">LOADING LOG…</p>}>
        <PostArticle params={params} />
      </Suspense>
    </PostDrawer>
  );
}
