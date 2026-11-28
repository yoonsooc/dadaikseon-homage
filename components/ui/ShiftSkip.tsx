"use client";

import { useEffect, useRef } from "react";
import { eraShift } from "@/components/canvas/eraSignals";
import { escapeSignals } from "@/components/canvas/escapeSignals";
import { SHIFT } from "@/config/transition";
import { useGridStore } from "@/lib/store";

/** 마지막 입력이 키보드였는지(연출이 키보드 스크롤로 시작됐을 때만 건너뛰기 버튼에 포커스와 링을 줌) */
const input = { keyboard: false };
if (typeof window !== "undefined") {
  window.addEventListener("keydown", () => void (input.keyboard = true), { capture: true, passive: true });
  for (const type of ["pointerdown", "wheel", "touchstart"] as const) {
    window.addEventListener(type, () => void (input.keyboard = false), { capture: true, passive: true });
  }
}

/**
 * 2022 → 미래 전환 연출(lib/transition) 동안의 화면: 위아래 검은 띠(영화의 레터박스), 위 띠 왼쪽의 "2022 ▶▶"(충돌에 "▶▶ FUTURE"),
 * 아래 띠 안의 "건너뛰기" 버튼(휴대폰은 위 안전 영역의 작은 칩). 띠는 번쩍임에 걷히기 시작합니다(<html data-shift-act>, EraWorld가 씀).
 * 버튼·Esc를 누르면 바로 끝 상태로 갑니다(장면이 다음 프레임에 eraShift.skip을 읽음). 연출이 키보드로 시작됐으면 버튼이 포커스를 받아
 * Enter·Space로도 누를 수 있고(포커스 링도 그때만), 아니면 포커스를 옮기지 않습니다(Esc는 늘 됨).
 * 연출 중에는 HUD·진행 표시·터치 조작을 숨기고(<html data-shift="cinematic">), 앞으로 끝난 뒤에는 settle.hud초 뒤 HUD를, settle.caption초 뒤
 * 본문 자막을 올립니다(data-shift="settle" → "settle-hud" → "off"). 동작 줄이기의 짧은 암전(fade-*)에는 띠도 버튼도 없습니다.
 */
export function ShiftSkip() {
  const shift = useGridStore((state) => state.shift);
  // 탈출 결말(Phase 13c)도 같은 띠와 건너뛰기를 씁니다(건너뛰면 끝 상태: 무너진 탑, 사라진 봇, 7c의 정적)
  const escaping = useGridStore((state) => state.escape === "running");
  const cinematic = shift === "forward" || shift === "reverse" || escaping;
  const button = useRef<HTMLButtonElement>(null);
  const previous = useRef(shift);

  useEffect(() => {
    const root = document.documentElement;
    const was = previous.current;
    previous.current = shift;
    const timers: number[] = [];
    if (shift === "idle" && was === "forward") {
      // 끝난 뒤: HUD와 본문 자막을 카메라가 추적 자세로 돌아오는 동안 늦게 올림
      root.dataset.shift = "settle";
      timers.push(window.setTimeout(() => (root.dataset.shift = "settle-hud"), SHIFT.settle.hud * 1000));
      timers.push(window.setTimeout(() => (root.dataset.shift = "off"), SHIFT.settle.caption * 1000));
    } else {
      root.dataset.shift = cinematic ? "cinematic" : shift === "idle" ? "off" : "fade";
    }
    if (!cinematic) return () => timers.forEach((t) => window.clearTimeout(t));
    root.dataset.shiftDirection = escaping ? "escape" : shift;
    // 이 연출이 시작되기 전에 포커스가 있던 곳으로 돌려 줄 자리
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const own = button.current;
    if (input.keyboard) own?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== "Escape") return;
      // HUD의 Esc(메뉴 닫기·줌인 풀기)보다 먼저 받아 연출만 건너뜁니다.
      event.preventDefault();
      event.stopImmediatePropagation();
      if (escaping) escapeSignals.skip = true;
      else eraShift.skip = true;
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => {
      window.removeEventListener("keydown", onKey, { capture: true });
      if (own && document.activeElement === own) {
        own.blur();
        before?.focus?.({ preventScroll: true });
      }
    };
  }, [shift, cinematic, escaping]);
  useEffect(
    () => () => {
      delete document.documentElement.dataset.shift;
      delete document.documentElement.dataset.shiftDirection;
    },
    [],
  );

  return (
    <>
      <div className="shift-bars" data-on={cinematic ? "true" : "false"} aria-hidden="true">
        <span />
        <span />
      </div>
      {shift === "forward" && (
        <p className="shift-chip" aria-hidden="true">
          <span className="shift-chip-from">2022 ▶▶</span>
          <span className="shift-chip-to">▶▶ 2026</span>
        </p>
      )}
      {cinematic && (
        <button
          ref={button}
          type="button"
          className="shift-skip"
          onClick={() => {
            if (escaping) escapeSignals.skip = true;
            else eraShift.skip = true;
          }}
        >
          <span className="shift-skip-label">{escaping ? "신호를 끊는 중" : shift === "forward" ? "2026으로 넘어가는 중" : "2022로 되감는 중"}</span>
          <span className="shift-skip-action">
            건너뛰기 <kbd>Esc</kbd>
          </span>
        </button>
      )}
    </>
  );
}
