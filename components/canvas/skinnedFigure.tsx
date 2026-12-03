"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { AnimationMixer, LoopRepeat, Mesh, type AnimationAction, type Group, type MeshStandardMaterial, type Object3D } from "three";
import { LOCOMOTION } from "@/config/world";
import type { GuideGesture } from "@/config/guide";
import {
  GAIT_IDLE,
  STRIDE_CLIPS,
  advancePhase,
  angleDelta,
  gaitWeights,
  leanTarget,
  locomotionWeights,
  phaseRate,
  stepGait,
  strideTime,
  type GaitState,
} from "@/lib/locomotion";
import type { CharacterMotion } from "./Character";
import { loadRigidGlb } from "./models";
import { FACE_MATERIAL, faceGeometry } from "./faceParts";
import type { FaceLayout } from "@/config/face";

// 스키닝 사람 모형: Fable의 hero_skinned(사용자 캐릭터)와 guide_skinned(GUIDE). 뼈 22개의 SkinnedMesh 하나, 재질 하나(MeshStandardMaterial).
// 한 명씩이라 인스턴싱하지 않습니다(캐릭터와 GUIDE 둘뿐, 군중은 그대로 단단한 인스턴스).
// AnimationMixer는 자세를 섞어 쓰는 데만 쓰고 시각은 여기서 정합니다(모든 action의 timeScale 0, 매 프레임 action.time을 씀):
// - 걸음: lib/locomotion이 실제 수평 빠르기로 Idle·Walk·Run·Sprint의 몫을 정하고, 걸음 클립은 하나의 정규화 위상(timeScale = 빠르기 / 클립 빠르기로
//   가중 평균한 위상 빠르기)을 함께 써서 섞는 동안에도 왼발·오른발이 맞습니다.
// - Start·Stop·Land·Roll(한 번)과 Jump(공중 자세)는 stepGait가 짧게 섞습니다. Roll은 모형에 있을 때만(캐릭터) 높은 데서 떨어질 때 Land 대신.
// - 레버 당기기(캐릭터의 Pull): motion.pull의 몫만큼 다른 클립을 덮고 그 시각의 자세를 씀(시각·몫은 Player가 lib/escape의 pullPose로 정함).
// - 손짓(GUIDE만): gesture가 오면 Wave·Point·Beckon은 한 번, Talk는 talking인 동안 되풀이. 걷는 만큼 손짓의 몫을 줄입니다.
// - 기울기: 가속에 앞으로, 도는 데 안쪽으로 몇 도. 뿌리 묶음(발이 원점)을 기울입니다(gltf.scene을 감싼 group, Root 관절은 건드리지 않음).
// 동작 줄이기: 기울지 않고 Start·Stop·Land·Roll을 하지 않습니다(걸음·손짓·레버 클립은 그대로 돌되 짧은 덧붙임이 없음).
// three.js는 이름의 점을 지웁니다(Shoulder.L → ShoulderL). 여기서는 뼈 이름을 쓰지 않습니다.

export interface FigureGesture {
  name: GuideGesture;
  /** 시작 시각(performance.now() ms) */
  at: number;
  /** Talk처럼 되풀이하는 손짓이 이어지는 동안 true */
  talking: boolean;
}

const GESTURES: readonly GuideGesture[] = ["Wave", "Point", "Beckon", "Talk"];
/** 손짓의 앞뒤 섞기(s) */
const GESTURE_FADE = 0.2;
/** 이 빠르기(m/s)에서 손짓이 다 빠짐(걸으면서 손짓하면 다리가 멈춘 듯 보이므로) */
const GESTURE_WALK_OFF = 0.9;

interface Loaded {
  scene: Object3D;
  mixer: AnimationMixer;
  actions: Map<string, AnimationAction>;
  materials: MeshStandardMaterial[];
}

