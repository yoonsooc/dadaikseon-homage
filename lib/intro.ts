// 시작 연출(인트로)의 경로와, 인트로 동안의 입력 처리. three.js·DOM에 기대지 않는 순수 계산이라 node --test로 검증합니다.
// 단계: 불러오는 중(boot) → 인트로(intro) → 조작 가능(ready). 인트로를 하지 않으면 boot에서 바로 ready로 갑니다.

import { HALL } from "../config/hall.ts";
import { FOLLOW_CAMERA, INTRO } from "../config/world.ts";
import { followRig, type Point3 } from "./camera.ts";

export type IntroStage = "boot" | "intro" | "ready";

export interface IntroContext {
  pathname: string;
  search: string;
  /** prefers-reduced-motion: reduce */
  reducedMotion: boolean;
}

/**
 * 이 접속에서 인트로를 재생할지. 메인(`/`)으로 들어왔을 때만 재생합니다.
 * 다른 주소(404 등)에서는 재생하지 않고, `?full=pose`는 Full 대체 방식을 강제하는 검증용,
 * `?intro=off`는 인트로를 끄는 검증용 인자입니다. 동작 줄이기 설정이면 비행 없이 시작 자세에서 시작합니다.
 */
export function shouldPlayIntro({ pathname, search, reducedMotion }: IntroContext): boolean {
  if (reducedMotion) return false;
  const path = pathname.replace(/\/index\.html$/, "/").replace(/\/+$/, "");
  if (path !== "") return false;
  const query = new URLSearchParams(search);
  return query.get("intro") !== "off" && query.get("full") !== "pose";
}

/** 카메라가 있는 자리와 겨누는 점 */
export interface CameraAim {
  position: Point3;
  target: Point3;
}

/**
 * 인트로가 시작하는 자세: 타워 왼쪽 앞(INTRO.from)에 선 캐릭터를 끝까지 올려다본 추적 카메라 자세입니다.
 * 캐릭터가 타워에서 왼쪽으로 비낀 방향을 보므로, 카메라의 초점(캐릭터 위)이 타워 왼쪽에 놓입니다.
 * distance는 추적 카메라의 거리(세로 화면에서는 늘어난 값)입니다. 시야를 막는 물체는 없다고 봅니다.
 */
export function introStart(distance: number, from: typeof INTRO.from = INTRO.from): CameraAim {
  const rig = followRig({ x: from.x, y: 0, z: from.z }, { yaw: from.yaw, pitch: from.pitch }, distance);
  return { position: rig.position, target: rig.target };
}

/** 인트로가 끝나는 자세: 시작 자리(원작 홀 안, HALL.spawn)의 추적 카메라. 실제 비행은 매 프레임의 추적 자세를 끝으로 쓰고, 이 값은 검증에 씁니다. */
export function introEnd(distance: number): CameraAim {
  const rig = followRig(
    { x: HALL.spawn.x, y: 0, z: HALL.spawn.z },
    { yaw: HALL.spawn.yaw, pitch: FOLLOW_CAMERA.pitch },
    distance,
  );
  return { position: rig.position, target: rig.target };
}

