// GUIDE(안내 NPC)의 말과 차단기 가리키기. 순수 계산이라 node --test로 검증합니다.
// - guideTopic: 지금 상황(시기·부하·깨기·안테나·점령·탈출) → 대사 묶음(config/guide.ts의 GUIDE_LINES)
// - advanceTalk: C를 누를 때마다 그 묶음의 다음 줄(마지막 줄은 되풀이). 묶음마다 어디까지 말했는지 기억합니다.
// - markerShown·beamLevel·edgeArrow: GUIDE는 앞장서 걷지 않고 제자리에서 차단기를 가리킵니다. 그 뒤 차단기 위의 빛기둥과
//   화면 끝 화살표를 띄울지, 빛기둥의 밝기, 화면 밖 차단기를 가리키는 화살표의 자리·각입니다(예전의 앞장서는 길은 뺌).

import { GUIDE_BUBBLE, GUIDE_LINES, GUIDE_MARK, type GuideLine, type GuideTopic } from "../config/guide.ts";
import { NPC } from "../config/npc.ts";

export interface GuideContext {
  /** 미래 세계(7a 이상)인지, 7b 노이즈 중인지, 7c(조용해진 뒤)인지 */
  future: boolean;
  noise: boolean;
  quiet: boolean;
  escape: "idle" | "running" | "done";
  /** 부하 초과로 GUIDE가 파수꾼 노릇 중(머리 위 !) */
  sentinel: boolean;
  occupied: boolean;
  broke: boolean;
  /** 캐릭터가 꼭대기 차단기 앞(lib/escape의 atAntenna) */
  atAntenna: boolean;
}

/** 상황 → 대사 묶음. 앞의 것이 먼저입니다(탈출 > 파수꾼 > 점령 > 7c > 7b(안테나 > 깬 뒤 > 깨기 전) > 7a). 홀 시기는 null */
export function guideTopic(context: GuideContext): GuideTopic | null {
  if (context.escape === "running") return "escape";
  if (context.escape === "done") return "done";
  if (context.sentinel) return "sentinel";
  if (context.occupied) return "occupied";
  if (context.quiet) return "quiet";
  if (context.noise) {
    if (context.atAntenna) return "antenna";
    return context.broke ? "afterBreak" : "beforeBreak";
  }
  return context.future ? "first" : null;
}

/** 묶음마다 다음에 말할 줄 번호 */
export type TalkProgress = Partial<Record<GuideTopic, number>>;

export interface TalkStep {
  progress: TalkProgress;
  topic: GuideTopic | null;
  /** 이번에 말한 줄 번호와 줄(없으면 말없이 쳐다봄) */
  index: number;
  line: GuideLine | null;
}

/** C 한 번: 그 묶음의 다음 줄을 말하고 번호를 하나 올림(마지막 줄에 이르면 그 줄을 되풀이) */
export function advanceTalk(
  progress: TalkProgress,
  topic: GuideTopic | null,
  lines: Record<GuideTopic, readonly GuideLine[]> = GUIDE_LINES,
): TalkStep {
  if (!topic) return { progress, topic, index: -1, line: null };
  const list = lines[topic];
  if (list.length === 0) return { progress, topic, index: -1, line: null };
  const index = Math.min(progress[topic] ?? 0, list.length - 1);
  return { progress: { ...progress, [topic]: index + 1 }, topic, index, line: list[index] };
}

/**
 * 지금 상황에 새로 할 말이 생겼는지: 그 묶음을 아직 한 줄도 듣지 않았으면 true. GUIDE 머리 위에 "C" 표시를 띄웁니다
 * (시기가 바뀌거나 화면을 깨거나 안테나 앞에 서서 묶음이 바뀌면 다시 뜨고, C로 한 줄 들으면 사라짐).
 */
export function freshTalk(
  progress: TalkProgress,
  topic: GuideTopic | null | undefined,
  lines: Record<GuideTopic, readonly GuideLine[]> = GUIDE_LINES,
): boolean {
  return !!topic && lines[topic].length > 0 && (progress[topic] ?? 0) === 0;
}

/**
 * 이 줄 뒤에 그 묶음의 할 말이 더 남았는지. 남았으면 말풍선 구석에 "C ▼"(계속) 표시를 띄웁니다(게임 대화창의 계속 표시).
 * 마지막 줄(C를 다시 누르면 되풀이)이면 false라 표시가 사라져 할 말이 끝났음을 알립니다.
 */
export function moreLines(
  topic: GuideTopic | null | undefined,
  index: number,
  lines: Record<GuideTopic, readonly GuideLine[]> = GUIDE_LINES,
): boolean {
  if (!topic || index < 0) return false;
  return index < lines[topic].length - 1;
}

