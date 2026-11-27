// Phase 15a: 사람·NPC·봇과 캐릭터의 부딪힘, 걷는 사람이 캐릭터를 비켜 가는 옆걸음. three.js·DOM에 기대지 않아 node --test로 검증합니다.
// 걷기 충돌체(lib/character의 Collider)는 밟고 설 수 있는 단단한 것이라, 매 프레임 움직이는 원기둥은 따로 둡니다(머리 위에 서지 않음).
// 값은 config/escape.ts의 BUMP입니다.

import { BUMP } from "../config/escape.ts";
import { smooth } from "./quat.ts";

/** 움직이는 원기둥 하나(그린 자리). soft면 막지 않고 밀기만 함(봇) */
export interface Mover {
  x: number;
  z: number;
  radius: number;
  yMin: number;
  yMax: number;
  soft: boolean;
}

/**
 * 한 프레임의 이동(prev → next) 뒤 움직이는 원기둥과의 겹침을 풂. 돌려주는 것은 고친 (x, z)입니다.
 * - 단단한 것(soft = false): 캐릭터가 걸어 들어가 프레임 처음보다 더 겹치게 된 만큼은 되돌림(막힘). 처음부터 겹쳐 있던 몫(상대가 걸어 들어옴)은
 *   hardPush × dt씩만 밀어내 순간 이동하지 않음.
 * - 무른 것(soft = true): 막지 않고 겹친 몫을 모은 밀기를 한 프레임에 softPush × dt까지만 씀(여럿이 몰려도 합이 그 위로 가지 않음).
 *   캐릭터가 걷는 빠르기가 더 빨라 언제든 뚫고 나감.
 * 바깥으로 걸어 나가는 움직임은 어느 쪽도 막지 않고, 프레임 처음에 단단한 것 둘 이상과 pressed(m) 넘게 겹쳐 있으면(사방에서 밀려 들어옴)
 * 그 프레임은 모두 무르게 다뤄 사이로 빠져나가므로 둘러싸여도 갇히지 않습니다. 세로로 몸(발 ~ 발 + height)과 겹치는 것만 봅니다.
 */
export function resolveMovers(
  prev: { x: number; z: number },
  next: { x: number; y: number; z: number },
  movers: readonly Mover[],
  body: { radius: number; height: number },
  dt: number,
  config = BUMP,
): { x: number; z: number } {
  let x = next.x;
  let z = next.z;
  // 프레임 처음에 이미 둘 이상의 단단한 것과 겹쳐 있으면(사방에서 밀려 들어옴) 이번 프레임은 모두 무르게: 사이로 빠져나갈 수 있게
  let pressed = 0;
  for (const m of movers) {
    if (m.soft || m.yMax <= next.y || m.yMin >= next.y + body.height) continue;
    if (m.radius + body.radius - Math.hypot(prev.x - m.x, prev.z - m.z) > config.pressed) pressed++;
  }
  const allSoft = pressed >= 2;
  let softX = 0;
  let softZ = 0;
  for (const m of movers) {
    const soft = m.soft || allSoft;
    if (m.yMax <= next.y || m.yMin >= next.y + body.height) continue;
    const reach = m.radius + body.radius;
    let dx = x - m.x;
    let dz = z - m.z;
    let d = Math.hypot(dx, dz);
    if (d >= reach) continue;
    if (d < 1e-6) {
      // 한가운데: 프레임 처음 자리 쪽(없으면 +X)으로
      dx = prev.x - m.x;
      dz = prev.z - m.z;
      const p = Math.hypot(dx, dz);
      if (p < 1e-6) [dx, dz] = [1, 0];
      else [dx, dz] = [dx / p, dz / p];
      d = 0;
    } else {
      dx /= d;
      dz /= d;
    }
    let depth = reach - d;
    if (!soft) {
      // 캐릭터 제 걸음으로 더 겹친 몫은 바로 되돌림
      const before = Math.max(0, reach - Math.hypot(prev.x - m.x, prev.z - m.z));
      if (depth > before) {
        x += dx * (depth - before);
        z += dz * (depth - before);
        depth = before;
      }
    }
    if (soft) {
      // 무른 밀기는 모아서 한 번에(여럿이 한쪽에 몰려도 합이 softPush를 넘지 않게)
      softX += dx * depth;
      softZ += dz * depth;
      continue;
    }
    const push = Math.min(depth, config.hardPush * dt);
    x += dx * push;
    z += dz * push;
  }
  const soft = Math.hypot(softX, softZ);
  if (soft > 1e-9) {
    const k = Math.min(soft, config.softPush * dt) / soft;
    x += softX * k;
    z += softZ * k;
  }
  return { x, z };
}

/**
 * 옆걸음(그리기만): 길 위의 계획된 자리 planned에서 길 방향 dir(길이 1)로 가는 사람이 캐릭터 player 곁을 지날 때 그리는 자리를 옆으로 비킬 양(dx, dz).
 * 캐릭터가 길에서 옆으로 clear 안에 있고 길 방향으로 앞 ahead·뒤 behind 안이면, 캐릭터의 반대쪽으로 (clear − 옆 거리)만큼(앞뒤 끝에서 0으로 부드럽게).
 * 계획(자리·시각)은 바꾸지 않으므로 되감기에 그대로이고, 그리는 쪽이 이 값을 부드럽게 따라갑니다(캐릭터가 길 위를 가로지를 때 쪽이 바뀌는 것도).
 */
export function sidestep(
  planned: { x: number; z: number },
  player: { x: number; z: number },
  dir: { x: number; z: number },
  config = BUMP.sidestep,
): { dx: number; dz: number } {
  const rx = player.x - planned.x;
  const rz = player.z - planned.z;
  const along = rx * dir.x + rz * dir.z;
  // 길의 왼쪽(dir을 왼쪽으로 90° 돌린 것: (dir.z, −dir.x)는 오른쪽)
  const px = -dir.z;
  const pz = dir.x;
  const lateral = rx * px + rz * pz;
  if (Math.abs(lateral) >= config.clear) return { dx: 0, dz: 0 };
  const window = along >= 0 ? config.ahead : config.behind;
  if (Math.abs(along) >= window) return { dx: 0, dz: 0 };
  const weight = smooth(1 - Math.abs(along) / window);
  // 캐릭터가 왼쪽이면 오른쪽으로(정확히 길 위면 오른쪽)
  const side = lateral > 0 ? -1 : 1;
  const amount = side * (config.clear - Math.abs(lateral)) * weight;
  return { dx: px * amount, dz: pz * amount };
}

/** 캐릭터 둘레 near 안의 것만(비용) */
export function moversNear(list: readonly Mover[], x: number, z: number, near: number = BUMP.near): Mover[] {
  return list.filter((m) => Math.hypot(m.x - x, m.z - z) <= near + m.radius);
}
