"use client";

import dynamic from "next/dynamic";
import type { PostSummary } from "@/lib/mdx";

// three.js 번들은 첫 페인트 이후에 따로 받습니다. 그동안에도 스튜디오 배경은 CSS로 보입니다.
const SceneRoot = dynamic(() => import("./SceneRoot").then((mod) => mod.SceneRoot), {
  ssr: false,
  loading: () => (
    <p className="absolute inset-x-0 bottom-10 text-center font-mono text-xs tracking-[0.3em] text-studio-900/70">
      RENDERER BOOT…
    </p>
  ),
});

/**
 * 루트 레이아웃에 한 번만 놓이는 3D 장면의 자리입니다.
 * fixed + z-index로 쌓임 맥락을 만들어 drei <Html>의 큰 z-index가 HUD 위로 새지 않게 합니다.
 */
export function SceneLoader({ posts }: { posts: PostSummary[] }) {
  return (
    <div className="studio-backdrop fixed inset-0 z-0">
      <SceneRoot posts={posts} />
    </div>
  );
}
