"use client";

import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { playerBody } from "@/components/canvas/playerBody";
import { NPC } from "@/config/npc";
import type { TrendVideo } from "@/config/trends";
import { canFullscreen, focusedScreenElement, isScreenFullscreen } from "@/lib/fullscreen";
import { isTyping } from "@/lib/input";
import { describeReasons } from "@/lib/load";
import type { PostSummary } from "@/lib/mdx";
import { NPC_ID } from "@/lib/npc";
import { isTvLocked, selectLocked, selectMode, selectOver, useGridStore } from "@/lib/store";
import { FIELD_TVS, TOWER_TVS, describeScreen, findTv, towerEntrance } from "@/lib/tvs";
import { useGridNavigation } from "@/lib/useGridNavigation";
import { TouchControls } from "./TouchControls";
import { UrlInputModal } from "./UrlInputModal";

const pad = (value: number) => String(value).padStart(2, "0");
const signed = (value: number) => `${value < 0 ? "-" : "+"}${Math.abs(value).toFixed(1).padStart(4, "0")}`;

/** 캐릭터 좌표 표시. 매 프레임 바뀌는 값이라 React 상태를 거치지 않고 글자만 갈아 끼웁니다. */
function PositionReadout() {
  const output = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!output.current) return;
      output.current.textContent = `X${signed(playerBody.x)} Z${signed(playerBody.z)} Y${playerBody.y.toFixed(1)}`;
    }, 200);
    return () => window.clearInterval(timer);
  }, []);
  return <span ref={output}>X+00.0 Z+00.0 Y0.0</span>;
}

/**
 * TV 조작 잠금의 남은 시간(초). 줄어드는 숫자도 React 상태를 거치지 않고 글자만 갈아 끼웁니다.
 * 화면 낭독기가 매초 다시 읽지 않도록 숨기고(aria-hidden), 전체 시간은 옆의 숨은 글자가 한 번 알립니다.
 */
function LockCountdown({ until }: { until: number }) {
  const output = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const paint = () => {
      if (output.current) output.current.textContent = `${Math.max(0, Math.ceil((until - Date.now()) / 1000))}s`;
    };
    paint();
    const timer = window.setInterval(paint, 200);
    return () => window.clearInterval(timer);
  }, [until]);
  return <span ref={output} className="ml-2 tabular-nums" aria-hidden="true" data-lock-remaining="" />;
}

interface HudOverlayProps {
  posts: PostSummary[];
  /** 타워의 Trend 영상. 화면 상태를 적을 때 제목을 찾는 데 씁니다. */
  trends: TrendVideo[];
}

/**
 * 3D 장면 위에 얹는 2D HUD. 컨테이너는 포인터를 통과시키고 버튼과 메뉴만 받습니다.
 * 빠른 메뉴는 3D 조작 없이 TV와 글에 닿는 경로이므로, 닫혀 있어도 DOM에는 항상 있습니다.
 */
