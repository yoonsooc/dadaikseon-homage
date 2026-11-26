import { CHASSIS_SIZE } from "@/config/monitors";
import { NOISE } from "@/config/noise";
import { NOISE_START, QUIET_START, fallPlans, replicaLayout, type ScreenSlot } from "@/lib/noise";
import { TOWER_TVS } from "@/lib/tvs";
import { NOISE_LEVEL } from "./noiseSignals";

// ③ 과잉의 계획(한 번만 만듦): 탑 TV가 바깥으로 복제되는 자리(lib/noise의 replicaLayout)와 넘친 TV의 낙하(fallPlans).
// 그리는 쪽(Noise)과 물리(NoisePhysics)가 함께 씁니다.

const REPLICA_CAP = NOISE.excess.replicas[NOISE_LEVEL];

/** 7b 안의 l → 진행률 */
export const toProgress = (l: number) => NOISE_START + l * (QUIET_START - NOISE_START);

export const SLOTS: ScreenSlot[] = TOWER_TVS.flatMap((tv) =>
  (tv.tower?.size ?? 1) === 1 && (tv.tower?.pushed ?? 0) === 0
    ? [{ position: tv.position, normal: [Math.sin(tv.rotation[1]), 0, Math.cos(tv.rotation[1])], yaw: tv.rotation[1], scale: tv.scale }]
    : [],
);
export const REPLICAS = replicaLayout(SLOTS, REPLICA_CAP, CHASSIS_SIZE[2]);
/** 복제 r이 생기는 l(replicaCount의 역) */
export function replicaBirth(r: number): number {
  const { start, full, curve } = NOISE.excess;
  return start + (full - start) * ((r + 0.5) / REPLICA_CAP) ** (1 / curve);
}
export const FALLS = fallPlans(REPLICAS, NOISE.excess.falls[NOISE_LEVEL], replicaBirth);
export const FALL_OF = new Map(FALLS.map((plan, k) => [plan.replica, k]));
