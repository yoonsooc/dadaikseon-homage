"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { AnimationMixer, type AnimationAction, type Mesh, type MeshStandardMaterial, type Object3D } from "three";
import type { CharacterMotion } from "./Character";
import { loadRigidGlb } from "./models";

// 한 사람의 단단한 노드 모형(관절 노드 16개, 스키닝 없음)을 AnimationMixer로 움직이는 공통 부품(Phase 14a, 옛 npcModel에서 뺌).
// 캐릭터(playerModel, 「숨은 나」)와 NPC(npcModel, 군중 모형의 한 변형)가 함께 씁니다. 한 명씩이라 인스턴싱하지 않습니다.
// 클립 Idle·Walk(1.0m/s)·Run(3.2m/s)을 움직이는 수평 빠르기로 섞고, 공중에서는 Run의 한 장에 멈춰 섭니다. 모형이 오기 전(또는 못 읽으면)에는 fallback.

/** 클립의 제 빠르기(m/s, human.json) */
const WALK_CLIP_SPEED = 1;
const RUN_CLIP_SPEED = 3.2;

export interface FigureGait {
  /** 이 빠르기(m/s) 아래는 Idle, 그 위로 Walk */
  walkFrom: number;
  /** 이 사이에서 Walk → Run */
  runFrom: number;
  runFull: number;
  /** 공중 자세로 섞는 시간(s)과 멈춰 서는 Run의 시각(s). 없으면 공중에서 Idle */
  airBlend?: number;
  airTime?: number;
}

interface Loaded {
  scene: Object3D;
  mixer: AnimationMixer;
  idle: AnimationAction | null;
  walk: AnimationAction | null;
  run: AnimationAction | null;
  materials: MeshStandardMaterial[];
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

interface RigidFigureProps {
  url: string;
  scale: number;
  gait: FigureGait;
  motion: RefObject<CharacterMotion>;
  fallback: ReactNode;
  /**
   * 읽은 장면을 손봄(재질 바꾸기, 안 쓰는 메시 숨기기). 있으면 캐시된 장면의 복제본(같은 GLB를 다른 쪽도 읽음)을 받고, 프레임마다 손댈 재질을 돌려줍니다.
   * 없으면 캐시된 장면 그대로이고 재질은 메시의 것입니다.
   */
  prepare?: (scene: Object3D) => MeshStandardMaterial[];
  /** 매 프레임 재질에 할 일(경고 빛 등) */
  onMaterials?: (materials: MeshStandardMaterial[]) => void;
}

export function RigidFigure({ url, scale, gait, motion, fallback, prepare, onMaterials }: RigidFigureProps) {
  const gl = useThree((state) => state.gl);
  /** 섞기·재질처럼 프레임마다 바꾸는 것은 ref에, 그리기에 쓰는 장면만 state에 */
  const handle = useRef<Loaded | null>(null);
  const [scene, setScene] = useState<Object3D | null>(null);
  const prepareRef = useRef(prepare);
  const onMaterialsRef = useRef(onMaterials);
  useEffect(() => {
    prepareRef.current = prepare;
    onMaterialsRef.current = onMaterials;
  }, [prepare, onMaterials]);
  /** 공중 자세의 몫(0~1)과 바로 전 프레임에 공중이었는지 */
  const air = useRef({ share: 0, was: false });

  useEffect(() => {
    let alive = true;
    loadRigidGlb(gl, url)
      .then(({ scene: loaded, animations }) => {
        if (!alive) return;
        const own = prepareRef.current ? loaded.clone(true) : loaded;
        const mixer = new AnimationMixer(own);
        const action = (name: string) => {
          const clip = animations.find((animation) => animation.name === name);
          if (!clip) return null;
          const a = mixer.clipAction(clip);
          a.play();
          a.setEffectiveWeight(name === "Idle" ? 1 : 0);
          return a;
        };
        own.traverse((object) => {
          const mesh = object as Mesh;
          if (!mesh.isMesh) return;
          mesh.castShadow = true;
          mesh.raycast = () => undefined;
        });
        let materials: MeshStandardMaterial[] = [];
        if (prepareRef.current) materials = prepareRef.current(own);
        else
          own.traverse((object) => {
            const mesh = object as Mesh;
            if (mesh.isMesh && !materials.includes(mesh.material as MeshStandardMaterial)) materials.push(mesh.material as MeshStandardMaterial);
          });
        handle.current = { scene: own, mixer, idle: action("Idle"), walk: action("Walk"), run: action("Run"), materials };
        setScene(own);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [gl, url]);

  useFrame((_, delta) => {
    const loaded = handle.current;
    if (!loaded) return;
    onMaterialsRef.current?.(loaded.materials);
    const { speed, airborne } = motion.current;
    const dt = Math.min(delta, 0.1);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // 공중 자세: 뛰어오르는 순간 Run을 다리를 벌린 한 장(airTime)으로 돌려 두고, 그 몫을 airBlend초에 걸쳐 올림(내려앉으면 같은 빠르기로 내림)
    const useAir = gait.airBlend !== undefined && gait.airTime !== undefined;
    const a = air.current;
    if (useAir && airborne && !a.was && loaded.run) loaded.run.time = gait.airTime!;
    a.was = airborne;
    const target = useAir && airborne ? 1 : 0;
    a.share = reduced || !useAir ? target : a.share + Math.sign(target - a.share) * Math.min(Math.abs(target - a.share), dt / gait.airBlend!);
    const moving = airborne ? 0 : speed;
    // 빠르기로 클립의 몫을 정함: Idle → Walk → Run
    const walkOn = clamp01((moving - gait.walkFrom) / gait.walkFrom);
    const runShare = clamp01((moving - gait.runFrom) / (gait.runFull - gait.runFrom));
    const ground = 1 - a.share;
    loaded.idle?.setEffectiveWeight((1 - walkOn) * ground);
    loaded.walk?.setEffectiveWeight(walkOn * (1 - runShare) * ground);
    loaded.run?.setEffectiveWeight(walkOn * runShare * ground + a.share);
    // 발이 미끄러지지 않게 timeScale = 빠르기 / 클립의 제 빠르기. 공중에서는 Run이 멈춘 한 장
    loaded.walk?.setEffectiveTimeScale(Math.max(0.5, moving / WALK_CLIP_SPEED));
    loaded.run?.setEffectiveTimeScale(Math.max(0.5, moving / RUN_CLIP_SPEED) * ground);
    // 동작 줄이기: 클립의 시간이 흐르지 않음(첫 자세로 섬)
    loaded.mixer.update(reduced ? 0 : dt);
  });

  if (!scene) return <>{fallback}</>;
  return <primitive object={scene} scale={scale} dispose={null} />;
}
