"use client";

import { useEffect, useRef } from "react";
import { eraShift } from "@/components/canvas/eraSignals";
import { useGridStore } from "@/lib/store";

/**
 * 2022 → 미래 전환 연출(lib/transition) 동안의 화면: 위아래 검은 띠(영화의 레터박스)와 "건너뛰기" 버튼.
 * 버튼·Esc를 누르면 바로 끝 상태로 갑니다(장면이 다음 프레임에 eraShift.skip을 읽음). 버튼은 보이는 동안 포커스를 받아 Enter·Space로도 누를 수 있고,
 * 터치 화면에서는 버튼을 탭합니다. 연출 중에는 HUD·진행 표시·터치 조작을 숨깁니다(<html data-shift>, globals.css).
 * 동작 줄이기의 짧은 암전(fade-*)에는 띠도 버튼도 없습니다.
 */
export function ShiftSkip() {
  const shift = useGridStore((state) => state.shift);
  const cinematic = shift === "forward" || shift === "reverse";
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.shift = shift === "idle" ? "off" : cinematic ? "cinematic" : "fade";
    if (!cinematic) return;
    // 이 연출이 시작되기 전에 포커스가 있던 곳으로 돌려 줄 자리
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const own = button.current;
    own?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== "Escape") return;
      // HUD의 Esc(메뉴 닫기·줌인 풀기)보다 먼저 받아 연출만 건너뜁니다.
      event.preventDefault();
      event.stopImmediatePropagation();
      eraShift.skip = true;
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => {
      window.removeEventListener("keydown", onKey, { capture: true });
      if (own && document.activeElement === own) {
        own.blur();
        before?.focus?.({ preventScroll: true });
      }
    };
  }, [shift, cinematic]);
  useEffect(() => () => void delete document.documentElement.dataset.shift, []);

  return (
    <>
      <div className="shift-bars" data-on={cinematic ? "true" : "false"} aria-hidden="true">
        <span />
        <span />
      </div>
      {cinematic && (
        <button
          ref={button}
          type="button"
          className="shift-skip hud-plate"
          onClick={() => {
            eraShift.skip = true;
          }}
        >
          {shift === "forward" ? "미래로 넘어가는 중" : "2022로 되감는 중"}
          <span className="shift-skip-action">
            건너뛰기 <kbd>Esc</kbd>
          </span>
        </button>
      )}
    </>
  );
}