export function HudOverlay({ posts, trends }: HudOverlayProps) {
  const hoveredId = useGridStore((state) => state.hoveredId);
  const nearbyId = useGridStore((state) => state.nearbyId);
  const blockedId = useGridStore((state) => state.blockedId);
  const focusedId = useGridStore((state) => state.focusedId);
  const postOpen = useGridStore((state) => state.postOpen);
  const full = useGridStore((state) => state.full);
  const mode = useGridStore(selectMode);
  const rendererBackend = useGridStore((state) => state.rendererBackend);
  const streamCount = useGridStore((state) => Object.keys(state.streamSince).length);
  // 부하: 값이 0.5초마다 바뀌므로, 화면에 적는 정수 백분율과 문구만 골라 그 값이 바뀔 때만 다시 그립니다.
  const loadPercent = useGridStore((state) => Math.round(state.load.score * 100));
  const over = useGridStore(selectOver);
  const overReasons = useGridStore((state) => describeReasons(state.load));
  // NPC가 사용자를 멈춘 뒤의 TV 조작 잠금과, NPC의 상태
  const locked = useGridStore(selectLocked);
  const lockedUntil = useGridStore((state) => state.lockedUntil);
  const npcAlert = useGridStore((state) => state.npc.alert);
  const npcTalking = useGridStore((state) => state.npcTalking);
  const unfocus = useGridStore((state) => state.unfocus);
  const setFull = useGridStore((state) => state.setFull);
  const powerOn = useGridStore((state) => state.powerOn);
  const powerOff = useGridStore((state) => state.powerOff);
  // 불러오는 동안과 인트로 중에는 HUD를 숨기고(globals.css) 포커스·클릭도 받지 않습니다(inert). 끝나면 서서히 나타납니다.
  const stage = useGridStore((state) => state.stage);
  const { activateTv, stepBack, backToGrid } = useGridNavigation(posts);
  const [menuOpen, setMenuOpen] = useState(false);
  const [urlModalOpen, setUrlModalOpen] = useState(false);
  const menuId = useId();
  /** 전체 화면이 마지막으로 풀린 시각. 같은 ESC가 줌인까지 풀어 버리지 않게 하는 데 씁니다. */
  const fullscreenExitedAt = useRef(-Infinity);

  // 줌인한 TV가 있으면 그것을, 걷는 동안에는 커서가 가리키거나 캐릭터 앞에 있는 TV를 보여 줍니다.
  const focused = findTv(focusedId);
  // 고장 난 TV는 C의 대상이 아니지만, 앞에 서거나 커서를 올리면 고장이라고 알려야 하므로 안내에는 나옵니다.
  const target = focused ?? findTv(hoveredId) ?? findTv(nearbyId) ?? findTv(blockedId);
  const nearby = focused ? undefined : findTv(nearbyId);
  const blocked = focused ? undefined : findTv(blockedId);
  // C 키(터치에서는 상호작용 버튼)의 대상이 TV가 아니라 NPC일 때
  const nearNpc = !focused && nearbyId === NPC_ID;
  const interactHint = nearNpc
    ? "Talk — 숨은 나"
    : locked
      ? "Locked — TV 조작 잠금"
      : nearby
        ? `Zoom in — ${nearby.kind === "tower" ? nearby.codeName : nearby.label}`
        : blocked
          ? "Broken — 고장 난 화면"
          : "Zoom in at a screen";
  const targetScreen = useGridStore((state) => (target ? state.screens[target.id] : undefined));
  const focusedOff = useGridStore((state) => (focusedId ? state.screens[focusedId]?.kind === "off" : false));
  // 걷는 동안 Feed URL을 누르면 바로 앞의 TV를, 없으면 대화상자에서 필드 TV를 고릅니다.
  const feedTarget = focused ?? nearby ?? null;

  /** 줌인 중의 F 키와 FULL 버튼: 줌인한 화면을 Full 모드로 올리거나 되돌립니다(걷는 동안의 F는 시점 아래로, lib/input). */
  const toggleFull = useCallback(() => {
    const state = useGridStore.getState();
    if (!state.focusedId) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else if (state.full === "pose") {
      setFull("off");
    } else if (isTvLocked(state)) {
      return; // 잠긴 동안에는 Full로 올리지 않습니다(위의 두 경우처럼 내리는 것은 됩니다)
    } else if (!canFullscreen()) {
      setFull("pose");
    } else {
      // 상태는 fullscreenchange에서 맞춥니다. 브라우저가 요청을 거절하면 카메라 방식으로 대신합니다.
      focusedScreenElement()
        ?.requestFullscreen()
        .catch(() => setFull("pose"));
    }
  }, [setFull]);

  // 전체 화면은 ESC, 브라우저 UI, 플레이어의 버튼처럼 우리 코드 밖에서도 바뀌므로 이벤트로 상태를 맞춥니다.
  useEffect(() => {
    function onChange() {
      const active = isScreenFullscreen();
      if (!active) fullscreenExitedAt.current = performance.now();
      const state = useGridStore.getState();
      if (active) state.setFull("native");
      else if (state.full === "native") state.setFull("off");
    }
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // 줌인이 풀리면(나가기 버튼 등) 전체 화면도 함께 풉니다.
  useEffect(() => {
    if (!focusedId && isScreenFullscreen()) void document.exitFullscreen();
  }, [focusedId]);

  // ESC는 가장 위에 열린 것부터 한 단계씩 닫습니다: 대화상자 → 메뉴 → Full → 글 패널 → 줌인.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (document.querySelector("dialog[open]")) return; // 네이티브 대화상자가 직접 처리합니다

      if (event.key === "Escape") {
        // 전체 화면의 ESC는 보통 브라우저가 가로채 전체 화면만 풉니다. 키가 페이지까지 온 경우에도
        // 결과가 같도록 여기서는 전체 화면만 풀고, 방금 풀린 직후의 ESC는 한 번 흘려보냅니다.
        if (document.fullscreenElement) {
          void document.exitFullscreen();
          return;
        }
        if (performance.now() - fullscreenExitedAt.current < 400) return;
        if (menuOpen) setMenuOpen(false);
        else stepBack();
      } else if (event.code === "KeyF" && !event.repeat && !isTyping(event.target)) {
        if (!useGridStore.getState().focusedId) return;
        event.preventDefault();
        toggleFull();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen, stepBack, toggleFull]);

  return (
    <div
      className="hud-safe pointer-events-none fixed inset-0 z-10 flex flex-col justify-between text-xs"
      data-mode={mode}
      data-load={over ? "over" : "ok"}
      data-lock={locked ? "on" : "off"}
      data-stage={stage}
      inert={stage !== "ready"}
    >
      {/* 카메라가 화면에 다가가는 방식의 Full 모드에서는 화면을 가리지 않게 머리말을 숨깁니다. */}
      <header className={`flex flex-col items-end gap-2 text-right ${full === "pose" ? "invisible" : ""}`}>
        <Link href="/" className="hud-wordmark pointer-events-auto" onClick={unfocus}>
          GRID SYSTEM
        </Link>
        <p className="hud-rule font-mono text-[0.65rem] tracking-[0.28em] text-studio-100 uppercase">
          3D Portfolio // Tech Log — Ver 0.3
        </p>
        <ul className="flex flex-wrap justify-end gap-1.5 text-[0.62rem] sm:text-xs" aria-label="시스템 상태">
          <li className="hud-plate px-2 py-1">
            <span className="mr-1.5 text-lime-400" aria-hidden="true">
              ●
            </span>
            Online
          </li>
          <li className="hud-plate px-2 py-1">Render:{rendererBackend ?? "boot"}</li>
          <li className="hud-plate px-2 py-1">Mon {pad(FIELD_TVS.length)}</li>
          <li className="hud-plate px-2 py-1">Twr {TOWER_TVS.length}</li>
          <li className="hud-plate px-2 py-1" data-streams={streamCount}>
            Live {pad(streamCount)}
          </li>
          <li className="hud-plate px-2 py-1">Log {pad(posts.length)}</li>
          {/* 부하 점수(한도 대비 %). 초과는 색과 함께 글자(Over)와 기호로도 알립니다. */}
          <li className="hud-plate px-2 py-1 tabular-nums" data-load={over ? "over" : "ok"}>
            {over && (
              <span className="mr-1.5" aria-hidden="true">
                ▲
              </span>
            )}
            Load {loadPercent}%{over ? " Over" : ""}
          </li>
          <li className="hud-plate px-2 py-1 tabular-nums">
            <PositionReadout />
          </li>
        </ul>
        {/* 초과 사유, 조작 잠금, NPC의 대답. 알림 영역은 늘 DOM에 두어, 내용이 생길 때 화면 낭독기가 읽게 합니다. */}
        <div role="status" className="flex flex-col items-end gap-2">
          {over && (
            <p className="hud-plate px-2 py-1 text-[0.62rem] sm:text-xs" data-load="over">
              <span className="mr-1.5" aria-hidden="true">
                ▲
              </span>
              Overload — {overReasons}
            </p>
          )}
          {locked && (
            <p className="hud-plate px-2 py-1 text-[0.62rem] sm:text-xs" data-lock="on">
              <span className="mr-1.5" aria-hidden="true">
                ■
              </span>
              Locked — TV 조작 잠금
              <span className="sr-only"> {NPC.lockMs / 1000}초</span>
              <LockCountdown until={lockedUntil} />
            </p>
          )}
          {npcTalking && (
            <p className="hud-plate px-2 py-1 text-[0.62rem] sm:text-xs" data-npc="talking">
              숨은 나 — “…”<span className="sr-only"> 말없이 쳐다보기만 합니다</span>
            </p>
          )}
        </div>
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
              {FIELD_TVS.map((tv) => (
                <li key={tv.id}>
                  <button
                    type="button"
                    className="hud-menu-item"
                    aria-current={focusedId === tv.id ? "true" : undefined}
                    disabled={locked}
                    style={{ "--accent": tv.accentColor } as CSSProperties}
                    onClick={() => {
                      activateTv(tv);
                      setMenuOpen(false);
                    }}
                  >
                    <span className="text-white">{tv.codeName}</span>
                    <span>{tv.label}</span>
                  </button>
                </li>
              ))}
              <li>
                {/* 타워의 TV는 약 1,000대라 하나씩 나열하지 않고, 정면의 켜진 화면으로 가는 입구만 둡니다. */}
                <button
                  type="button"
                  className="hud-menu-item"
                  aria-current={focused?.kind === "tower" ? "true" : undefined}
                  disabled={locked}
                  onClick={() => {
                    const entrance = towerEntrance(useGridStore.getState().screens);
                    if (entrance) activateTv(entrance);
                    setMenuOpen(false);
                  }}
                >
                  <span className="text-white">TWR // {TOWER_TVS.length} SCREENS</span>
                  <span>TV TOWER</span>
                </button>
              </li>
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
          style={
            {
              "--accent": target?.accentColor ?? (nearNpc ? NPC.color.accent : "rgb(255 255 255 / 0.4)"),
            } as CSSProperties
          }
        >
          {target ? (
            <>
              <span className="text-white">{target.codeName}</span>
              <span className="ml-3 text-studio-300">{target.label}</span>
              {targetScreen && targetScreen.kind !== "panel" && (
                <span className="ml-3 text-studio-300 normal-case" data-screen={targetScreen.kind}>
                  [{describeScreen(targetScreen, trends)}]
                </span>
              )}
            </>
          ) : nearNpc ? (
            <>
              <span className="text-white">NPC // HIDDEN ME</span>
              <span className="ml-3 text-studio-300">숨은 나{npcAlert ? " · 경고 중" : ""}</span>
            </>
          ) : (
            <span className="text-studio-300">Walk the field · find a screen</span>
          )}
        </p>
        {/* 걷는 동안의 조작 키. 넓은 화면에서만 보이고, 터치 기기에서는 TouchControls가 대신합니다(globals.css). */}
        {!focusedId && !postOpen && (
          <ul className="hud-keys hidden sm:flex" aria-label="조작 키">
            <li>
              <kbd>W</kbd>
              <kbd>A</kbd>
              <kbd>S</kbd>
              <kbd>D</kbd>
              <span>Move</span>
            </li>
            {/* 시점: Q/E는 좌우, R/F는 위아래. A/D는 시점을 돌리지 않습니다. */}
            <li>
              <kbd>Q</kbd>
              <kbd>E</kbd>
              <span>Turn</span>
            </li>
            <li>
              <kbd>R</kbd>
              <kbd>F</kbd>
              <span>Look up/down</span>
            </li>
            <li>
              <kbd>Shift</kbd>
              <span>Run</span>
            </li>
            {/* 타워는 밀려 나온 TV(디딤돌)를 더블점프로 밟고 오릅니다. 띠를 늘리지 않게 설명은 툴팁과 낭독용 글자로만 둡니다. */}
            <li title="더블점프. 타워에서 밀려 나온 TV를 밟고 오릅니다">
              <kbd>Space</kbd>
              <span>Jump ×2</span>
              <span className="sr-only"> — 타워에서 밀려 나온 TV를 밟고 오릅니다</span>
            </li>
            {/* NPC 앞에서는 말 걸기, TV 앞에서는 줌인. 잠긴 동안에는 TV 앞에서도 켜지지 않습니다. */}
            <li
              data-active={nearNpc || (nearby && !locked) ? "true" : undefined}
              style={{ "--accent": nearNpc ? NPC.color.accent : nearby?.accentColor } as CSSProperties}
            >
              <kbd>C</kbd>
              <span>{interactHint}</span>
            </li>
          </ul>
        )}
        {/* 조작 띠. 줌인한 동안에는 그 TV의 전원·영상·Full을 다루고, 꺼진 TV·gradient TV·타워 TV 모두 같습니다.
            플레이어(iframe)에 포커스가 가면 키 입력이 페이지로 오지 않으므로 F와 ESC에 해당하는 버튼을 함께 둡니다. */}
        <div className="flex flex-wrap gap-2" role="toolbar" aria-label={focused ? "TV 조작" : "화면 조작"}>
          {focused && (
            <button
              type="button"
              className="hud-plate hud-button px-3 py-2 text-white"
              aria-pressed={!focusedOff}
              // 잠긴 동안에는 켜는 것만 막습니다. 끄는 것은 부하를 줄이는 쪽이라 그대로 둡니다.
              disabled={locked && focusedOff}
              onClick={() => (focusedOff ? powerOn(focused.id) : powerOff(focused.id))}
            >
              ⏻ {focusedOff ? "전원 켜기" : "전원 끄기"}
            </button>
          )}
          <button
            type="button"
            className="hud-plate hud-button px-3 py-2"
            disabled={locked}
            onClick={() => setUrlModalOpen(true)}
          >
            ▶ Feed URL
          </button>
          {/* 줌인한 동안의 Full과 나가기는 터치 기기에서 TouchControls의 큰 버튼이 맡으므로, 거기서는 이 둘을 숨깁니다
              (hud-touch-dup). 글 패널만 열린 상태의 나가기는 터치 버튼이 없어 그대로 둡니다. */}
          {focused && (
            <button
              type="button"
              className="hud-plate hud-button hud-touch-dup px-3 py-2 text-white"
              aria-pressed={full !== "off"}
              disabled={locked && full === "off"}
              onClick={toggleFull}
            >
              ⛶ {full === "off" ? "Full" : "Full 해제"} <kbd className="ml-2 font-mono text-studio-300">F</kbd>
            </button>
          )}
          {(focusedId || postOpen) && (
            <button
              type="button"
              className={`hud-plate hud-button px-3 py-2 text-white ${focusedId ? "hud-touch-dup" : ""}`}
              onClick={backToGrid}
            >
              나가기 / 필드로 <kbd className="ml-2 font-mono text-studio-300">ESC</kbd>
            </button>
          )}
        </div>
      </footer>

      {/* 터치 화면용 조작(조이스틱, 점프, 상호작용, 줌인 중의 Full·나가기). 메뉴나 대화상자가 열려 있으면 그 위를 덮지 않게 뺍니다. */}
      {!menuOpen && !urlModalOpen && <TouchControls onToggleFull={toggleFull} onExit={backToGrid} />}

      {urlModalOpen && <UrlInputModal target={feedTarget} onClose={() => setUrlModalOpen(false)} />}
    </div>
  );
}