function bezier(a: number, b: number, c: number, d: number, t: number): number {
  const u = 1 - t;
  return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * 진행률 t(0~1, 이징을 거친 값)의 카메라 자세. 축마다 따로 3차 베지어로 옮기며, 세 축 모두 한쪽으로만 움직입니다.
 * - 높이(y): 제어점을 모두 끝 높이에 두어 처음에 빨리, 끝에 천천히 다가갑니다. 시작·끝 높이 사이를 벗어나지 않으므로
 *   위로 솟았다가 내려오는 구간이 없습니다(시작 구도는 바닥 가까이 0.33m, 끝은 약 2.44m).
 * - 앞뒤(z): 양 끝에서 천천히, 가운데에서 빠르게 물러납니다.
 * - 좌우(x): 시작의 x(타워 왼쪽)를 오래 지키다가 마지막에 끝의 x로 들어옵니다. 그래서 시작 지점 앞의 필드 TV 사이 틈
 *   (정면 FLD_01과 왼쪽 앞 FLD_02 사이)을 지나고, 시작 지점에 선 캐릭터의 왼쪽 옆을 지나 그 뒤로 들어갑니다.
 *   직선으로 옮기면 정면 필드 TV FLD_01(z 30.4)을 뚫습니다.
 * 겨누는 점은 시작의 겨눈 점(타워 왼쪽 위)에서 끝의 겨눈 점(캐릭터 앞)으로 옮겨 가, 올려다보던 시선이 곧바로 내려옵니다
 * (직선으로 옮기면 처음에 겨누는 점이 카메라보다 빨리 다가와 시선이 잠깐 더 올라갑니다).
 */
export function introPose(t: number, from: CameraAim, to: CameraAim): CameraAim {
  const k = Math.min(1, Math.max(0, t));
  const a = from.position;
  const b = to.position;
  return {
    position: {
      x: bezier(a.x, a.x, a.x, b.x, k),
      y: bezier(a.y, b.y, b.y, b.y, k),
      z: bezier(a.z, a.z, b.z, b.z, k),
    },
    // 겨누는 점의 수평 자리는 카메라와 같은 곡선으로 옮겨 카메라와의 수평 거리를 거의 그대로(약 6.5m) 두고,
    // 높이만 처음부터 고르게 내립니다. 그래서 시선의 고도각이 처음부터 끝까지 내려가기만 합니다.
    target: {
      x: bezier(from.target.x, from.target.x, from.target.x, to.target.x, k),
      y: lerp(from.target.y, to.target.y, k),
      z: bezier(from.target.z, from.target.z, to.target.z, to.target.z, k),
    },
  };
}

/** 입력 하나를 어떻게 다룰지: 그대로 보냄(pass), 삼킴(swallow), 삼키고 인트로를 건너뜀(skip) */
export type GateVerdict = "pass" | "swallow" | "skip";

/** 건너뛰기에 쓴 포인터를 뗀 뒤 이 시간(ms) 안에 오는 click은 같은 누름의 click으로 보고 삼킵니다. */
export const CLICK_ECHO_MS = 500;

/**
 * 인트로 동안의 입력 문지기. 페이지는 window의 캡처 단계에서 모든 키·포인터 입력을 먼저 여기에 묻습니다.
 * - 인트로 중: 처음 누른 키·포인터는 인트로를 건너뛰고(skip), 그 입력은 조작으로 가지 않습니다.
 * - 건너뛸 때 누른 키를 계속 누르고 있으면 반복 keydown이 오는데, 그 키를 뗄 때까지 삼켜 캐릭터가 움직이지 않게 합니다.
 *   불러오는 동안 누르고 있던 키도 같습니다(불러오는 동안에는 키를 막지 않습니다. 페이지 스크롤은 그동안 잠겨 있습니다, components/ui/EraScroll).
 * - 건너뛸 때 누른 포인터의 pointerup과 그 뒤의 click도 삼켜, TV 클릭 줌인이 되지 않게 합니다.
 */
export class IntroInputGate {
  private keys = new Set<string>();
  private pointers = new Set<number>();
  private clickUntil = -Infinity;

  keyDown(code: string, repeat: boolean, stage: IntroStage): GateVerdict {
    if (stage === "intro") {
      this.keys.add(code);
      return repeat ? "swallow" : "skip";
    }
    if (stage === "boot") {
      this.keys.add(code);
      return "pass";
    }
    if (this.keys.has(code)) {
      if (repeat) return "swallow";
      this.keys.delete(code); // 다시 누른 것: 이제부터는 조작입니다
    }
    return "pass";
  }

  keyUp(code: string): GateVerdict {
    this.keys.delete(code);
    return "pass";
  }

  pointerDown(id: number, stage: IntroStage): GateVerdict {
    if (stage !== "intro") return "pass";
    this.pointers.add(id);
    return "skip";
  }

  pointerUp(id: number, now: number): GateVerdict {
    if (!this.pointers.delete(id)) return "pass";
    this.clickUntil = now + CLICK_ECHO_MS;
    return "swallow";
  }

  click(now: number): GateVerdict {
    if (now > this.clickUntil) return "pass";
    this.clickUntil = -Infinity;
    return "swallow";
  }

  /** 창이 포커스를 잃었을 때: 창 밖에서 뗀 포인터는 pointerup이 오지 않을 수 있어 포인터 기억만 비웁니다. */
  releasePointers(): void {
    this.pointers.clear();
    this.clickUntil = -Infinity;
  }

  /** 모든 기억을 비웁니다. */
  reset(): void {
    this.keys.clear();
    this.pointers.clear();
    this.clickUntil = -Infinity;
  }
}
