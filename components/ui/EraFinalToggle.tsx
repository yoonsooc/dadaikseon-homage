"use client";

import { useEffect, useState, type MouseEvent } from "react";

/**
 * 마지막 구간(질문과 메시지 원문)의 글 판을 켜고 끄는 버튼. 판은 화면 가운데에 고정되어 뒤의 장면을 가리므로, 끄면 장면만 봅니다.
 * 상태는 <html data-era-final="off">로 적고 globals.css가 판을 숨깁니다. 버튼은 마지막 구간이 지금 자막일 때만 보입니다.
 * 기본은 켬이고, 새로 고침하면 다시 켜집니다. 보이는 것은 삼각형 화살표(닫힘 ▲, 열림 ▼ — 같은 글자를 CSS가 돌림, Phase 17c)이고
 * 이름은 aria-label("질문 보기"·"질문 닫기")과 aria-expanded가 알립니다.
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
    <button
      type="button"
      className="hud-toggle era-final-toggle"
      aria-controls="era-final"
      aria-expanded={open}
      aria-label={open ? "질문 닫기" : "질문 보기"}
      title={open ? "질문 닫기" : "질문 보기"}
      onClick={toggle}
    >
      {/* U+FE0E: 휴대폰에서 그림 문자로 바뀌지 않게 글자 모양으로 고정 */}
      <span className="era-final-toggle-arrow" aria-hidden="true">
        {"\u25B2\uFE0E"}
      </span>
    </button>
  );
}
