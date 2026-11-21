"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree, type GLProps } from "@react-three/fiber";
import { Color, MathUtils, PMREMGenerator, WebGLRenderer, type Camera, type Fog, type Texture } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { POST_DRAWER_DOCK_MIN_WIDTH } from "@/config/layout";
import { SKY, type SkyPalette } from "@/config/sky";
import { TOWER } from "@/config/tower";
import type { TrendVideo } from "@/config/trends";
import { BOOT, FOLLOW_CAMERA, RENDER, WORLD } from "@/config/world";
import type { GradientSet } from "@/lib/gradients";
import { lookFromQuery } from "@/lib/look";
import type { PostSummary } from "@/lib/mdx";
import { isBroken } from "@/lib/screens";
import { skyAt } from "@/lib/sky";
import { useGridStore, type RendererBackend } from "@/lib/store";
import { useGridNavigation } from "@/lib/useGridNavigation";
import { useSky } from "@/lib/useSky";
import { CameraRig } from "./CameraRig";
import { createCrtOverlayTexture } from "./crtOverlay";
import { npcSpot } from "./field";
import { followPullback } from "./focus";
import { gradientAtlas } from "./gradientAtlas";
import { MonitorCluster } from "./MonitorCluster";
import { Npc } from "./Npc";
import { Player } from "./Player";
import { cameraFlight, followView, playerBody, sceneLoop } from "./playerBody";
import { CyberSky, SKY_SCREENS, SkyScreens } from "./Sky";
import { TvTower } from "./TvTower";
import { World } from "./World";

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
  // `?renderer=none`: 3D를 쓸 수 없는 브라우저처럼 렌더러를 만들지 않습니다(불러오기 화면의 대체 안내 검증용).
  if (new URLSearchParams(window.location.search).get("renderer") === "none") {
    throw new Error("렌더러를 끈 상태입니다(?renderer=none)");
  }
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

/** 부하 초과일 때의 안개색. 배경의 붉은 층(globals.css)의 중간 밝기에 맞췄습니다. 평소의 안개색은 시각에 따라 바뀝니다(config/sky.ts). */
const FOG_OVER = new Color("#9d4743");
/** 안개색이 바뀌는 빠르기(1/s). 배경 층의 CSS 전환(1.2초)과 비슷하게 끝납니다. */
const FOG_RESPONSE = 3;

/**
 * 가까운 TV는 또렷하게, 세계의 가장자리와 바닥 끝은 배경색에 묻히게 하는 안개.
 * 시작 지점의 카메라에서 타워 앞면까지 약 34m, 첨탑 끝까지 약 57m입니다. 30m에서 시작해 150m에서 끝나므로
 * 타워 밑동은 거의 그대로 보이고 첨탑 끝도 22%쯤만 묻힙니다.
 * 평소의 색은 시각에 따른 하늘의 안개색이고(1분마다 조금씩 바뀜), 부하가 임계값을 넘으면 배경과 함께 붉은 쪽으로 보간하고,
 * 풀리면 그 시각의 색으로 돌아옵니다.
 */
function StudioFog({ pullback, color }: { pullback: number; color: string }) {
  const fog = useRef<Fog>(null);
  const mix = useRef(0);
  const calm = useMemo(() => new Color(color), [color]);

  useFrame((_, delta) => {
    const target = useGridStore.getState().load.over ? 1 : 0;
    if (mix.current !== target) {
      // 동작 줄이기 설정에서는 보간 없이 바로 바꿉니다.
      const instant = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const next = instant ? target : MathUtils.damp(mix.current, target, FOG_RESPONSE, delta);
      mix.current = Math.abs(next - target) < 0.004 ? target : next;
    }
    // args가 바뀌면(창 크기) 안개 객체가 새로 만들어지므로 색은 매 프레임 넣습니다.
    fog.current?.color.lerpColors(calm, FOG_OVER, mix.current);
  });

  return <fog ref={fog} attach="fog" args={[calm, 30 * pullback, 150 * pullback]} />;
}

/**
 * 스튜디오 조명. 금속성 검정 섀시는 직접광만으로는 거의 검게 보이므로,
 * 절차적으로 만든 방(RoomEnvironment)을 PMREM 환경맵으로 구워 면에 은은한 반사를 줍니다.
 * 반구광의 색·세기, 키 라이트와 환경맵의 세기는 시각에 따라 바뀝니다(낮에 밝고 밤에 어둡게, config/sky.ts).
 */
