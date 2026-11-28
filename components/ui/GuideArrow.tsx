"use client";

import { useEffect, useRef } from "react";
import { guideSignals } from "@/components/canvas/guideSignals";

/**
 * 화면 끝 화살표(Phase 17f): GUIDE가 차단기를 가리킨 뒤 차단기가 화면 밖이면 화면 가장자리에서 그쪽을 가리키고 거리(m)를 띄웁니다.
 * 자리·각·거리는 캔버스의 GuideMarker가 매 프레임 guideSignals에 쓰고, 여기서는 그리기만 합니다(React 상태 없이 DOM을 바로 고침).
 * 줌인·Full 중에는 GuideMarker가 띄우지 않고, YouTube 플레이어가 떠 있으면 globals.css가 숨깁니다(뿌리가 크기 0이라 PLAYER_GUARD의 겹침 재기에는 걸리지 않음). 길 안내는 GUIDE의 HUD 한 줄이 글로도 하므로 스크린 리더에는 숨깁니다.
 */
export function GuideArrow() {
  const root = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLSpanElement>(null);
  const label = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let frame = 0;
    let shownMeters = -1;
    let visible = false;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const element = root.current;
      if (!element) return;
      const show = guideSignals.shown && !guideSignals.onScreen;
      if (show !== visible) {
        visible = show;
        element.hidden = !show;
      }
      if (!show) return;
      element.style.transform = `translate(${guideSignals.x}px, ${guideSignals.y}px)`;
      if (head.current) head.current.style.transform = `rotate(${guideSignals.angle}rad)`;
      const meters = Math.round(guideSignals.distance);
      if (meters !== shownMeters && label.current) {
        shownMeters = meters;
        label.current.textContent = `${meters} m`;
      }
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div ref={root} className="guide-arrow" hidden aria-hidden="true">
      <span ref={head} className="guide-arrow-head" />
      <span ref={label} className="guide-arrow-label" />
    </div>
  );
}
