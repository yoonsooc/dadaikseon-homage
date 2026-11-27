"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { AnimationMixer, Color, type AnimationAction, type Mesh, type MeshStandardMaterial, type Object3D } from "three";
import { NPC } from "@/config/npc";
import { Character, type CharacterMotion } from "./Character";
import { loadRigidGlb } from "./models";

// NPC "숨은 나"의 모습(Phase 13d-2): Fable의 human_hidden.glb. 키 1.0m의 단단한 노드 모형(관절 노드 16개, 스키닝 없음)이고 클립 Idle·Walk·Run을
// AnimationMixer로 섞어 움직입니다(NPC는 한 명이라 인스턴싱하지 않음). 모습: 검정에 가까운 바가지 머리, 흰 마스크, 짙은 칼라·어깨의 갈색 누빔 재킷,
// 작은 꽃무늬의 밝은 바지, 짙은 펠트 실내화, 이목구비 없는 얼굴. 모형이 오기 전(또는 못 읽으면)에는 기본 도형 모형(Character)을 어두운 색으로 씁니다.
// Npc.tsx는 자리·몸 돌리기·머리 위 표식만 하고 모습은 이 컴포넌트에 맡깁니다(받는 값: alert 경고 상태, motion 걸음 빠르기·공중).

const FIGURE = NPC.figure;
const ALERT = new Color(NPC.color.alert);
const BLACK = new Color(0, 0, 0);

interface Loaded {
  scene: Object3D;
  mixer: AnimationMixer;
  idle: AnimationAction | null;
  walk: AnimationAction | null;
  run: AnimationAction | null;
  materials: MeshStandardMaterial[];
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function NpcFigure({ alert, motion }: { alert: boolean; motion: RefObject<CharacterMotion> }) {
  const gl = useThree((state) => state.gl);
  /** 섞기·재질처럼 프레임마다 바꾸는 것은 ref에, 그리기에 쓰는 장면만 state에 */
  const handle = useRef<Loaded | null>(null);
  const [scene, setScene] = useState<Object3D | null>(null);

  useEffect(() => {
    let alive = true;
    loadRigidGlb(gl, FIGURE.url)
      .then(({ scene, animations }) => {
        if (!alive) return;
        const mixer = new AnimationMixer(scene);
        const action = (name: string) => {
          const clip = animations.find((animation) => animation.name === name);
          if (!clip) return null;
          const a = mixer.clipAction(clip);
          a.play();
          a.setEffectiveWeight(name === "Idle" ? 1 : 0);
          return a;
        };
        const materials: MeshStandardMaterial[] = [];
        scene.traverse((object) => {
          const mesh = object as Mesh;
          if (!mesh.isMesh) return;
          mesh.castShadow = true;
          mesh.raycast = () => undefined;
          const material = mesh.material as MeshStandardMaterial;
          if (!materials.includes(material)) {
            material.emissive.copy(BLACK);
            material.emissiveIntensity = 0;
            materials.push(material);
          }
        });
        handle.current = { scene, mixer, idle: action("Idle"), walk: action("Walk"), run: action("Run"), materials };
        setScene(scene);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [gl]);

  /** 경고 상태(재질의 붉은 빛은 프레임에서 바뀔 때만 씀) */
  const alertNow = useRef(alert);
  useEffect(() => {
    alertNow.current = alert;
  }, [alert]);


  useFrame((_, delta) => {
    const loaded = handle.current;
    if (!loaded) return;
    const glow = alertNow.current ? FIGURE.alertGlow : 0;
    for (const material of loaded.materials) {
      if (material.emissiveIntensity === glow) continue;
      material.setValues({ emissive: alertNow.current ? ALERT : BLACK, emissiveIntensity: glow });
    }
    const { speed, airborne } = motion.current;
    const moving = airborne ? 0 : speed;
    // 빠르기로 클립의 몫을 정함: Idle → Walk → Run
    const walkOn = clamp01((moving - FIGURE.walkFrom) / FIGURE.walkFrom);
    const runShare = clamp01((moving - FIGURE.runFrom) / (FIGURE.runFull - FIGURE.runFrom));
    loaded.idle?.setEffectiveWeight(1 - walkOn);
    loaded.walk?.setEffectiveWeight(walkOn * (1 - runShare));
    loaded.run?.setEffectiveWeight(walkOn * runShare);
    // 발이 미끄러지지 않게 timeScale = 빠르기 / 클립의 제 빠르기(Walk 1.0m/s, Run 3.2m/s)
    loaded.walk?.setEffectiveTimeScale(Math.max(0.5, moving / 1));
    loaded.run?.setEffectiveTimeScale(Math.max(0.5, moving / 3.2));
    // 동작 줄이기: 클립의 시간이 흐르지 않음(첫 자세로 섬)
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    loaded.mixer.update(reduced ? 0 : Math.min(delta, 0.1));
  });

  if (!scene) return <Character color={alert ? NPC.color.alert : NPC.color.calm} accent={alert ? NPC.color.alertAccent : NPC.color.accent} motion={motion} />;
  return <primitive object={scene} scale={FIGURE.scale} dispose={null} />;
}
