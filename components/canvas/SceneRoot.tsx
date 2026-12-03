"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree, type GLProps } from "@react-three/fiber";
import {
  Color,
  MathUtils,
  PMREMGenerator,
  WebGLRenderer,
  type Camera,
  type DirectionalLight,
  type Fog,
  type HemisphereLight,
  type Texture,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { ESCAPE } from "@/config/escape";
import { lightLevel } from "@/lib/glow";
import { NOISE } from "@/config/noise";
import { SKY, type SkyPalette } from "@/config/sky";
import { TOWER } from "@/config/tower";
import type { TrendVideo } from "@/config/trends";
import { HALL } from "@/config/hall";
import { BOOT, FOLLOW_CAMERA, RENDER } from "@/config/world";
import { FUTURE_START } from "@/lib/eraTower";
import type { GradientSet } from "@/lib/gradients";
import { lookFromQuery } from "@/lib/look";
import { isBroken } from "@/lib/screens";
import { skyAt } from "@/lib/sky";
import { useGridStore, type RendererBackend } from "@/lib/store";
import { useGridNavigation } from "@/lib/useGridNavigation";
import { useSky } from "@/lib/useSky";
import { activeWorld } from "./activeWorld";
import { CameraRig } from "./CameraRig";
import { EraWorld } from "./EraWorld";
import { shiftPhysics } from "./shiftPlan";
import { eraLight, eraShift, eraWarmup } from "./eraSignals";
import { Cables } from "./Cables";
import { DawnSun, HorizonHaze, Skyline } from "./Horizon";
import { createCrtOverlayTexture } from "./crtOverlay";
import { npcSpot } from "./field";
import { followPullback } from "./focus";
import { gradientAtlas } from "./gradientAtlas";
import { Collapse } from "./Collapse";
import { Hall } from "./Hall";
import { Restoration } from "./Restoration";
import { restorePhysics } from "./restorePlan";
import { MorphTower } from "./MorphTower";
import { Plinth } from "./Plinth";
import { NOISE_PLAN, Noise } from "./Noise";
import { noisePhysics, noiseSignals } from "./noiseSignals";
import { MonitorCluster } from "./MonitorCluster";
import { Npc } from "./Npc";
import { OriginalTower } from "./OriginalTower";
import { CUT_TARGET, Player } from "./Player";
import { GuideMarker } from "./GuideMarker";
import { guideSignals } from "./guideSignals";
import { Ramp } from "./Ramp";
import { cameraFlight, followView, playerBody, sceneLoop } from "./playerBody";
import { CyberSky, SKY_SCREENS, SkyScreens } from "./Sky";
import { TvTower } from "./TvTower";
import { studioEnv } from "./envLight";
import { breakSignals, escapeSignals, fallenColliders, startEscape, moverSignals } from "./escapeSignals";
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
/** 7c 질문의 안개색(화면이 모두 꺼진 어두운 세계) */
const FOG_QUIET = new Color(NOISE.quiet.fog);
/** 탈출 결말의 새벽 안개·빛(config/escape의 ESCAPE.dawn) */
const FOG_DAWN = new Color(ESCAPE.dawn.fog);
const DAWN_SKY = new Color(ESCAPE.dawn.hemiSky);
const DAWN_GROUND = new Color(ESCAPE.dawn.hemiGround);
const DAWN_KEY = new Color(ESCAPE.dawn.keyColor);
const WHITE = new Color(1, 1, 1);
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
    // 7c 질문: 노이즈가 한순간에 멈추므로 보간 없이 바로 어둡게
    if (noiseSignals.state.quiet) fog.current?.color.copy(FOG_QUIET);
    // 탈출 결말의 새벽: 그 색에서 새벽 안개로
    if (eraLight.dawn > 0) fog.current?.color.lerp(FOG_DAWN, eraLight.dawn);
  });

  return <fog ref={fog} attach="fog" args={[calm, 30 * pullback, 150 * pullback]} />;
}

