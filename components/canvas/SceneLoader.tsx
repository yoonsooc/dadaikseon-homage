"use client";

import { useEffect } from "react";
import dynamic from "next/dynamic";
import { selectOver, useGridStore } from "@/lib/store";
import { initialScreens } from "@/lib/tvs";
import type { SceneData } from "./SceneRoot";

// three.js 번들은 첫 페인트 이후에 따로 받습니다. 그동안에도 스튜디오 배경은 CSS로 보입니다.
const SceneRoot = dynamic(() => import("./SceneRoot").then((mod) => mod.SceneRoot), {
  ssr: false,
  loading: () => (
    <p className="boot-label absolute inset-x-0 bottom-10 text-center font-mono text-xs tracking-[0.3em] text-studio-900/70">
      RENDERER BOOT…
    </p>
  ),
});

/**
 * 루트 레이아웃에 한 번만 놓이는 3D 장면의 자리입니다.
 * fixed + z-index로 쌓임 맥락을 만들어 drei <Html>의 큰 z-index가 HUD 위로 새지 않게 합니다.
 */
export function SceneLoader({ posts, gradients, trends }: SceneData) {
  const seedScreens = useGridStore((state) => state.seedScreens);
  const over = useGridStore(selectOver);

  // 모든 TV의 처음 화면을 스토어에 채웁니다. 타워의 분포는 gradient 종류와 영상 목록에서 결정적으로 나오므로
  // 같은 내용이면 언제 접속해도 같은 배치입니다. 장면과 HUD가 같은 스토어를 읽습니다.
  useEffect(() => {
    const { defaults, wake } = initialScreens(
      gradients.gradients.map((gradient) => gradient.id),
      trends,
    );
    seedScreens(defaults, wake);
  }, [gradients, trends, seedScreens]);

  return (
    // 부하가 임계값을 넘으면 배경에 붉은 층이 얹힙니다(globals.css). 장면의 안개색은 SceneRoot가 맞춥니다.
    <div className="studio-backdrop fixed inset-0 z-0" data-load={over ? "over" : undefined}>
      <SceneRoot posts={posts} gradients={gradients} trends={trends} />
    </div>
  );
}
