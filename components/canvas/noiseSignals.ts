import type { InstancedMesh, Texture } from "three";
import { NOISE, type NoiseLevel } from "@/config/noise";
import type { Crowd } from "@/lib/crowd";
import { noiseAt, type NoiseState } from "@/lib/noise";
import { TOWER_TVS } from "@/lib/tvs";

// 7b 노이즈·7c 질문의 매 프레임 값. Noise(우선순위 -1)가 진행률에서 상태를 구해 쓰고, 탑의 겹 그림(TowerNoise)·하늘(Sky)·필드 TV(CrtMonitor)·
// 조명과 안개(SceneRoot)·물리(NoisePhysics)가 읽습니다. React 상태가 아니라 모듈 객체라 다시 그리지 않습니다.

/** 휴대폰(굵은 포인터)은 수를 줄입니다(config/noise의 cap·pool). */
export const NOISE_LEVEL: NoiseLevel =
  typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches ? "phone" : "desktop";

export const noiseSignals = {
  /** 지금의 노이즈 상태(lib/noise의 noiseAt). 미래 세계가 아니거나 전환 연출 중이면 비활성 */
  state: noiseAt(0, NOISE_LEVEL) as NoiseState,
  /** 지난 프레임의 진행률(물리를 거는 "앞으로 작게 넘음"의 판정) */
  before: 0,
  /** 노이즈의 시계(초). 7c(질문)와 동작 줄이기에서는 멈춥니다(깜빡임·낙하·걸음이 한순간에 멈춤). */
  time: 0,
  /** 동작 줄이기 설정 */
  reduced: false,
  /** ② 필터 버블: 번지는 그림(캐릭터가 마지막으로 다가간 탑 화면의 그림)과 그 화면의 자리. 복제(③)도 같은 그림을 씁니다. */
  picture: null as Texture | null,
  source: null as [number, number, number] | null,
  /** 근원 화면의 탑 TV 번호(없으면 −1). 이 화면을 깨면 금이 더 멀리 번집니다(Phase 13c) */
  sourceIndex: -1,
  /**
   * ① 봇 무리(lib/crowd). 봇마다 번호가 고정이라 나중 Phase가 removeBot(crowd, id)로 하나씩 없애고, occupancy로 캐릭터 둘레의 점령을 잽니다.
   * 봇 모델이 오기 전에는 null입니다.
   */
  crowd: null as Crowd | null,
  /** 지금 캐릭터 둘레의 점령 비율(lib/crowd의 occupancy, 검증용) */
  occupancy: 0,
};

/**
 * 물리(NoisePhysics, Rapier)와 그리는 쪽(Noise)이 주고받는 자세. 몸마다 [x, y, z, qx, qy, qz, qw].
 * mode: 0 계산식 자세, 1 물리 몸이 있음(pose를 씀), 2 물리로 떨어져 쉰 자세(pose를 씀, 몸은 고정 충돌체로 바뀜).
 * want: 그리는 쪽이 "앞으로 작게 넘어 태어남"을 적음(물리가 이것만 몸으로 만듦). 큰 점프·?era=·동작 줄이기는 0.
 */
function poses(count: number) {
  return { pose: new Float32Array(count * 7), mode: new Uint8Array(count), want: new Uint8Array(count) };
}

export const noisePhysics = {
  ready: false,
  /** ① 스팸 블록(번호 = 블록 번호) */
  blocks: poses(NOISE.spam.cap[NOISE_LEVEL]),
  /** ③ 넘친 TV(번호 = 낙하 계획 번호) */
  falls: poses(NOISE.excess.falls[NOISE_LEVEL]),
  /** 블록의 계산식 자세: [x, y, z, yaw]와 태어났는지(그리는 쪽이 씀, 물리가 고정 충돌체를 만들 때 읽음) */
  blockRest: new Float32Array(NOISE.spam.cap[NOISE_LEVEL] * 4),
  blockLanded: new Uint8Array(NOISE.spam.cap[NOISE_LEVEL]),
  /** 탈출(Phase 17h): 탑의 단·턱에 얹혀 있던 블록이 무너진 뒤 내려앉는 가운데 높이(lib/escape의 perchDrops). 얹혀 있지 않으면 NaN. 물리가 그 블록의 고정 충돌체를 옮길 때 읽음 */
  blockPerch: new Float32Array(NOISE.spam.cap[NOISE_LEVEL]).fill(NaN),
  /** 지금 물리 몸이 있는 봇 수(검증용) */
  botBodies: 0,
  /** 탈출 결말의 무너지는 탑 TV(번호 = TOWER_TVS의 인덱스). 캐릭터에게 가까운 몇 대(want)만 몸으로 떨어지고, 쉬면 그 자세(mode 2)를 적음 */
  rubble: poses(TOWER_TVS.length),
};

/** 그릴 수를 정하고, 0이면 숨김(수가 0인 InstancedMesh도 WebGL2에서 드로 콜 하나로 세어짐) */
export function setInstances(mesh: InstancedMesh | null | undefined, count: number): void {
  if (!mesh) return;
  mesh.count = count;
  mesh.visible = count > 0;
}