function StudioLighting({ palette }: { palette: SkyPalette }) {
  const gl = useThree((state) => state.gl);
  const get = useThree((state) => state.get);
  // 세로 화면에서는 추적 카메라가 물러나므로, 안개가 시작되는 거리도 같은 비율로 밀어 둡니다.
  const pullback = useThree((state) => followPullback(state.size));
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
      useGridStore.getState().markBoot("environment");
    })();

    return () => {
      cancelled = true;
      setEnvironment(null);
      disposeTarget?.();
      room.dispose();
    };
  }, [gl]);

  useEffect(() => {
    get().scene.environmentIntensity = palette.environment;
  }, [get, palette.environment]);

  return (
    <>
      {environment && <primitive object={environment} attach="environment" />}
      <StudioFog pullback={pullback} color={palette.fog} />
      <hemisphereLight color={palette.hemiSky} groundColor={palette.hemiGround} intensity={palette.hemiIntensity} />
      {/* 키 라이트: 정면 우상단 */}
      <directionalLight position={[3.5, 4.5, 5]} intensity={palette.keyIntensity} />
      {/* 림 라이트: 뒤쪽 위에서 비춰 검은 베젤의 둥근 모서리에만 가는 하이라이트가 맺히게 합니다.
          옆에서 낮게 비추면 비스듬히 보이는 옆면 전체가 거울처럼 하얗게 뜹니다. */}
      <directionalLight position={[-5, 3, -4]} intensity={2.6} color="#dce6ff" />
      <directionalLight position={[3.5, 5, -5]} intensity={0.9} color="#eef2ff" />
    </>
  );
}

/**
 * 장면이 완전히 가려지는 동안에는 렌더 루프를 멈춰 보이지 않는 장면을 매 프레임 그리지 않습니다.
 * 좁은 화면에서 글 패널이 장면을 덮을 때와, Full 모드로 TV 화면 하나가 브라우저 전체를 차지할 때입니다.
 */
function RenderGate() {
  const setFrameloop = useThree((state) => state.setFrameloop);
  const narrow = useThree((state) => state.size.width < POST_DRAWER_DOCK_MIN_WIDTH);
  const postOpen = useGridStore((state) => state.postOpen);
  const fullscreen = useGridStore((state) => state.full === "native");
  const covered = (postOpen && narrow) || fullscreen;

  useEffect(() => {
    setFrameloop(covered ? "never" : "always");
    sceneLoop.running = !covered;
    // 장면이 가려진 채로 시작하면(좁은 화면에서 글 주소로 들어옴) 첫 프레임을 기다릴 까닭이 없습니다.
    if (covered) useGridStore.getState().markBoot("frame");
    return () => {
      sceneLoop.running = false;
    };
  }, [covered, setFrameloop]);

  return null;
}

/**
 * 불러오기의 마지막 단계: 환경맵과 화면 그림이 준비된 뒤 프레임이 실제로 몇 장 그려지면 끝냅니다.
 * useFrame은 그리기 직전에 돌므로 n번째 호출 때는 그 앞 프레임까지 그려진 상태입니다.
 * WebGPU는 처음 그리는 프레임에서 파이프라인을 만들어, 그 프레임이 길어도 여기서 기다리게 됩니다.
 */
function BootFrames() {
  const count = useRef(0);
  useFrame(() => {
    const { marks } = useGridStore.getState().boot;
    if (marks.frame !== undefined || marks.environment === undefined || marks.screens === undefined) return;
    count.current += 1;
    if (count.current > BOOT.settleFrames) useGridStore.getState().markBoot("frame");
  });
  return null;
}

export interface SceneData {
  posts: PostSummary[];
  /** content/gradients에서 뽑은 gradient 정의 */
  gradients: GradientSet;
  /** 타워의 Trend 화면에 쓸 영상 */
  trends: TrendVideo[];
}

