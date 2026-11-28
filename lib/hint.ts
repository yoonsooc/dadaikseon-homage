// HUD의 한 줄 안내(조작 버튼 위): 지금 할 수 있는 일을 하나만 고릅니다. 데스크톱은 키 칩(`X 길게`)이 누를 것을 말하므로 글에서 되풀이하지 않고,
// 터치는 버튼 이름(깨기·끊기·줌인·나가기)과 "꾹"(길게 누르기)으로 말합니다(Phase 13d-3).
// 새 동작이 생기면(id가 바뀜) HUD가 잠깐 강조합니다. DOM에 기대지 않아 node --test로 검증합니다.

import { BREAK } from "../config/escape.ts";

export interface HintContext {
  /** 조작을 받는지(ready, 미래 전환·탈출 중이 아님) */
  control: boolean;
  touch: boolean;
  mode: "walk" | "zoom" | "full";
  /** 봇 점령 잠금 */
  occupied: boolean;
  /** 미래 세계(7a~) */
  future: boolean;
  /** 7b·7c 노이즈(깨기를 쓸 수 있는 시기) */
  noise: boolean;
  /** 7c 질문(또는 탈출 끝) */
  quiet: boolean;
  /** NPC 앞 */
  nearNpc: boolean;
  /** C로 줌인할 수 있는 TV 앞(잠금 아님) */
  zoomable: boolean;
  /** TV 조작 잠금(NPC가 멈춤) */
  tvLocked: boolean;
  /** 앞의 TV가 고장 났거나 깨진 화면 */
  blocked: boolean;
  /** 길게 눌러 깰 수 있는 대상: 앞의 탑 화면 또는 안테나 */
  breakable: "screen" | "antenna" | null;
}

export interface Hint {
  /** 바뀌면 HUD가 잠깐 강조합니다 */
  id: string;
  text: string;
  /** 데스크톱의 키 이름(터치는 null) */
  keys: string | null;
}

/** 지금의 한 줄 안내. 조작을 받지 않는 동안(불러오기·인트로·연출)은 null */
export function contextHint(c: HintContext): Hint | null {
  if (!c.control) return null;
  // 길게 누르는 시간(Phase 17a: 깨기 0.9초, 끊기 1.5초, config/escape의 BREAK.holdSeconds)을 안내에 적음
  const hold = (target: keyof typeof BREAK.holdSeconds) => `${BREAK.holdSeconds[target]}초`;
  const key = (desktop: string) => (c.touch ? null : desktop);
  // 데스크톱은 키 칩(keys)이 "무엇을 누를지"를 말하므로 글은 "무엇이 되는지"만 적고, 터치는 버튼 이름(깨기·끊기·줌인·나가기)으로 말합니다
  const say = (touch: string, desktop: string) => (c.touch ? touch : desktop);
  if (c.occupied) return { id: "occupied", text: say("봇에게 둘러싸였습니다 · 위로 밀어 이전 시기로", "봇에게 둘러싸였습니다 · 이전 시기로"), keys: key("Wheel ↑") };
  if (c.mode !== "walk") return { id: "zoom", text: say("화면을 보는 중 · 나가기를 누르면 다시 걷기", "화면을 보는 중 · 나가서 다시 걷기"), keys: key("Esc") };
  if (c.breakable === "antenna") return { id: "antenna", text: say(`끊기 버튼을 ${hold("antenna")} 꾹 눌러 차단기 내리기`, "차단기를 내려 신호 끊기"), keys: key(`X ${hold("antenna")}`) };
  if (c.nearNpc) return { id: "npc", text: "GUIDE에게 말 걸기", keys: key("C") };
  if (c.breakable === "screen" && c.zoomable) return { id: "break", text: say(`줌인해서 보기 · 깨기 버튼은 ${hold("screen")} 꾹`, "들여다보기 · 화면 깨기"), keys: key(`C · X ${hold("screen")}`) };
  if (c.breakable === "screen") return { id: "break-only", text: say(`깨기 버튼을 ${hold("screen")} 꾹 누르면 화면이 깨집니다`, "화면 깨기"), keys: key(`X ${hold("screen")}`) };
  if (c.zoomable && c.tvLocked) return { id: "tv-locked", text: "TV 조작이 잠겨 있습니다", keys: null };
  if (c.zoomable) return { id: "zoom-ready", text: "화면 앞에 섰습니다 · 줌인", keys: key("C") };
  if (c.blocked) return { id: "blocked", text: "고장 난 화면입니다", keys: null };
  if (c.quiet) return { id: "quiet", text: say("모든 화면이 꺼졌습니다 · 위로 밀어 노이즈로", "모든 화면이 꺼졌습니다 · 노이즈로 되돌아가기"), keys: key("Wheel ↑") };
  if (c.noise) return { id: "noise", text: say("화면 앞에서 줌인 · 깨기 버튼은 꾹", "화면 앞에서 줌인 · 꾹 눌러 깨기"), keys: key("C · X") };
  if (c.future) return { id: "future", text: "화면 앞에 서면 줌인", keys: key("C") };
  return { id: "walk", text: say("왼쪽을 끌어 걷기 · 세로로 밀어 시기 바꾸기", "걸어서 둘러보기 · 시기 바꾸기"), keys: key("WASD · Wheel") };
}

/**
 * HUD 이름표(앞에 있는 것의 이름)가 보여 줄 대상(Phase 17a): 줌인한 TV → C의 대상이 GUIDE면 GUIDE → 커서를 올린 TV → C의 대상 TV → 고장 난 TV.
 * C·터치 버튼이 GUIDE와 말하는 동안 커서 아래의 TV 이름이 이름표를 덮지 않게, GUIDE를 커서보다 먼저 둡니다.
 */
export function plateTarget(ids: { focused: string | null; hovered: string | null; nearby: string | null; blocked: string | null }, npcId: string, isTv: (id: string) => boolean): { kind: "tv"; id: string } | { kind: "npc" } | null {
  const tv = (id: string | null) => (id !== null && id !== npcId && isTv(id) ? { kind: "tv" as const, id } : null);
  return tv(ids.focused) ?? (ids.focused === null && ids.nearby === npcId ? { kind: "npc" } : null) ?? tv(ids.hovered) ?? tv(ids.nearby) ?? tv(ids.blocked);
}
