// 캐릭터 발밑 그림자(Phase 17f). 그림자를 놓을 땅의 높이와 떠 있는 높이에 따른 크기·짙기. 순수 계산이라 node --test로 검증합니다.
// 전에는 "마지막으로 디딘 높이"에 두어, 높은 곳에서 떨어지면 내려앉을 때까지 그림자가 떠나온 턱 높이에 떠 있었습니다.
import { SHADOW_BLOB } from "../config/world.ts";
import { separation, type Collider, type WalkArea } from "./character.ts";

/**
 * (x, z)에 선 반지름 radius의 몸 바로 아래의 가장 높은 설 면(m): 캐릭터 이동(lib/character의 stepCharacter)과 같은 규칙으로,
 * 윗면이 발 높이(feet + probe) 아래인 충돌체 중 몸의 발자국과 겹치는 것과 걷는 영역의 해석식 바닥(area.floor) 가운데 가장 높은 것. 없으면 0(땅).
 * 받침의 단·탑의 턱·디딤돌·쓰러진 TV·무너진 더미가 모두 충돌체라 그대로 들어옵니다.
 */
export function groundBelow(
  colliders: readonly Collider[],
  area: WalkArea | number,
  x: number,
  z: number,
  feet: number,
  radius: number,
  probe = SHADOW_BLOB.probe,
): number {
  const top = feet + probe;
  let ground = 0;
  for (const collider of colliders) {
    if (collider.yMax <= ground || collider.yMax > top) continue;
    if (separation(collider, x, z, radius)) ground = collider.yMax;
  }
  const floor = typeof area === "object" && area.floor ? area.floor(x, z, top) : -Infinity;
  return Math.max(ground, floor);
}

/** 땅에서 height(m) 떠 있을 때 그림자의 크기 배율과 짙기(0~1 × opacity) */
export function shadowBlob(height: number, config: { opacity: number; shrink: number; minScale: number; fade: number } = SHADOW_BLOB): { scale: number; opacity: number } {
  const h = Math.max(0, height);
  const scale = Math.max(config.minScale, 1 / (1 + h * config.shrink));
  const opacity = config.opacity * Math.max(0, 1 - h / config.fade);
  return { scale, opacity };
}
