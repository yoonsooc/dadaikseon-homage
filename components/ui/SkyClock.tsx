"use client";

import { useEffect } from "react";
import { useSky } from "@/lib/useSky";

/**
 * 1분마다 하늘 색을 <html>에 다시 씁니다: 배경 네 색(--sky-0~3, app/globals.css의 .studio-backdrop)과
 * HUD 글자색을 고르는 톤(data-sky-tone), 시점 이름(data-sky-phase). 첫 화면 전의 값은 인라인 스크립트가 같은 계산으로 심어 둡니다.
 */
export function SkyClock() {
  const sky = useSky();

  useEffect(() => {
    if (!sky) return; // 서버 스냅숏(하이드레이션 중)에서는 인라인 스크립트가 심은 값을 그대로 둡니다
    const root = document.documentElement;
    sky.palette.backdrop.forEach((color, index) => root.style.setProperty(`--sky-${index}`, color));
    root.setAttribute("data-sky-tone", sky.tone);
    root.setAttribute("data-sky-phase", sky.phase);
  }, [sky]);

  return null;
}
