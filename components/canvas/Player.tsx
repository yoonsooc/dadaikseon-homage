import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { MathUtils, type Group, type Mesh } from "three";
import { CHARACTER, FOLLOW_CAMERA, INTERACTION } from "@/config/world";
import { turnView } from "@/lib/camera";
import { MAX_FRAME, advanceCharacter } from "@/lib/character";
import { attachKeyboard, consume, readLook, readMove, resetInput } from "@/lib/input";
import { pickInteractable, splitTarget } from "@/lib/interaction";
import { NPC_ID } from "@/lib/npc";
import { isBroken } from "@/lib/screens";
import { canControl, useGridStore } from "@/lib/store";
import { findTv, type TvUnit } from "@/lib/tvs";
import { Character, type CharacterMotion } from "./Character";
import { activeWorld } from "./activeWorld";
import { standPoint } from "./field";
import { followView, playerBody } from "./playerBody";

/** 나눈 스텝이 하나씩 가져가는 점프 입력(키보드의 Space와 터치의 점프 버튼이 같은 대기열에 넣습니다) */
const takeJump = () => consume("jump");
/** 인트로가 끝나기 전(조작 잠금)의 입력: 움직이지 않고 점프도 없습니다. */
const STILL = { right: 0, forward: 0, run: false };
const noJump = () => false;

interface PlayerProps {
  /** TV 앞에서 C(터치에서는 상호작용 버튼)를 눌렀을 때 */
  onInteract: (tv: TvUnit) => void;
}

