"use client";

import { useEffect, useState, type MouseEvent } from "react";

/**
 * 마지막 구간(질문과 메시지 원문)의 글 판을 켜고 끄는 버튼. 판은 화면 가운데에 고정되어 뒤의 장면을 가리므로, 끄면 장면만 봅니다.
 * 상태는 <html data-era-final="off">로 적고 globals.css가 판을 숨깁니다. 버튼은 마지막 구간이 지금 자막일 때만 보입니다.
 * 기본은 켬이고, 새로 고침하면 다시 켜집니다.
 */
export function EraFinalToggle() {
  const [open, setOpen] = useState(true);

  useEffect(() => {
    const root = document.documentElement;
    if (open) delete root.dataset.eraFinal;
    else root.dataset.eraFinal = "off";
  }, [open]);
  useEffect(() => () => void delete document.documentElement.dataset.eraFinal, []);

  function toggle(event: MouseEvent<HTMLButtonElement>) {
    // 마우스·터치로 누른 뒤에는 포커스를 풀어, 다음 스페이스(점프)가 이 버튼을 다시 누르지 않게 합니다.
    if (event.detail > 0) event.currentTarget.blur();
    setOpen((value) => !value);
  }

  return (
    <button type="button" className="hud-toggle era-final-toggle" aria-controls="era-final" aria-expanded={open} onClick={toggle}>
      {open ? "글 숨기기" : "질문 보기"}
    </button>
  );
}
