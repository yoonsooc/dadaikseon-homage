"use client";

import { useEffect, useState } from "react";
import { Canvas, useThree, type GLProps } from "@react-three/fiber";
import { PMREMGenerator, WebGLRenderer, type Texture } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { POST_DRAWER_DOCK_MIN_WIDTH } from "@/config/layout";
import { OVERVIEW_CAMERA } from "@/config/monitors";
import type { PostSummary } from "@/lib/mdx";
import { useGridStore, type RendererBackend } from "@/lib/store";
import { useGridNavigation } from "@/lib/useGridNavigation";
import { CameraRig } from "./CameraRig";
import { overviewPullback } from "./focus";
import { MonitorCluster } from "./MonitorCluster";

type RendererFactory = Extract<GLProps, (...args: never[]) => Promise<unknown>>;

/** `?renderer=webgl`로 대체 경로를 강제할 수 있습니다(대체 경로 검증용). */
async function supportsWebGPU(): Promise<boolean> {
  if (new URLSearchParams(window.location.search).get("renderer") === "webgl") return false;
  const { gpu } = navigator as Navigator & { gpu?: { requestAdapter(): Promise<object | null> } };
  if (!gpu) return false;
  try {
    return (await gpu.requestAdapter()) !== null;
  } catch {
    return false;
  }
}

/**
 * WebGPU 어댑터를 얻을 수 있으면 WebGPURenderer를, 아니면 기존 WebGLRenderer(WebGL2)를 만듭니다.
 * three/webgpu 청크는 WebGPU를 쓸 수 있는 브라우저에서만 내려받습니다.
 */
const createRenderer: RendererFactory = async ({ canvas }) => {
  // 투명 캔버스(alpha)여야 occlude="blending"의 구멍으로 뒤쪽 DOM 화면이 비칩니다.
  const options = {
    canvas: canvas as HTMLCanvasElement, // <Canvas>는 항상 HTMLCanvasElement를 넘깁니다
    antialias: true,
    alpha: true,
    powerPreference: "high-performance",
  } as const;

  if (await supportsWebGPU()) {
    const webgpu = await import("three/webgpu").catch(() => null);
    if (webgpu) {
      const renderer = new webgpu.WebGPURenderer(options);
      await renderer.init();
      return renderer;
    }
  }
  return new WebGLRenderer(options);
};

function isWebGPURenderer(gl: object): boolean {
  return "isWebGPURenderer" in gl && gl.isWebGPURenderer === true;
}

/** WebGPURenderer도 내부적으로 WebGL2 백엔드로 내려갈 수 있어 실제 백엔드를 확인합니다. */
function detectBackend(gl: object): RendererBackend {
  const backend = "backend" in gl ? (gl.backend as { isWebGPUBackend?: boolean }) : undefined;
  return backend?.isWebGPUBackend ? "webgpu" : "webgl2";
}

/**
 * 스튜디오 조명. 금속성 검정 섀시는 직접광만으로는 거의 검게 보이므로,
 * 절차적으로 만든 방(RoomEnvironment)을 PMREM 환경맵으로 구워 면에 은은한 반사를 줍니다.
 */
function StudioLighting() {
  const gl = useThree((state) => state.gl);
  // 세로 화면에서는 개요 카메라가 물러나므로, 안개가 시작되는 거리도 같은 비율로 밀어 둡니다.
  const pullback = useThree((state) => overviewPullback(state.size));
  const [environment, setEnvironment] = useState<Texture | null>(null);

  useEffect(() => {
    let cancelled = false;
    let disposeTarget: (() => void) | undefined;
    const room = new RoomEnvironment();

    (async () => {
      const Generator = isWebGPURenderer(gl)
        ? ((await import("three/webgpu")).PMREMGenerator as unknown as typeof PMREMGenerator)
        : PMREMGenerator;
      if (cancelled) return;
      const generator = new Generator(gl);
      const target = generator.fromScene(room, 0.04);
      generator.dispose();
      disposeTarget = () => target.dispose();
      setEnvironment(target.texture);
    })();

    return () => {
      cancelled = true;
      setEnvironment(null);
      disposeTarget?.();
      room.dispose();
    };
  }, [gl]);

  return (
    <>
      {environment && <primitive object={environment} attach="environment" />}
      <fog attach="fog" args={["#8d9199", 4.5 * pullback, 13 * pullback]} />
      <hemisphereLight args={["#f2f4f8", "#34363c", 0.6]} />
      {/* 키 라이트: 정면 우상단 */}
      <directionalLight position={[3.5, 4.5, 5]} intensity={2.4} />
      {/* 림 라이트: 뒤쪽 위에서 비춰 검은 베젤의 둥근 모서리에만 가는 하이라이트가 맺히게 합니다.
          옆에서 낮게 비추면 비스듬히 보이는 옆면 전체가 거울처럼 하얗게 뜹니다. */}
      <directionalLight position={[-5, 3, -4]} intensity={2.6} color="#dce6ff" />
      <directionalLight position={[3.5, 5, -5]} intensity={0.9} color="#eef2ff" />
    </>
  );
}

/**
 * 좁은 화면에서는 글 패널이 장면을 완전히 덮습니다. 그동안에는 렌더 루프를 멈춰
 * 보이지 않는 장면을 매 프레임 그리지 않습니다.
 */
function RenderGate() {
  const setFrameloop = useThree((state) => state.setFrameloop);
  const narrow = useThree((state) => state.size.width < POST_DRAWER_DOCK_MIN_WIDTH);
  const postOpen = useGridStore((state) => state.postOpen);
  const covered = postOpen && narrow;

  useEffect(() => {
    setFrameloop(covered ? "never" : "always");
  }, [covered, setFrameloop]);

  return null;
}

export function SceneRoot({ posts }: { posts: PostSummary[] }) {
  const setRendererBackend = useGridStore((state) => state.setRendererBackend);
  // 라우터는 캔버스 바깥(일반 React 트리)에서 잡아 콜백으로 내려보냅니다.
  const { activateMonitor, openPost } = useGridNavigation(posts);
  const cursor = useGridStore((state) => {
    if (state.hoveredId && state.hoveredId !== state.focusedId) return "pointer";
    return state.focusedId ? "default" : "grab";
  });

  return (
    <Canvas
      gl={createRenderer}
      dpr={[1, 2]}
      camera={{ position: OVERVIEW_CAMERA.position, fov: OVERVIEW_CAMERA.fov, near: 0.1, far: 40 }}
      scene={{ environmentIntensity: 0.3 }}
      style={{ cursor }}
      onCreated={({ gl }) => setRendererBackend(detectBackend(gl))}
    >
      <StudioLighting />
      <MonitorCluster posts={posts} onActivate={activateMonitor} onOpenPost={openPost} />
      <CameraRig />
      <RenderGate />
    </Canvas>
  );
}
