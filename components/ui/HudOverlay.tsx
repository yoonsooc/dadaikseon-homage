"use client";

import { useEffect, useId, useState, type CSSProperties } from "react";
import Link from "next/link";
import { INITIAL_MONITORS } from "@/config/monitors";
import type { PostSummary } from "@/lib/mdx";
import { useGridStore } from "@/lib/store";
import { useGridNavigation } from "@/lib/useGridNavigation";
import { UrlInputModal } from "./UrlInputModal";

const pad = (value: number) => String(value).padStart(2, "0");

/**
 * 3D 장면 위에 얹는 2D HUD. 컨테이너는 포인터를 통과시키고 버튼과 메뉴만 받습니다.
 * 빠른 메뉴는 3D 조작 없이 모든 모니터와 글에 닿는 경로이므로, 닫혀 있어도 DOM에는 항상 있습니다.
 */
export function HudOverlay({ posts }: { posts: PostSummary[] }) {
  const hoveredId = useGridStore((state) => state.hoveredId);
  const focusedId = useGridStore((state) => state.focusedId);
  const postOpen = useGridStore((state) => state.postOpen);
  const rendererBackend = useGridStore((state) => state.rendererBackend);
  const unfocus = useGridStore((state) => state.unfocus);
  const { activateMonitor, stepBack, backToGrid } = useGridNavigation(posts);
  const [menuOpen, setMenuOpen] = useState(false);
  const [urlModalOpen, setUrlModalOpen] = useState(false);
  const menuId = useId();

  // 커서가 가리키는 모니터를 우선 보여 주고, 없으면 초점 모니터를 보여 줍니다.
  const target = INITIAL_MONITORS.find((monitor) => monitor.id === (hoveredId ?? focusedId));

  // ESC는 가장 위에 열린 것부터 한 단계씩 닫습니다: 대화상자 → 메뉴 → 글 패널 → 초점.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (document.querySelector("dialog[open]")) return; // 네이티브 대화상자가 직접 처리합니다
      if (menuOpen) setMenuOpen(false);
      else stepBack();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen, stepBack]);

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4 text-xs sm:p-6">
      <header className="flex flex-col items-end gap-2 text-right">
        <Link href="/" className="hud-wordmark pointer-events-auto" onClick={unfocus}>
          GRID SYSTEM
        </Link>
        <p className="hud-rule font-mono text-[0.65rem] tracking-[0.28em] text-studio-100 uppercase">
          3D Portfolio // Tech Log — Ver 0.1
        </p>
        <ul className="flex flex-wrap justify-end gap-1.5 text-[0.62rem] sm:text-xs" aria-label="시스템 상태">
          <li className="hud-plate px-2 py-1">
            <span className="mr-1.5 text-lime-400" aria-hidden="true">
              ●
            </span>
            Online
          </li>
          <li className="hud-plate px-2 py-1">Render:{rendererBackend ?? "boot"}</li>
          <li className="hud-plate px-2 py-1">Mon {pad(INITIAL_MONITORS.length)}</li>
          <li className="hud-plate px-2 py-1">Log {pad(posts.length)}</li>
        </ul>
        <button
          type="button"
          className="hud-plate hud-button px-3 py-2 text-white"
          aria-expanded={menuOpen}
          aria-controls={menuId}
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? "× Close" : "≡ Menu"}
        </button>

        <nav id={menuId} hidden={!menuOpen} aria-label="빠른 메뉴" className="hud-plate hud-menu pointer-events-auto">
          <section>
            <h2>Monitors</h2>
            <ul>
              {INITIAL_MONITORS.map((monitor) => (
                <li key={monitor.id}>
                  <button
                    type="button"
                    className="hud-menu-item"
                    aria-current={focusedId === monitor.id ? "true" : undefined}
                    style={{ "--accent": monitor.accentColor } as CSSProperties}
                    onClick={() => {
                      activateMonitor(monitor);
                      setMenuOpen(false);
                    }}
                  >
                    <span className="text-white">{monitor.codeName}</span>
                    <span>{monitor.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h2>Logs</h2>
            <ul>
              {posts.map((post) => (
                <li key={post.slug}>
                  <Link href={`/posts/${post.slug}`} className="hud-menu-item" onClick={() => setMenuOpen(false)}>
                    <time dateTime={post.date}>{post.date.replaceAll("-", ".")}</time>
                    <span className="tracking-normal text-white normal-case">{post.title}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </nav>
      </header>

      <footer className="flex flex-col items-start gap-2">
        <p
          aria-live="polite"
          className="hud-plate border-l-2 border-l-(--accent) px-3 py-2"
          style={{ "--accent": target?.accentColor ?? "rgb(255 255 255 / 0.4)" } as CSSProperties}
        >
          {target ? (
            <>
              <span className="text-white">{target.codeName}</span>
              <span className="ml-3 text-studio-300">{target.label}</span>
            </>
          ) : (
            <span className="text-studio-300">Drag to orbit · select a monitor</span>
          )}
        </p>
        <div className="flex flex-wrap gap-2">
          {(focusedId || postOpen) && (
            <button type="button" className="hud-plate hud-button px-3 py-2 text-white" onClick={backToGrid}>
              초점 해제 / 그리드로 <kbd className="ml-2 font-mono text-studio-300">ESC</kbd>
            </button>
          )}
          <button type="button" className="hud-plate hud-button px-3 py-2" onClick={() => setUrlModalOpen(true)}>
            ▶ Feed URL
          </button>
        </div>
      </footer>

      {urlModalOpen && (
        <UrlInputModal
          initialMonitorId={focusedId ?? INITIAL_MONITORS[0].id}
          onClose={() => setUrlModalOpen(false)}
        />
      )}
    </div>
  );
}