/** 말풍선이 떠 있는 시간(ms): 짧은 줄은 floor, 긴 줄은 글자 수만큼 더(GUIDE_BUBBLE). 줄이 없으면(말줄임표) floor */
export function speechMs(text: string | null, floor: number, config = GUIDE_BUBBLE): number {
  if (!text) return floor;
  return Math.max(floor, config.baseMs + text.length * config.msPerChar);
}

// ---------- TV 워프 따라오기 ----------

type Point3 = { x: number; y: number; z: number };

/** 줌인으로 캐릭터가 옮겨 간 거리가 follow.warp를 넘는지(TV 클릭 워프): 넘으면 GUIDE가 그 TV 옆자리로 따라 워프 */
export function warpMoved(from: Point3, to: Point3, config: { warp: number } = NPC.follow): boolean {
  return Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) > config.warp;
}

/** 캐릭터가 워프해 선 자리(stand)에서 follow.leave 안에 있는지: 그동안 GUIDE가 TV 옆자리에 머묾 */
export function besideWarp(player: Point3, stand: Point3, config: { leave: number } = NPC.follow): boolean {
  return Math.hypot(player.x - stand.x, player.y - stand.y, player.z - stand.z) <= config.leave;
}

// ---------- 차단기 가리키기 ----------

/** 이 줄이 차단기를 가리키는 줄인지(config/guide의 point) */
export function pointsAtCut(line: GuideLine | null | undefined): boolean {
  return Boolean(line && "point" in line && line.point);
}

export interface MarkerContext {
  /** 가리키는 줄을 들었는지(스토어 guidePoint) */
  pointed: boolean;
  /** 미래 세계의 7b·7c(노이즈가 시작된 뒤)인지 */
  noise: boolean;
  escape: "idle" | "running" | "done";
  /** 탑이 무너졌는지(차단기가 없음) */
  towerDown: boolean;
}

/** 빛기둥·화살표를 띄울지: 가리키는 줄을 들은 뒤, 깬 화면이 있고(7b 앞으로 되감으면 없어짐) 끊기 전(탈출 전)까지 */
export function markerShown(context: MarkerContext): boolean {
  // 깨기 전에도 켭니다: GUIDE가 7b·7c에서 바로 꼭대기 차단기를 가리키므로(깨기는 길을 여는 수단)
  return context.pointed && context.noise && context.escape === "idle" && !context.towerDown;
}

/** 빛기둥의 밝기(0~1): base 둘레로 pulseHz(3Hz 이하)의 느린 사인. 동작 줄이기면 base 그대로 */
export function beamLevel(seconds: number, reduced: boolean, config: { base: number; swing: number; pulseHz: number } = GUIDE_MARK): number {
  if (reduced) return config.base;
  const hz = Math.min(config.pulseHz, 3);
  return Math.min(1, Math.max(0, config.base + config.swing * Math.sin(2 * Math.PI * hz * seconds)));
}

export interface EdgeArrow {
  /** 대상이 화면 안(가장자리 margin 안쪽)이면 true: 화살표를 띄우지 않음 */
  onScreen: boolean;
  /** 화살표의 화면 자리(px, 왼쪽 위 원점) */
  x: number;
  y: number;
  /** 화살표가 가리키는 각(라디안, 화면의 오른쪽 0, 아래 +): CSS rotate에 그대로 */
  angle: number;
}

/**
 * 화면 밖 대상을 가리키는 화살표. ndc는 카메라로 투영한 정규화 좌표(-1~1, 위 +), behind는 대상이 카메라 뒤인지(w < 0).
 * 뒤에 있으면 투영이 뒤집히므로 방향을 반대로 하고 늘 화면 밖으로 봅니다. 화살표는 화면 가운데에서 그 방향으로 나가 margin px 안쪽 테두리에 닿는 자리입니다.
 */
export function edgeArrow(ndcX: number, ndcY: number, behind: boolean, width: number, height: number, margin: number): EdgeArrow {
  const halfW = width / 2;
  const halfH = height / 2;
  let dx = ndcX * halfW;
  let dy = -ndcY * halfH;
  if (behind) {
    dx = -dx;
    dy = -dy;
    // 바로 뒤(가운데)면 아래쪽을 가리킴
    if (Math.hypot(dx, dy) < 1e-6) dy = 1;
  }
  const limitX = Math.max(1, halfW - margin);
  const limitY = Math.max(1, halfH - margin);
  const inside = !behind && Math.abs(dx) <= limitX && Math.abs(dy) <= limitY;
  const angle = Math.atan2(dy, dx);
  if (inside) return { onScreen: true, x: halfW + dx, y: halfH + dy, angle };
  const scale = Math.min(limitX / Math.max(Math.abs(dx), 1e-6), limitY / Math.max(Math.abs(dy), 1e-6));
  return { onScreen: false, x: halfW + dx * scale, y: halfH + dy * scale, angle };
}
