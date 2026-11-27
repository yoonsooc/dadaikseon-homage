"use client";

import { Component, useEffect, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { selectOver, useGridStore } from "@/lib/store";
import { initialScreens } from "@/lib/tvs";
import { eraFlash, eraOverlay } from "./eraSignals";
import type { GradientSet } from "@/lib/gradients";
import type { VideoFeed } from "@/lib/videoFeed";
import { registerFeed } from "./youtubeGate";

// three.js 번들은 첫 페인트 이후에 따로 받습니다. 그동안에는 불러오기 화면(components/ui/BootScreen)이 덮고 있습니다.
const SceneRoot = dynamic(() => import("./SceneRoot").then((mod) => mod.SceneRoot), {
  ssr: false,
  loading: () => null,
});

/**
 * 장면이 오류로 멈추면(WebGL·WebGPU를 쓸 수 없어 렌더러를 만들지 못함, 장면 코드를 받지 못함) 장면만 내리고
 * 불러오기 화면이 3D 없는 안내로 바뀌게 합니다. 이 경계가 없으면 오류가 HUD와 자막까지 함께 내립니다.
 */
class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    useGridStore.getState().failBoot(error instanceof Error ? error.message : String(error));
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * 루트 레이아웃에 한 번만 놓이는 3D 장면의 자리입니다.
 * fixed + z-index로 쌓임 맥락을 만들어 drei <Html>의 큰 z-index가 HUD 위로 새지 않게 합니다.
 */
export function SceneLoader({ gradients, feed }: { gradients: GradientSet; feed: VideoFeed }) {
  const trends = feed.videos;
  // 영상의 아동용 여부(플레이어를 띄울지)를 장면이 읽을 수 있게 넣습니다. 페이지마다 고정이라 그릴 때 넣어도 됩니다.
  registerFeed(feed);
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
      {/* 탈출 결말의 새벽 하늘(Phase 13d-3). 캔버스 뒤에 깔리고 불투명도는 <html>의 --dawn(Noise가 씀)입니다. */}
      <div className="escape-dawn" aria-hidden="true" />
      <SceneBoundary>
        <SceneRoot gradients={gradients} trends={trends} />
      </SceneBoundary>
      {/* 홀 밖에서 돌아올 때와 동작 줄이기의 전환에 쓰는 암전 막. 캔버스 위, HUD·자막 아래입니다. 불투명도는 장면(EraWorld)이 매 프레임 씁니다. */}
      <div
        className="era-blackout"
        aria-hidden="true"
        ref={(element) => {
          eraOverlay.element = element;
        }}
      />
      {/* 미래 전환 연출 끝 무렵의 흰 번쩍임(원작 → 미래 탑이 바뀌는 순간을 덮음). 불투명도는 EraWorld가 씁니다. */}
      <div
        className="era-flash"
        aria-hidden="true"
        ref={(element) => {
          eraFlash.element = element;
        }}
      />
    </div>
  );
}