/**
 * 스튜디오 조명. 금속성 검정 섀시는 직접광만으로는 거의 검게 보이므로,
 * 절차적으로 만든 방(RoomEnvironment)을 PMREM 환경맵으로 구워 면에 은은한 반사를 줍니다.
 * 반구광의 색·세기, 키 라이트와 환경맵의 세기는 시각에 따라 바뀝니다(낮에 밝고 밤에 어둡게, config/sky.ts).
 */
/** 림 라이트 두 개의 세기 */
const RIM_INTENSITY = [2.6, 0.9] as const;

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
      studioEnv.texture = target.texture;
      useGridStore.getState().markBoot("environment");
    })();

    return () => {
      cancelled = true;
      setEnvironment(null);
      studioEnv.texture = null;
      disposeTarget?.();
      room.dispose();
    };
  }, [gl]);

  // 시기에 따라 홀이 어두워지면(프롤로그, 2018 ~ 복원) 하늘빛·키 라이트·환경맵 세기에 같은 비율을 곱합니다(eraSignals의 eraLight).
  // 림 라이트도 같은 비율로 줄입니다. 어두운 홀에서는 연베이지 벽이 검은 탑보다 조금 밝아 탑이 실루엣으로 남습니다.
  const hemi = useRef<HemisphereLight>(null);
  const key = useRef<DirectionalLight>(null);
  const rims = useRef<Array<DirectionalLight | null>>([]);
  // 탈출 결말의 새벽(eraLight.dawn)에는 그 값에서 ESCAPE.dawn의 절대값·색으로 섞습니다(밤에도 새벽이 밝아 옴).
  const calm = useMemo(
    () => ({ sky: new Color(palette.hemiSky), ground: new Color(palette.hemiGround) }),
    [palette.hemiSky, palette.hemiGround],
  );
  useFrame(() => {
    const k = eraLight.factor;
    const d = eraLight.dawn;
    const dawn = ESCAPE.dawn;
    // 장면의 밝기 몫: 아래 하늘빛·키 라이트와 같은 식. 캐릭터의 어둠 속 빛(Player)이 읽음
    eraLight.level = lightLevel(k, d, palette, dawn);
    if (hemi.current) {
      hemi.current.intensity = MathUtils.lerp(palette.hemiIntensity * k, dawn.hemiIntensity, d);
      hemi.current.color.lerpColors(calm.sky, DAWN_SKY, d);
      hemi.current.groundColor.lerpColors(calm.ground, DAWN_GROUND, d);
    }
    if (key.current) {
      key.current.intensity = MathUtils.lerp(palette.keyIntensity * k, dawn.keyIntensity, d);
      key.current.color.lerpColors(WHITE, DAWN_KEY, d);
    }
    RIM_INTENSITY.forEach((value, i) => {
      const rim = rims.current[i];
      if (rim) rim.intensity = MathUtils.lerp(value * k, value, d);
    });
    get().scene.environmentIntensity = MathUtils.lerp(palette.environment * k, dawn.environment, d);
  });

  return (
    <>
      {environment && <primitive object={environment} attach="environment" />}
      <StudioFog pullback={pullback} color={palette.fog} />
      <hemisphereLight ref={hemi} color={palette.hemiSky} groundColor={palette.hemiGround} intensity={palette.hemiIntensity} />
      {/* 키 라이트: 정면 우상단 */}
      <directionalLight ref={key} position={[3.5, 4.5, 5]} intensity={palette.keyIntensity} />
      {/* 림 라이트: 뒤쪽 위에서 비춰 검은 베젤의 둥근 모서리에만 가는 하이라이트가 맺히게 합니다.
          옆에서 낮게 비추면 비스듬히 보이는 옆면 전체가 거울처럼 하얗게 뜹니다. */}
      <directionalLight ref={(light) => void (rims.current[0] = light)} position={[-5, 3, -4]} intensity={RIM_INTENSITY[0]} color="#dce6ff" />
      <directionalLight ref={(light) => void (rims.current[1] = light)} position={[3.5, 5, -5]} intensity={RIM_INTENSITY[1]} color="#eef2ff" />
    </>
  );
}

