import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { MathUtils, type Group } from "three";
import { NPC } from "@/config/npc";
import { CHARACTER, INTERACTION } from "@/config/world";
import { INITIAL_NPC_STATE, stepNpc } from "@/lib/npc";
import { selectMode, useGridStore } from "@/lib/store";
import { findTv } from "@/lib/tvs";
import { Character, type CharacterMotion } from "./Character";
import { npcSpot, sidePoint } from "./field";
import { playerBody } from "./playerBody";

interface NpcProps {
  /** 사용자를 멈출 때: 줌인·Full을 풀고 글 패널도 닫습니다. 라우터가 필요해 캔버스 밖에서 받습니다. */
  onStopUser: () => void;
}

/** 제자리에 있을 때 사용자가 이 거리 안으로 오면 그쪽으로 몸을 돌립니다(m). */
const TURN_RANGE = 5;
const MARK_COLOR = "#fde047";
const BUBBLE_COLOR = "#f8fafc";
const INK_COLOR = "#18181b";

/**
 * 숨어 있는 NPC("숨은 나"). 사용자의 캐릭터와 같은 모형을 다른 색으로 씁니다.
 *
 * 무엇을 할지는 lib/npc.ts의 상태 기계가 정하고, 여기서는 (1) 그 판단을 주기적으로 돌려 결과를 실행하고
 * (2) 스토어에 적힌 모습(경고 여부, 서 있는 곳)을 그립니다. 충돌체는 없습니다. 워프로 옮겨 다니므로
 * 충돌체가 있으면 사용자가 서 있는 자리에 겹쳐 나타났을 때 사용자를 밀어내거나 가두게 됩니다.
 */
export function Npc({ onStopUser }: NpcProps) {
  const figure = useRef<Group>(null);
  const marks = useRef<Group>(null);
  const motion = useRef<CharacterMotion>({ speed: 0, airborne: false });
  /** 서 있는 자리. 워프할 때만 바뀝니다. */
  const pose = useRef({ ...NPC.home });
  const stopUser = useRef(onStopUser);
  const alert = useGridStore((state) => state.npc.alert);
  const at = useGridStore((state) => state.npc.at);
  const talking = useGridStore((state) => state.npcTalking);

  useEffect(() => {
    stopUser.current = onStopUser;
  }, [onStopUser]);

  // 행동: 상태 기계를 타이머로 돌립니다. Full 모드에서는 렌더 루프(useFrame)가 멈추는데,
  // 그때에도 사용자를 멈출 수 있어야 하므로 프레임에 묶지 않습니다.
  useEffect(() => {
    let brain = INITIAL_NPC_STATE;
    const timer = window.setInterval(() => {
      const state = useGridStore.getState();
      const step = stepNpc(brain, {
        now: performance.now(),
        over: state.load.over,
        score: state.load.score,
        mode: selectMode(state),
        focusedId: state.focusedId,
        streamSince: state.streamSince,
      });
      if (step.state === brain) return;
      brain = step.state;
      for (const effect of step.effects) {
        if (effect.kind === "powerOff") {
          state.powerOff(effect.tvId);
        } else {
          state.lockTv(effect.lockMs);
          stopUser.current();
        }
      }
      state.setNpc({ alert: brain.phase !== "idle", at: brain.at });
    }, NPC.tickMs);
    return () => window.clearInterval(timer);
  }, []);

  // 워프: 자리를 바로 옮기고, 작아졌다가 커지며 나타나게 해 "옮겨 왔다"는 것이 보이게 합니다.
  useEffect(() => {
    const tv = findTv(at);
    const next = tv ? sidePoint(tv, NPC.sideStep) : NPC.home;
    Object.assign(pose.current, next);
    Object.assign(npcSpot, { x: next.x, y: next.y + INTERACTION.eyeHeight, z: next.z });
    const body = figure.current;
    if (body) {
      body.rotation.y = next.yaw;
      body.scale.setScalar(0.001);
    }
  }, [at]);

  useFrame(({ camera }, delta) => {
    const { x, y, z, yaw } = pose.current;
    const body = figure.current;
    if (body) {
      body.position.set(x, y, z);
      // 제자리에서는 가까이 온 사용자 쪽으로 몸을 돌립니다. TV 옆에서는 그 TV를 봅니다.
      const dx = playerBody.x - x;
      const dz = playerBody.z - z;
      const facing = at === null && Math.hypot(dx, dz) < TURN_RANGE ? Math.atan2(dx, dz) : yaw;
      const turn = Math.atan2(Math.sin(facing - body.rotation.y), Math.cos(facing - body.rotation.y));
      body.rotation.y += turn * (1 - Math.exp(-6 * delta));
      if (body.scale.x !== 1) {
        // 동작 줄이기 설정에서는 커지는 과정 없이 바로 나타납니다.
        const instant = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const next = instant ? 1 : MathUtils.damp(body.scale.x, 1, 10, delta);
        body.scale.setScalar(next > 0.995 ? 1 : next);
      }
    }
    // 머리 위 표식은 어느 쪽에서 봐도 읽히게 카메라를 마주 보게 돌립니다.
    const signs = marks.current;
    if (signs) {
      signs.position.set(x, y + CHARACTER.height, z);
      signs.quaternion.copy(camera.quaternion);
    }
  });

  return (
    <>
      <group ref={figure}>
        <Character
          color={alert ? NPC.color.alert : NPC.color.calm}
          accent={alert ? NPC.color.alertAccent : NPC.color.accent}
          motion={motion}
        />
        <mesh rotation-x={-Math.PI / 2} position-y={0.012}>
          <circleGeometry args={[CHARACTER.radius * 1.25, 24]} />
          <meshBasicMaterial color="#000000" transparent opacity={0.32} depthWrite={false} />
        </mesh>
      </group>
      {/* 머리 위 표식. 기본 도형과 내장 재질(meshBasicMaterial)만 써서 WebGPU와 WebGL2에서 똑같이 그려집니다. */}
      <group ref={marks}>
        {/* 경고: 느낌표(막대와 점) */}
        <group visible={alert} position={[0, 0.38, 0]}>
          <mesh position={[0, 0.08, 0]}>
            <boxGeometry args={[0.09, 0.26, 0.09]} />
            <meshBasicMaterial color={MARK_COLOR} toneMapped={false} />
          </mesh>
          <mesh position={[0, -0.14, 0]}>
            <boxGeometry args={[0.09, 0.09, 0.09]} />
            <meshBasicMaterial color={MARK_COLOR} toneMapped={false} />
          </mesh>
        </group>
        {/* 대답: 말풍선(흰 판과 꼬리) 안에 점 세 개 */}
        <group visible={talking} position={[0.38, 0.36, 0]}>
          <mesh>
            <planeGeometry args={[0.5, 0.26]} />
            <meshBasicMaterial color={BUBBLE_COLOR} toneMapped={false} />
          </mesh>
          <mesh position={[-0.15, -0.14, 0]} rotation-z={-Math.PI / 2}>
            <circleGeometry args={[0.07, 3]} />
            <meshBasicMaterial color={BUBBLE_COLOR} toneMapped={false} />
          </mesh>
          {[-0.12, 0, 0.12].map((offset) => (
            <mesh key={offset} position={[offset, 0, 0.004]}>
              <circleGeometry args={[0.03, 16]} />
              <meshBasicMaterial color={INK_COLOR} toneMapped={false} />
            </mesh>
          ))}
        </group>
      </group>
    </>
  );
}