interface SkinnedFigureProps {
  url: string;
  motion: RefObject<CharacterMotion>;
  /** 받는 동안 그릴 모습 */
  fallback: ReactNode;
  /** 받지 못했을 때 그릴 모습(없으면 fallback). 대신 모형 GLB는 여기 두어 실패할 때만 받게 합니다(평소에는 받지 않음) */
  failed?: ReactNode;
  gesture?: RefObject<FigureGesture | null>;
  onMaterials?: (materials: MeshStandardMaterial[]) => void;
  /** 얼굴(선 눈·입)의 배치(config/face). 주면 Head 뼈의 자식으로 붙여 머리와 함께 움직입니다 */
  face?: FaceLayout;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** action의 시각을 정함(믹서는 timeScale 0이라 이 시각의 자세를 그대로 씀) */
function place(action: AnimationAction, time: number) {
  action.time = time;
}

export function SkinnedFigure({ url, motion, fallback, failed, gesture, onMaterials, face }: SkinnedFigureProps) {
  const gl = useThree((state) => state.gl);
  const handle = useRef<Loaded | null>(null);
  const [scene, setScene] = useState<Object3D | null>(null);
  const [broken, setBroken] = useState(false);
  const tilt = useRef<Group>(null);
  const onMaterialsRef = useRef(onMaterials);
  useEffect(() => {
    onMaterialsRef.current = onMaterials;
  }, [onMaterials]);
  /** 걸음의 상태: 한 번 클립·공중, 하나의 위상, Idle의 시각, 지난 빠르기·요(가속·도는 빠르기), 기울기 */
  const gait = useRef({ state: GAIT_IDLE as GaitState, phase: 0, idle: 0, speed: 0, yaw: null as number | null, accel: 0, turn: 0, pitch: 0, roll: 0 });

  useEffect(() => {
    let alive = true;
    loadRigidGlb(gl, url)
      .then(({ scene: loaded, animations }) => {
        if (!alive) return;
        const mixer = new AnimationMixer(loaded);
        const actions = new Map<string, AnimationAction>();
        for (const clip of animations) {
          const action = mixer.clipAction(clip);
          action.setLoop(LoopRepeat, Infinity);
          action.play();
          action.setEffectiveTimeScale(0);
          action.setEffectiveWeight(clip.name === "Idle" ? 1 : 0);
          actions.set(clip.name, action);
        }
        const materials: MeshStandardMaterial[] = [];
        loaded.traverse((object) => {
          const mesh = object as Mesh;
          if (!mesh.isMesh) return;
          mesh.castShadow = true;
          // 뼈가 움직이면 경계 구가 쉬는 자세와 달라 화면 끝에서 잘릴 수 있어 한 명뿐인 모형은 거르지 않음
          mesh.frustumCulled = false;
          mesh.raycast = () => undefined;
          const material = mesh.material as MeshStandardMaterial;
          if (!materials.includes(material)) materials.push(material);
        });
        // 얼굴: Head 뼈의 자식(얼굴 정점은 머리 뼈만 따라가므로 함께 움직임, assets-src/face-measure.mjs)
        const head = face ? loaded.getObjectByName("Head") : undefined;
        if (face && head) {
          const mark = new Mesh(faceGeometry(face), FACE_MATERIAL);
          mark.name = "Face";
          mark.frustumCulled = false;
          mark.raycast = () => undefined;
          head.add(mark);
        }
        handle.current = { scene: loaded, mixer, actions, materials };
        setScene(loaded);
      })
      .catch(() => {
        if (alive) setBroken(true);
      });
    return () => {
      alive = false;
    };
  }, [gl, url, face]);

  useFrame((_, delta) => {
    const loaded = handle.current;
    if (!loaded) return;
    onMaterialsRef.current?.(loaded.materials);
    const dt = Math.min(delta, 0.1);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const { speed, airborne, yaw, y, pull } = motion.current;
    const g = gait.current;
    g.state = stepGait(g.state, { speed, airborne, reduced, y, canRoll: loaded.actions.has("Roll") }, dt);
    const ground = airborne ? 0 : speed;
    const loco = locomotionWeights(ground);
    g.phase = advancePhase(g.phase, phaseRate(loco, ground), dt);
    g.idle = (g.idle + dt) % LOCOMOTION.clips.Idle[0];
    const weights: Record<string, number> = { ...gaitWeights(g.state, ground) };

    // 손짓(GUIDE): 몫 = 앞뒤 섞기 × 걷지 않는 몫. 나머지 클립은 (1 − 몫)
    const sign = gesture?.current ?? null;
    let gestureName: string | null = null;
    let gestureWeight = 0;
    let gestureTime = 0;
    if (sign && loaded.actions.has(sign.name)) {
      const length = loaded.actions.get(sign.name)!.getClip().duration;
      const elapsed = Math.max(0, (performance.now() - sign.at) / 1000);
      const loop = sign.name === "Talk";
      const live = loop ? sign.talking : elapsed < length;
      if (live) {
        gestureName = sign.name;
        gestureTime = loop ? elapsed % length : elapsed;
        const envelope = loop ? clamp01(elapsed / GESTURE_FADE) : clamp01(Math.min(elapsed, length - elapsed) / GESTURE_FADE);
        gestureWeight = envelope * clamp01(1 - ground / GESTURE_WALK_OFF) * (1 - g.state.air);
      }
    }
    // 레버 당기기(캐릭터): 몫만큼 다른 클립을 모두 덮음
    const pullWeight = pull && loaded.actions.has("Pull") ? clamp01(pull.weight) : 0;
    for (const [name, action] of loaded.actions) {
      let w = (weights[name] ?? 0) * (1 - gestureWeight);
      if (GESTURES.includes(name as GuideGesture)) w = name === gestureName ? gestureWeight : 0;
      w = name === "Pull" ? pullWeight : w * (1 - pullWeight);
      action.setEffectiveWeight(w);
      if (w <= 0) continue;
      if (name === "Idle") place(action, g.idle);
      else if ((STRIDE_CLIPS as readonly string[]).includes(name)) place(action, strideTime(name as (typeof STRIDE_CLIPS)[number], g.phase));
      else if (name === "Jump") place(action, g.state.airTime);
      else if (name === gestureName) place(action, gestureTime);
      else if (name === "Pull") place(action, Math.min(pull?.time ?? 0, action.getClip().duration - 1e-3));
      else if (name === g.state.oneShot) place(action, Math.min(g.state.oneShotTime, action.getClip().duration - 1e-3));
    }
    loaded.mixer.update(0);

    // 기울기: 가속(빠르기의 변화)과 도는 빠르기(요의 변화)를 조금 눅여 목표 각을 정하고 따라감
    const smooth = 1 - Math.exp(-12 * dt);
    const accel = dt > 0 ? (ground - g.speed) / dt : 0;
    const turn = yaw !== undefined && g.yaw !== null && dt > 0 ? angleDelta(g.yaw, yaw) / dt : 0;
    g.accel += (accel - g.accel) * smooth;
    g.turn += (turn - g.turn) * smooth;
    g.speed = ground;
    g.yaw = yaw ?? null;
    const target = leanTarget({ accel: g.accel, speed: ground, turnRate: g.turn, reduced: reduced || airborne });
    const follow = reduced ? 1 : 1 - Math.exp(-LOCOMOTION.lean.rate * dt);
    g.pitch += (target.pitch - g.pitch) * follow;
    g.roll += (target.roll - g.roll) * follow;
    const group = tilt.current;
    if (group) {
      group.rotation.x = g.pitch;
      group.rotation.z = g.roll;
    }
  });

  if (!scene) return <>{broken && failed !== undefined ? failed : fallback}</>;
  return (
    <group ref={tilt}>
      <primitive object={scene} dispose={null} />
    </group>
  );
}