/** 사용자가 조작하는 캐릭터. 입력을 읽어 충돌 계산을 돌리고 그 결과를 모형에 옮깁니다. */
export function Player({ onInteract }: PlayerProps) {
  const figure = useRef<Group>(null);
  const shadow = useRef<Mesh>(null);
  const motion = useRef<CharacterMotion>({ speed: 0, airborne: false });
  /** 마지막으로 발을 디딘 높이. 그림자를 그 높이에 둡니다. */
  const footing = useRef(0);
  const focusedId = useGridStore((state) => state.focusedId);
  const setNearby = useGridStore((state) => state.setNearby);
  const setBlocked = useGridStore((state) => state.setBlocked);
  const controllable = useGridStore(canControl);

  // 키는 걷는 동안, 그리고 인트로가 끝난 뒤(ready)에만 받습니다. 불러오는 동안과 인트로 중의 키는 기록하지 않으므로
  // 끝나는 순간 쌓인 입력이 한꺼번에 들어가지 않습니다.
  useEffect(
    () =>
      attachKeyboard(() => {
        const state = useGridStore.getState();
        return state.focusedId === null && canControl(state);
      }),
    [],
  );
  // 조작이 풀리는 순간(인트로 끝, 미래 전환 연출 끝) 남은 입력(조이스틱 등)을 한 번 더 비웁니다.
  useEffect(() => {
    if (controllable) resetInput();
  }, [controllable]);

  // 줌인 대상이 정해지면 캐릭터를 그 화면 앞에 세워 둡니다. C로 고른 경우뿐 아니라 메뉴·주소·클릭으로
  // 멀리서 고른 경우에도, 줌인을 풀었을 때 캐릭터가 그 TV 앞에 서서 화면을 보고 있게 됩니다.
  // 타워 위쪽 단의 TV라면 서는 자리는 그 아래 단의 턱 위입니다.
  // 시점의 높낮이도 시작 값(수평에 가까운 시선)으로 되돌려, 줌인을 풀면 접속했을 때와 같은 시선으로 섭니다.
  useEffect(() => {
    resetInput();
    const tv = findTv(focusedId);
    if (!tv) return;
    const stand = standPoint(tv);
    Object.assign(playerBody, { ...stand, vx: 0, vy: 0, vz: 0, grounded: true, jumpsUsed: 0 });
    followView.yaw = stand.yaw;
    followView.pitch = FOLLOW_CAMERA.pitch;
    setNearby(null);
    setBlocked(null);
  }, [focusedId, setNearby, setBlocked]);

  // 카메라(우선순위 0)가 같은 프레임의 위치를 읽도록 먼저 실행합니다. 음수 우선순위는 자동 렌더를 끄지 않습니다.
  useFrame((_, delta) => {
    const walking = focusedId === null;

    if (walking) {
      // 인트로가 끝나기 전과 미래 전환 연출 중에는 몸의 물리(중력·충돌)만 돌리고 입력은 읽지 않습니다.
      const locked = !canControl(useGridStore.getState());
      // Q/E/R/F는 시점만 돌립니다. 이동 방향이 시점 기준이라 이동보다 먼저 적용하고,
      // 멈췄다 돌아온 긴 프레임에 시점이 한꺼번에 돌지 않게 시간을 자릅니다.
      if (!locked) Object.assign(followView, turnView(followView, readLook(), Math.min(delta, MAX_FRAME)));

      // 카메라가 보는 방향 기준의 입력을 월드 좌표로 옮깁니다. 정면 (sin, cos), 오른쪽 (-cos, sin).
      // A/D는 시점을 돌리지 않는 순수한 좌우 이동입니다.
      const move = locked ? STILL : readMove();
      const sin = Math.sin(followView.yaw);
      const cos = Math.cos(followView.yaw);
      const intent = {
        moveX: sin * move.forward - cos * move.right,
        moveZ: cos * move.forward + sin * move.right,
        run: move.run,
      };
      // 긴 프레임은 1/60초 스텝으로 나눠 돌리고, 그 사이 눌린 점프는 스텝마다 하나씩 차례로 적용합니다.
      // 충돌체와 걷는 영역은 지금 시기의 세계(원작 홀의 벽·경사로·탑, 또는 미래 세계)의 것입니다(activeWorld, EraWorld가 바꿈).
      Object.assign(
        playerBody,
        advanceCharacter(playerBody, intent, locked ? noJump : takeJump, activeWorld.colliders, CHARACTER, activeWorld.area, delta),
      );

      // 앞에 선 TV가 고장 난 화면이면 C의 대상은 없습니다. 그 TV는 안내(HUD)에 고장이라고 알리는 데만 씁니다.
      const store = useGridStore.getState();
      const { nearby, blocked } = splitTarget(pickInteractable(playerBody, activeWorld.targets, INTERACTION), (id) =>
        isBroken(store.screens[id]),
      );
      if (nearby !== store.nearbyId) setNearby(nearby);
      if (blocked !== store.blockedId) setBlocked(blocked);
      if (!locked && consume("interact") && nearby) {
        // NPC에게는 말을 걸고(TV 조작이 잠긴 동안에도 됩니다), TV는 줌인합니다.
        if (nearby === NPC_ID) {
          useGridStore.getState().talkToNpc();
        } else {
          const tv = findTv(nearby);
          if (tv) onInteract(tv);
        }
      }
    }

    motion.current.speed = walking ? Math.hypot(playerBody.vx, playerBody.vz) : 0;
    motion.current.airborne = !playerBody.grounded;
    if (playerBody.grounded) footing.current = playerBody.y;

    const body = figure.current;
    if (body) {
      body.position.set(playerBody.x, playerBody.y, playerBody.z);
      body.rotation.y = playerBody.yaw;
      // 줌인하면 화면 앞에 선 캐릭터가 시야를 가리므로 바로 숨기고, 돌아올 때는 커지며 나타납니다.
      body.scale.setScalar(walking ? MathUtils.damp(body.scale.x, 1, 8, delta) : 0.001);
      body.visible = body.scale.x > 0.02;
    }
    const blob = shadow.current;
    if (blob) {
      const height = Math.max(0, playerBody.y - footing.current);
      blob.position.set(playerBody.x, footing.current + 0.012, playerBody.z);
      blob.scale.setScalar(1 / (1 + height * 0.9));
      blob.visible = walking;
    }
  }, -1);

  return (
    <>
      <group ref={figure}>
        <Character color="#eceef2" accent="#ef4444" motion={motion} />
      </group>
      {/* 발밑 그림자. 그림자 맵 없이도 점프 높이와 착지 지점이 읽힙니다. */}
      <mesh ref={shadow} rotation-x={-Math.PI / 2}>
        <circleGeometry args={[CHARACTER.radius * 1.25, 24]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.32} depthWrite={false} />
      </mesh>
    </>
  );
}
