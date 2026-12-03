"use client";

import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { dismissesPanel, type PointerMark } from "@/lib/dismiss";

/**
 * 가림막이 있는 판(출처 및 레퍼런스·개인정보처리방침)을 닫는 두 길: Esc, 판 바깥(어두운 가림막)의 짧은 누르기.
 * - Esc는 캡처 단계에서 먼저 받아 기본 동작을 막습니다(event.preventDefault). 그래서 HUD의 "열린 것부터 한 단계씩 닫기"
 *   (HudOverlay, defaultPrevented를 보고 건너뜀)가 같은 Esc로 줌인이나 질문 판까지 함께 닫지 않습니다. 손짓 안내(HudHelp)와 같은 길입니다.
 * - 바깥 누르기는 누른 곳과 뗀 곳이 모두 가림막 자체이고 짧게 눌렀을 때만입니다(lib/dismiss). 판 안에서 글을 고르다 바깥에서 떼도 닫지 않습니다.
 *   판의 글 상자(.privacy-sheet)가 가림막을 거의 덮으므로 바깥은 글 상자 둘레의 어두운 띠입니다.
 * 돌려주는 핸들러를 가림막(판의 바깥 section)에 답니다.
 */
export function usePanelDismiss(open: boolean, close: () => void) {
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  }, [close]);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      closeRef.current();
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [open]);

  const down = useRef<(PointerMark & { outside: boolean }) | null>(null);
  const up = useRef<(PointerMark & { outside: boolean }) | null>(null);
  const mark = (event: ReactPointerEvent<HTMLElement>) => ({
    x: event.clientX,
    y: event.clientY,
    t: event.timeStamp,
    outside: event.target === event.currentTarget,
  });
  // 닫기는 click에서 합니다. pointerup에서 닫으면 터치 뒤에 오는 click이 판이 사라진 자리의 장면(TV)에 떨어질 수 있습니다.
  // click의 대상은 누른 곳과 뗀 곳의 공통 조상이라 바깥 여부는 pointerdown·pointerup의 대상으로 따로 봅니다.
  return {
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      down.current = event.button === 0 ? mark(event) : null;
      up.current = null;
    },
    onPointerUp: (event: ReactPointerEvent<HTMLElement>) => {
      up.current = mark(event);
    },
    onPointerCancel: () => {
      down.current = null;
      up.current = null;
    },
    onClick: () => {
      const start = down.current;
      const end = up.current;
      down.current = null;
      up.current = null;
      if (end && dismissesPanel(start, end)) closeRef.current();
    },
  };
}
