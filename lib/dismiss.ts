// 판(출처 및 레퍼런스·개인정보처리방침·7c 질문 판)을 바깥 누르기로 닫을지 정하는 순수 판정.
// 포인터 이벤트를 읽는 쪽은 components/ui/panelDismiss(가림막 판)와 components/ui/EraFinalToggle(질문 판 밖의 장면)입니다.
import { PANEL_DISMISS } from "../config/era.ts";

/** 누르거나 뗀 순간(CSS px, 이벤트의 timeStamp ms) */
export interface PointerMark {
  x: number;
  y: number;
  t: number;
}

/** 끌기·길게 누르기가 아닌 짧은 누르기인지: 누른 자리에서 slop 안에서, ms 안에 뗐을 때 */
export function isTap(down: PointerMark, up: PointerMark, tuning: { slop: number; ms: number } = PANEL_DISMISS): boolean {
  const moved = Math.hypot(up.x - down.x, up.y - down.y);
  const held = up.t - down.t;
  return moved <= tuning.slop && held >= 0 && held <= tuning.ms;
}

/**
 * 바깥 누르기로 판을 닫는지: 누른 곳과 뗀 곳이 모두 판 바깥이고 짧은 누르기일 때만.
 * 판 안에서 글을 고르다 바깥에서 뗀 것, 바깥에서 끌어 시점을 돌린 것은 닫지 않습니다.
 */
export function dismissesPanel(down: (PointerMark & { outside: boolean }) | null, up: PointerMark & { outside: boolean }, tuning = PANEL_DISMISS): boolean {
  if (!down || !down.outside || !up.outside) return false;
  return isTap(down, up, tuning);
}