/**
 * 장면이 완전히 가려지는 동안에는 렌더 루프를 멈춰 보이지 않는 장면을 매 프레임 그리지 않습니다.
 * Full 모드로 TV 화면 하나가 브라우저 전체를 차지할 때입니다.
 */
function RenderGate() {
  const setFrameloop = useThree((state) => state.setFrameloop);
  const covered = useGridStore((state) => state.full === "native");

  useEffect(() => {
    setFrameloop(covered ? "never" : "always");
    sceneLoop.running = !covered;
    // 장면이 가려진 채로 시작하면 첫 프레임을 기다릴 까닭이 없습니다.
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
    if (marks.frame !== undefined || marks.environment === undefined || marks.screens === undefined || marks.models === undefined) return;
    // 두 세계(원작 홀, 미래)의 셰이더를 미리 만든 뒤에 셉니다(EraWorld).
    if (!eraWarmup.done) return;
    count.current += 1;
    if (count.current > BOOT.settleFrames) useGridStore.getState().markBoot("frame");
  });
  return null;
}

export interface SceneData {
  /** content/gradients에서 뽑은 gradient 정의 */
  gradients: GradientSet;
  /** 타워의 Trend 화면에 쓸 영상 */
  trends: TrendVideo[];
}

export function SceneRoot({ gradients, trends }: SceneData) {
  const setRendererBackend = useGridStore((state) => state.setRendererBackend);
  // 줌인·되돌아가기는 HUD와 같은 훅에서 받아 콜백으로 내려보냅니다.
  const { activateTv, backToGrid } = useGridNavigation();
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
  const debugScene = useRef<object | null>(null);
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
        // 지금 세계(홀/미래)의 충돌체·걷는 영역·C 대상
        world: activeWorld,
        npc: npcSpot,
        camera: debugCamera,
        renderer: debugRenderer,
        scene: debugScene,
        // 하늘: 거대 스크린의 자리(screens), 지금의 하늘 상태(state), 안개색(fog)
        sky: debugSky.current,
        // 미래 전환 연출: 단계·지난 시간(state), A(amount), 카메라 방위(azimuth). skip = true로 건너뜀
        shift: eraShift,
        // 무너지는 조각·떨어지는 TV의 물리 상태(ready, 몸이 있는 조각 chunkLive, TV dropLive)
        physics: shiftPhysics,
        // 복원 5c의 떼어 낸 TV 물리(ready, running, live, rested, spawned)
        restore: restorePhysics,
        // 7b 노이즈·7c 질문: 상태(state), 봇 무리(crowd: removeBot·occupancy를 붙일 곳), 물리 몸(physics), 복제·낙하 계획의 수(plan)
        noise: { signals: noiseSignals, physics: noisePhysics, plan: NOISE_PLAN },
        // 탈출(signals: 시각 elapsed·towerDown·건너뛰기 skip), 깨기(breaks: 게이지 hold·깬 화면 breaks·금 간 cracked),
        // 쓰러진 것의 걷기 충돌체(fallen), 검증용 시작(start(azimuth)). 안테나에 세우려면 body를 맨 위 턱(y ≈ 34.39, 받침 0.75m 포함)에 둡니다.
        // 차단기 상자의 월드 자리(cut, 레버 당기기 확인용)
        escape: { signals: escapeSignals, breaks: breakSignals, fallen: fallenColliders, start: startEscape, movers: moverSignals, cut: CUT_TARGET },
        // 차단기 표시의 화살표 값(marker), 장면 조명 신호(light: factor·dawn·밝기 몫 level)
        marker: guideSignals,
        light: eraLight,
      },
    });
  }, []);
  // 터치 기기는 화소 밀도가 높아(3배 등) 그대로 그리면 픽셀 수가 몇 배가 됩니다. 배율 상한을 낮춥니다.
  const [maxDpr] = useState(() =>
    window.matchMedia("(pointer: coarse)").matches ? RENDER.touchMaxDpr : RENDER.maxDpr,
  );
  // 걷는 동안의 드래그는 시점 회전입니다.
  const cursor = useGridStore((state) => {
    // 원작 홀 시기에는 고를 수 있는 TV가 없습니다(미래 세계의 TV는 숨겨져 있음).
    if (state.era.progress < FUTURE_START) return "grab";
    // 고장 난 TV는 눌러도 아무 일이 없으므로 손 모양으로 바꾸지 않습니다.
    if (state.hoveredId && state.hoveredId !== state.focusedId && !isBroken(state.screens[state.hoveredId])) return "pointer";
    return state.focusedId ? "default" : "grab";
  });

  return (
    <Canvas
      gl={createRenderer}
      dpr={[1, maxDpr]}
      // 첫 프레임에 CameraRig가 추적 자세로 옮기므로 위치는 그 근처면 됩니다.
      camera={{ position: [HALL.spawn.x, 2.5, HALL.spawn.z + 5], fov: FOLLOW_CAMERA.fov, near: 0.1, far: 400 }}
      scene={{ environmentIntensity: 0.3 }}
      // 손가락의 세로 밀기는 브라우저가 페이지 스크롤(시기 바꾸기)로 처리하고, 가로 밀기만 시점 회전으로 옵니다
      // (CameraRig). 두 손가락 확대는 받지 않습니다. 조이스틱과 버튼은 따로 touch-action: none입니다(globals.css).
      style={{ cursor, touchAction: "pan-y" }}
      onCreated={({ gl, camera, scene }) => {
        debugCamera.current = camera;
        debugScene.current = scene;
        debugRenderer.current = gl;
        setRendererBackend(detectBackend(gl));
        useGridStore.getState().markBoot("renderer");
      }}
    >
      <StudioLighting palette={sky.palette} />
      {/* 원작 시기(프롤로그 ~ 2022 재점등)에는 홀과 원작 탑 1,003대, 미래(7a ~)에는 지금까지의 12단 탑·필드 TV·하늘·바닥·NPC.
          모두 늘 붙여 두고 EraWorld가 보이기만 바꿉니다(전환 때 다시 만들지 않아 끊김이 없음). 두 시기 사이의 연출(13.8초) 동안은
          탑이 변하는 MorphTower와 벽·천장이 무너지는 Collapse가 그 자리를 맡습니다. 나선 경사로(Ramp)는 무너지는 동안 서 있다가 번쩍임에서
          잔해와 함께 사라집니다(사용자 결정). */}
      <EraWorld
        hall={
          <>
            <Hall />
            <Restoration />
          </>
        }
        ramp={<Ramp />}
        original={<OriginalTower atlas={atlas} />}
        future={
          <>
            {skyOn && <CyberSky palette={sky.palette} />}
            <World palette={sky.palette} />
            {/* 탑 받침으로 모이는 케이블(안테나를 끊으면 꺼짐) */}
            <Cables />
            {/* 지평선의 먼 기둥, 안개 띠, 탈출 결말의 새벽 해 */}
            <Skyline />
            <HorizonHaze />
            <DawnSun />
          </>
        }
        extras={
          <>
            {skyOn && <SkyScreens atlas={atlas} trends={trends} overlay={overlay} />}
            <MonitorCluster atlas={atlas} overlay={overlay} glass={overlay ? look.glass : 0} onActivate={activateTv} palette={sky.palette} />
            {/* 7b 노이즈(봇·스팸 블록·필터 버블의 구·복제와 넘친 TV)와 7c의 빨간 전구 */}
            <Noise atlas={atlas} />
          </>
        }
        tower={<TvTower atlas={atlas} look={look} trends={trends} overlay={overlay} palette={sky.palette} onActivate={activateTv} />}
        npc={<Npc onStopUser={backToGrid} />}
      />
      <MorphTower atlas={atlas} />
      {/* 미래 탑 밑의 받침. EraWorld 뒤에 두어 이번 프레임의 eraLight(7c 어둡게 포함)를 읽습니다. */}
      <Plinth />
      <Collapse />
      <Player onInteract={activateTv} />
      {/* 차단기 표시: GUIDE가 가리킨 뒤 끊기 전까지 차단기 위의 빛기둥과 HUD 화면 끝 화살표의 값 */}
      <GuideMarker />
      <CameraRig />
      <RenderGate />
      <BootFrames />
    </Canvas>
  );
}
