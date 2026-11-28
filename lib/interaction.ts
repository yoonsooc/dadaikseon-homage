// C 키로 조작할 대상을 고릅니다. 순수 계산이라 node --test로 검증합니다.

export interface Interactable {
  id: string;
  /** 화면 앞면 중심을 바닥에 내린 점 */
  x: number;
  z: number;
  /** 화면 중심의 높이. 없으면 높이를 따지지 않습니다. */
  y?: number;
  /** 화면이 바라보는 방향(바닥 평면, 단위 벡터) */
  normalX: number;
  normalZ: number;
  /** 어느 쪽에서든 고를 수 있는 대상(NPC). 화면처럼 "앞"이 따로 없어 앞쪽 판정을 건너뜁니다. */
  anySide?: boolean;
  /**
   * 말 걸기 대상(GUIDE, Phase 17a): 거리·높이·바라봄 판정을 통과하면 더 가까운 TV가 있어도 이것을 고릅니다.
   * GUIDE는 TV 옆으로 찾아와 서므로(줌인 옆자리·앞장서기) 거리로만 겨루면 바로 옆의 TV에 C를 빼앗깁니다.
   */
  priority?: boolean;
}

export interface InteractionTuning {
  range: number;
  frontCos: number;
  facingCos: number;
  /** 캐릭터 발에서 눈까지의 높이 */
  eyeHeight?: number;
  /** 화면 중심이 눈높이에서 이보다 멀리 떨어져 있으면 고르지 않습니다. */
  verticalReach?: number;
}

/**
 * 캐릭터가 화면 앞쪽 가까이에서 화면 쪽을 보고 있는 대상 중 가장 가까운 것.
 * 뒤나 옆에 서 있거나 등을 돌리고 있으면 고르지 않습니다.
 *
 * 타워처럼 같은 자리에 화면이 위아래로 쌓여 있으면 눈높이에 가장 가까운 줄을 고릅니다
 * (가까운 정도를 높이 차이까지 넣은 3차원 거리로 비교합니다).
 * 말 걸기 대상(priority, GUIDE)이 판정을 통과하면 거리와 상관없이 그것이 먼저입니다(Phase 17a).
 */
export function pickInteractable(
  player: { x: number; z: number; yaw: number; y?: number },
  items: readonly Interactable[],
  tuning: InteractionTuning,
): string | null {
  const facingX = Math.sin(player.yaw);
  const facingZ = Math.cos(player.yaw);
  const eye = (player.y ?? 0) + (tuning.eyeHeight ?? 0);
  const verticalReach = tuning.verticalReach ?? Infinity;
  let best: string | null = null;
  let bestDistance = Infinity;
  let first: string | null = null;
  let firstDistance = Infinity;

  for (const item of items) {
    const dx = player.x - item.x;
    const dz = player.z - item.z;
    const flat = Math.hypot(dx, dz);
    if (flat > tuning.range) continue;
    const dy = item.y === undefined ? 0 : item.y - eye;
    if (Math.abs(dy) > verticalReach) continue;
    const distance = Math.hypot(flat, dy);
    if (distance >= (item.priority ? firstDistance : bestDistance)) continue;
    if (flat > 1e-6) {
      if (!item.anySide && (dx * item.normalX + dz * item.normalZ) / flat < tuning.frontCos) continue;
      if (-(dx * facingX + dz * facingZ) / flat < tuning.facingCos) continue;
    }
    if (item.priority) {
      first = item.id;
      firstDistance = distance;
    } else {
      best = item.id;
      bestDistance = distance;
    }
  }
  return first ?? best;
}

/**
 * 고른 대상을 C 키의 대상(nearby)과 "앞에 있지만 조작할 수 없는 것"(blocked)으로 나눕니다.
 * 고장 난 TV 앞에 서면 C의 대상은 없고(옆이나 위의 TV로 넘어가지도 않습니다), 안내에만 그 TV가 나옵니다.
 */
export function splitTarget(
  picked: string | null,
  isInert: (id: string) => boolean,
): { nearby: string | null; blocked: string | null } {
  if (picked !== null && isInert(picked)) return { nearby: null, blocked: picked };
  return { nearby: picked, blocked: null };
}