export function SceneRoot({ posts, gradients, trends }: SceneData) {
  const setRendererBackend = useGridStore((state) => state.setRendererBackend);
  // 라우터는 캔버스 바깥(일반 React 트리)에서 잡아 콜백으로 내려보냅니다.
  const { activateTv, openPost, backToGrid } = useGridNavigation(posts);
  // gradient 화면을 그리는 단일 렌더러. 장면이 떠 있는 동안에만 그리기 루프를 돌립니다.
  // TV마다 다른 모습의 설정. 비교와 측정을 위해 주소의 쿼리(`?look=plain`, `?palettes=N`)로 덮어쓸 수 있습니다.
  const look = useMemo(() => lookFromQuery(window.location.search, TOWER.look), []);
  const atlas = useMemo(() => gradientAtlas(gradients, look), [gradients, look]);
  // 시각에 따른 하늘 색(1분마다 다시 읽음). 장면은 브라우저에서만 그리므로 늘 값이 있지만, 타입상 서버 값(null)을 낮으로 메웁니다.
  const sky = useSky() ?? skyAt(SKY.keywords.day);
  // `?sky=off`: 거대 스크린과 배경 무늬를 끕니다(비용 비교용). 낮·밤 색은 그대로 바뀝니다.
  const skyOn = useMemo(() => new URLSearchParams(window.location.search).get("sky") !== "off", []);
  useEffect(() => {
    // 처음 retain에서 아틀라스가 모든 화면을 한 번 그립니다(gradientAtlas의 wake → redraw).
    const release = atlas.retain();
    useGridStore.getState().markBoot("screens");
    return release;
  }, [atlas]);
  // 이 컴포넌트가 붙었다는 것은 three.js를 포함한 장면 코드를 다 받았다는 뜻입니다.
  useEffect(() => {
    useGridStore.getState().markBoot("script");
  }, []);
  // 걷는 화면에 얹는 주사선·비네트 그림(한 번만 그림). 줌인한 DOM 화면의 비네트도 같은 세기로 맞춥니다(app/globals.css의 --crt-vignette).
  const overlay = useMemo(() => createCrtOverlayTexture(look), [look]);
  useEffect(() => () => overlay?.dispose(), [overlay]);
  useEffect(() => {
    const root = document.documentElement.style;
    root.setProperty("--crt-vignette", String(look.vignette));
    return () => {
      root.removeProperty("--crt-vignette");
    };
  }, [look]);

  // `?debug`를 붙이면 상태 스토어와 캐릭터 위치를 콘솔과 자동화 검증에서 읽고 쓸 수 있게 내놓습니다.
  // 카메라와 렌더러는 캔버스가 준비된 뒤에 생기므로 ref째로 내놓습니다(`__grid.camera.current`, `__grid.renderer.current`).
  const debugCamera = useRef<Camera | null>(null);
  const debugRenderer = useRef<object | null>(null);
  const debugSky = useRef({ screens: SKY_SCREENS, state: sky, fog: sky.palette.fog });
  useEffect(() => {
    debugSky.current.state = sky;
    debugSky.current.fog = sky.palette.fog;
  }, [sky]);
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has("debug")) return;
    Object.assign(window, {
      __grid: {
        store: useGridStore,
        body: playerBody,
        view: followView,
        flight: cameraFlight,
        npc: npcSpot,
        camera: debugCamera,
        renderer: debugRenderer,
        // 하늘: 거대 스크린의 자리(screens), 지금의 하늘 상태(state), 안개색(fog)
        sky: debugSky.current,
      },
    });
  }, []);
  // 터치 기기는 화소 밀도가 높아(3배 등) 그대로 그리면 픽셀 수가 몇 배가 됩니다. 배율 상한을 낮춥니다.
  const [maxDpr] = useState(() =>
    window.matchMedia("(pointer: coarse)").matches ? RENDER.touchMaxDpr : RENDER.maxDpr,
  );
  // 걷는 동안의 드래그는 시점 회전입니다.
  const cursor = useGridStore((state) => {
    // 고장 난 TV는 눌러도 아무 일이 없으므로 손 모양으로 바꾸지 않습니다.
    if (state.hoveredId && state.hoveredId !== state.focusedId && !isBroken(state.screens[state.hoveredId])) return "pointer";
    return state.focusedId ? "default" : "grab";
  });

  return (
    <Canvas
      gl={createRenderer}
      dpr={[1, maxDpr]}
      // 첫 프레임에 CameraRig가 추적 자세로 옮기므로 위치는 그 근처면 됩니다.
      camera={{ position: [WORLD.spawn.x, 2.5, WORLD.spawn.z + 5], fov: FOLLOW_CAMERA.fov, near: 0.1, far: 400 }}
      scene={{ environmentIntensity: 0.3 }}
      // 터치 드래그가 페이지 스크롤·확대로 가지 않고 시점 회전으로 오게 합니다.
      style={{ cursor, touchAction: "none" }}
      onCreated={({ gl, camera }) => {
        debugCamera.current = camera;
        debugRenderer.current = gl;
        setRendererBackend(detectBackend(gl));
        useGridStore.getState().markBoot("renderer");
      }}
    >
      <StudioLighting palette={sky.palette} />
      {skyOn && <CyberSky palette={sky.palette} />}
      {skyOn && <SkyScreens atlas={atlas} trends={trends} overlay={overlay} />}
      <World palette={sky.palette} />
      <MonitorCluster posts={posts} atlas={atlas} overlay={overlay} glass={overlay ? look.glass : 0} onActivate={activateTv} onOpenPost={openPost} />
      <TvTower atlas={atlas} look={look} trends={trends} overlay={overlay} palette={sky.palette} onActivate={activateTv} />
      <Player onInteract={activateTv} />
      <Npc onStopUser={backToGrid} />
      <CameraRig />
      <RenderGate />
      <BootFrames />
    </Canvas>
  );
}
