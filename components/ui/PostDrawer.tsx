"use client";

import { useEffect, useRef, type ReactNode } from "react";
import Link from "next/link";
import { POST_DRAWER_WIDTH } from "@/config/layout";
import { useGridStore } from "@/lib/store";

/**
 * 글을 읽는 2D 슬라이드 패널. 3D 장면 위에 얹히지만 내용은 서버에서 렌더링된 일반 HTML입니다.
 * 패널이 보이는 동안 스토어에 알려, 레이아웃의 HUD와 카메라가 주소를 읽지 않고도 상태를 압니다.
 * (Cache Components에서는 라우트를 떠나도 이 컴포넌트가 숨겨질 뿐이고, 그때 effect 정리가 실행됩니다.)
 */
export function PostDrawer({ children }: { children: ReactNode }) {
  const panel = useRef<HTMLElement>(null);
  const setPostOpen = useGridStore((state) => state.setPostOpen);

  useEffect(() => {
    setPostOpen(true);
    panel.current?.focus({ preventScroll: true }); // 키보드·스크린 리더 사용자가 패널에서 읽기 시작하도록
    return () => setPostOpen(false);
  }, [setPostOpen]);

  return (
    <main
      ref={panel}
      tabIndex={-1}
      className="post-drawer"
      style={{ width: `min(100vw, ${POST_DRAWER_WIDTH}px)` }}
    >
      <nav className="post-drawer-bar" aria-label="글 패널">
        <Link href="/" className="hud-plate hud-button px-3 py-2">
          ← 닫기
        </Link>
        <span aria-hidden="true">LOG VIEWER // GRID SYSTEM</span>
      </nav>
      {children}
    </main>
  );
}

/**
 * 글 본문과 함께 렌더링되어, 그 글을 대표하는 모니터로 카메라를 보냅니다.
 * 어떤 모니터인지는 글을 읽어야 알 수 있어서 패널 틀이 아닌 본문 쪽에 둡니다. 주소로 바로 들어와도 동작합니다.
 */
export function FocusMonitor({ monitorId }: { monitorId: string }) {
  const focus = useGridStore((state) => state.focus);
  useEffect(() => {
    focus(monitorId);
  }, [focus, monitorId]);
  return null;
}
