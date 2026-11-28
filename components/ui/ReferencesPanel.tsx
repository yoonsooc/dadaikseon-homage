"use client";

import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { usePlayerCover } from "@/components/canvas/youtubeGate";
import { REFERENCES_HASH, REFERENCES_TITLE } from "@/config/references";

function subscribeHash(listener: () => void): () => void {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}

function closePanel() {
  // 주소에서 #references만 지웁니다(스크롤 위치, 곧 시기는 그대로).
  history.replaceState(null, "", window.location.pathname + window.location.search);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

/**
 * 출처·레퍼런스 판(Phase 17e). 개인정보처리방침 판(Phase 14e)과 같은 길입니다: 새 주소 없이 주소 끝이 #references일 때 열리고,
 * 어느 시기에서든 HUD의 링크(개인정보처리방침 · YouTube 약관 옆)와 7c 판의 링크로 엽니다.
 * 글(children)은 app/page.tsx가 정적 HTML로 넣으므로 JS 없이도 문서 끝에서 읽힙니다(layout의 <noscript> 스타일).
 * Esc나 닫기 버튼으로 닫고, 닫으면 연 링크로 포커스를 돌려줍니다. 떠 있는 동안 YouTube 플레이어는 내립니다(판이 앞을 덮으므로).
 */
export function ReferencesPanel({ children }: { children: ReactNode }) {
  const open = useSyncExternalStore(
    subscribeHash,
    () => window.location.hash === REFERENCES_HASH,
    () => false,
  );
  usePlayerCover(open);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    // 연 요소(보통 누른 링크). 판을 닫으면 여기로 포커스를 돌려줍니다.
    const opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closePanel();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);

  return (
    <section
      id="refs-panel"
      className="privacy-panel refs-panel"
      role="dialog"
      aria-modal="false"
      aria-labelledby="refs-title"
      hidden={!open}
      data-open={open}
    >
      <div className="privacy-sheet refs-sheet">
        <header className="privacy-head">
          <h2 id="refs-title">{REFERENCES_TITLE}</h2>
          <button ref={closeRef} type="button" className="privacy-close" onClick={closePanel} aria-label={`${REFERENCES_TITLE} 닫기`}>
            닫기 ✕
          </button>
        </header>
        {children}
      </div>
    </section>
  );
}
