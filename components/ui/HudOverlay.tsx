"use client";

import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type RefObject } from "react";
import { playerBody } from "@/components/canvas/playerBody";
import { SITE } from "@/config/era";
import { NPC } from "@/config/npc";
import { ORIGINAL_TOWER } from "@/config/originalTower";
import type { TrendVideo } from "@/config/trends";
import { canFullscreen, focusedScreenElement, isScreenFullscreen } from "@/lib/fullscreen";
import { HUD_MENU_KEY, HUD_TOGGLE_KEYS, readHudPrefs, writeHudPrefs, type HudPrefs } from "@/lib/hudPrefs";
import { isTyping } from "@/lib/input";
import { FUTURE_START } from "@/lib/eraTower";
import { describeReasons, liveStreamCount } from "@/lib/load";
import { plateTarget } from "@/lib/hint";
import { NPC_ID } from "@/lib/npc";
import { isTvLocked, selectLocked, selectMode, selectOver, useGridStore } from "@/lib/store";
import { FIELD_TVS, TOWER_TVS, describeScreen, findTv, towerEntrance } from "@/lib/tvs";
import { useGridNavigation } from "@/lib/useGridNavigation";
import { guideLine } from "@/lib/escape";
import { ContextHint, LockBanner, Onboarding, useGuideWords, useTouch } from "./HudHelp";
import { TouchControls } from "./TouchControls";
import { GuideArrow } from "./GuideArrow";
import { FocusedYouTube, LegalLinks, YouTubeNotice } from "./YouTubeLegal";
import { selectPasteBlock, selectThumbnailsShown, selectTvThumbnailsShown, usePlayerCover } from "@/components/canvas/youtubeGate";
import { UrlInputModal } from "./UrlInputModal";
import { JumpIcon, LookIcon, RunIcon, TurnIcon } from "./KeyIcons";
import { FEATURES } from "@/config/features";
import { hudPlacement, type HudPlacement, type HudSlot } from "@/lib/touchHud";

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

/** localStorage 꺼내기. 접근만 해도 오류가 나는 환경이 있어 lib/hudPrefs가 이 함수를 try 안에서 부릅니다. */
const localStore = () => window.localStorage;

// HUD 항목의 자리(lib/touchHud). 데스크톱과 터치 기기의 자리를 미리 구해 두고, 기기는 CSS(pointer: coarse)가 고릅니다.
// 그래야 정적 HTML의 첫 화면부터 기기에 맞고, 붙은 뒤 자리가 바뀌며 튀지 않습니다.
const PLACE_FINE = hudPlacement({ touch: false, pasteUrl: FEATURES.pasteUrl });
const PLACE_COARSE = hudPlacement({ touch: true, pasteUrl: FEATURES.pasteUrl });
type SlotKey = { [K in keyof HudPlacement]: HudPlacement[K] extends HudSlot ? K : never }[keyof HudPlacement];
/** slot 자리에 이 항목을 그릴지와 그 class: 두 기기 모두면 "", 한쪽만이면 그 기기에서만 보이는 class, 어느 쪽도 아니면 null */
function slotClass(key: SlotKey, slot: HudSlot): string | null {
  const fine = PLACE_FINE[key] === slot;
  const coarse = PLACE_COARSE[key] === slot;
  return fine && coarse ? "" : fine ? "hud-fine-only" : coarse ? "hud-coarse-only" : null;
}
const LEGAL_BAR = slotClass("legal", "bar");
const FEED_BAR = slotClass("feedUrl", "bar");
const HELP_BAR = slotClass("help", "bar");
// 상태 정보(I)와 TV 목록(M)은 두 기기 모두 키로만 엽니다. 자리를 바꾸면 여기서 막아 HUD에 버튼을 다시 그리지 않게 합니다.
const TV_LIST_KEYBOARD = slotClass("tvList", "keyboard") === "";
const TAGLINE = PLACE_FINE.tagline && PLACE_COARSE.tagline ? "" : PLACE_FINE.tagline ? "hud-fine-only" : PLACE_COARSE.tagline ? "hud-coarse-only" : null;

/** HUD가 화면 위·아래에서 차지하는 높이를 <html>의 --hud-top·--hud-bottom(px)에 적습니다. 자막이 이 값으로 HUD를 피해 섭니다(globals.css). */
function useHudInsets(top: RefObject<HTMLElement | null>, bottom: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const root = document.documentElement;
    const paint = () => {
      if (top.current) root.style.setProperty("--hud-top", `${Math.round(top.current.getBoundingClientRect().bottom)}px`);
      if (bottom.current) {
        const gap = window.innerHeight - bottom.current.getBoundingClientRect().top;
        root.style.setProperty("--hud-bottom", `${Math.round(Math.max(0, gap))}px`);
      }
    };
    paint();
    const observer = new ResizeObserver(paint);
    if (top.current) observer.observe(top.current);
    if (bottom.current) observer.observe(bottom.current);
    window.addEventListener("resize", paint);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", paint);
      root.style.removeProperty("--hud-top");
      root.style.removeProperty("--hud-bottom");
    };
  }, [top, bottom]);
}

interface HudOverlayProps {
  /** 타워의 Trend 영상. 화면 상태를 적을 때 제목을 찾는 데 씁니다. */
  trends: TrendVideo[];
}

/**
 * 3D 장면 위에 얹는 2D HUD. 컨테이너는 포인터를 통과시키고 버튼과 링크만 받습니다.
 * TV 빠른 목록은 3D 조작 없이 TV에 닿는 경로이므로, 닫혀 있어도 DOM에는 항상 있습니다. 보이는 버튼은 없고
 * M 키와 키보드 포커스에서만 나타나는 건너뛰기 버튼으로 엽니다.
 */
export function HudOverlay({ trends }: HudOverlayProps) {
  const hoveredId = useGridStore((state) => state.hoveredId);
  const nearbyId = useGridStore((state) => state.nearbyId);
  const blockedId = useGridStore((state) => state.blockedId);
  const focusedId = useGridStore((state) => state.focusedId);
  const full = useGridStore((state) => state.full);
  const mode = useGridStore(selectMode);
  const rendererBackend = useGridStore((state) => state.rendererBackend);
  // Live: 영상이 실제로 보이거나 재생되는 화면만. 7c·탈출·효과 구간·캡처 모드에서 덮이거나 우리 그림으로 바뀐 화면은 세지 않음
  const streamCount = useGridStore((state) =>
    liveStreamCount(state.streamSince, { progress: state.era.progress, escape: state.escape, youtubeShown: selectThumbnailsShown(state) }),
  );
  // 부하: 값이 0.5초마다 바뀌므로, 화면에 적는 정수 백분율과 문구만 골라 그 값이 바뀔 때만 다시 그립니다.
  const loadPercent = useGridStore((state) => Math.round(state.load.score * 100));
  const over = useGridStore(selectOver);
  const overReasons = useGridStore((state) => describeReasons(state.load));
  // NPC가 사용자를 멈춘 뒤의 TV 조작 잠금과, NPC의 상태
  const locked = useGridStore(selectLocked);
  // 원작 홀 시기(프롤로그 ~ 2022)에는 미래 세계의 TV가 숨겨져 있어 메뉴로 줌인하지 않습니다.
  const future = useGridStore((state) => state.era.progress >= FUTURE_START);
  const lockedUntil = useGridStore((state) => state.lockedUntil);
  const npcAlert = useGridStore((state) => state.npc.alert);
  const npcTalking = useGridStore((state) => state.npcTalking);
  const unfocus = useGridStore((state) => state.unfocus);
  const setFull = useGridStore((state) => state.setFull);
  const powerOn = useGridStore((state) => state.powerOn);
  const powerOff = useGridStore((state) => state.powerOff);
  // 불러오는 동안과 인트로 중에는 HUD를 숨기고(globals.css) 포커스·클릭도 받지 않습니다(inert). 끝나면 서서히 나타납니다.
  const stage = useGridStore((state) => state.stage);
  const shifting = useGridStore((state) => state.shift !== "idle" || state.escape === "running");
  const breakable = useGridStore((state) => state.breakable);
  const occupied = useGridStore((state) => state.occupied);
  const touch = useTouch();
  const words = useGuideWords();
  // GUIDE의 말: 말풍선과 같은 줄(lib/guide의 advanceTalk). 줄이 없으면 짧은 안내(guideLine)
  const guideSay = useGridStore((state) => state.guideSay);
  const npcWords = guideSay?.text ?? guideLine({ escape: words.escape, noise: words.noise, broke: words.broke, atAntenna: words.antenna });
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  // 상태 정보와 키 안내를 켜고 끄는 것. 처음 값은 기본값(정적 HTML과 같음)이고, 붙은 뒤 이 방문자가 저장해 둔 값으로 바꿉니다.
  const hud = useGridStore((state) => state.hud);
  const setHud = useGridStore((state) => state.setHud);
  const { activateTv, stepBack, backToGrid } = useGridNavigation();
  const topRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLElement>(null);
  useHudInsets(topRef, bottomRef);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLElement>(null);
  const [urlModalOpen, setUrlModalOpen] = useState(false);
  // TV 목록·Feed URL 대화상자·손짓 안내가 열려 있는 동안은 줌인한 YouTube 플레이어를 내립니다(판이 플레이어 앞에 오지 않게).
  usePlayerCover(menuOpen || urlModalOpen || onboardingOpen);
  const menuId = useId();
  /** 전체 화면이 마지막으로 풀린 시각. 같은 ESC가 줌인까지 풀어 버리지 않게 하는 데 씁니다. */
  const fullscreenExitedAt = useRef(-Infinity);

  // 줌인한 TV가 있으면 그것을, 걷는 동안에는 커서가 가리키거나 캐릭터 앞에 있는 TV를 보여 줍니다.
  const focused = findTv(focusedId);
  // 고장 난 TV는 C의 대상이 아니지만, 앞에 서거나 커서를 올리면 고장이라고 알려야 하므로 안내에는 나옵니다.
  // C의 대상이 GUIDE면 커서 아래의 TV보다 GUIDE의 이름(lib/hint의 plateTarget)
  const plate = plateTarget({ focused: focusedId, hovered: hoveredId, nearby: nearbyId, blocked: blockedId }, NPC_ID, (id) => findTv(id) !== undefined);
  const target = plate?.kind === "tv" ? findTv(plate.id) : undefined;
  const nearby = focused ? undefined : findTv(nearbyId);
  const blocked = focused ? undefined : findTv(blockedId);
  // C 키(터치에서는 상호작용 버튼)의 대상이 TV가 아니라 NPC일 때
  const nearNpc = !focused && nearbyId === NPC_ID;
  const interactHint = nearNpc
    ? "Talk — GUIDE"
    : locked
      ? "Locked — TV 조작 잠금"
      : nearby
        ? `Zoom In — ${nearby.kind === "tower" ? nearby.codeName : nearby.label}`
        : blocked
          ? "Broken — 고장 난 화면"
          : "Zoom In at a Screen";
  const targetScreen = useGridStore((state) => (target ? state.screens[target.id] : undefined));
  // YouTube 썸네일이 실제로 보이는 때만 이름표에 영상 제목을 적음(캡처 모드·홀 시기·효과 구간에는 우리 그림이 보임)
  const youtubeShown = useGridStore((state) => state.era.progress >= FUTURE_START && target !== undefined && selectTvThumbnailsShown(state, target.kind));
  const focusedOff = useGridStore((state) => (focusedId ? state.screens[focusedId]?.kind === "off" : false));
  // Feed URL의 대상: 버튼이 줌인한 TV의 조작 띠에만 있어 늘 그 TV입니다(nearby·고르기는 대화상자가 따로 열릴 때를 위해 남김).
  const feedTarget = focused ?? nearby ?? null;
  // 줌인한 TV에 지금 YouTube를 띄울 수 없으면(노이즈 장면부터, 필드 TV는 탈출이 끝나기 전까지) 영상 주소 버튼을 끄고 까닭을 적음
  const pasteBlocked = useGridStore((state) => (focused ? selectPasteBlock(state, focused.kind) : null));
  const pasteNote =
    pasteBlocked === "capture"
      ? "캡처 모드에서는 YouTube 영상을 띄우지 않습니다"
      : pasteBlocked === "stale"
        ? "영상 목록이 오래되어 지금은 YouTube 영상을 띄우지 않습니다"
        : pasteBlocked === "effects"
          ? focused?.kind === "field"
            ? "노이즈 구간부터는 YouTube 영상을 띄우지 않습니다 · 이전 시기로 올라가거나 안테나의 신호를 끊으면 바꿀 수 있습니다"
            : "노이즈 구간부터는 YouTube 영상을 띄우지 않습니다 · 이전 시기로 올라가면 바꿀 수 있습니다"
          : null;

  useEffect(() => {
    const saved = readHudPrefs(localStore);
    // 손가락 기기에는 상태 정보를 켜고 끌 버튼이 없습니다(I 키만). 예전 메뉴로 켜 둔 값이 남아 끌 수 없게 되지 않도록
    // 터치 기기에서는 처음에 늘 끈 채로 시작합니다(저장된 값은 고치지 않음). 키보드를 붙인 태블릿은 I로 켤 수 있습니다.
    const coarse = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
    setHud(coarse ? { ...saved, status: false } : saved);
  }, [setHud]);

  /** 상태 정보(I)·키 안내(K) 켜고 끄기. 저장에 실패해도(저장소 차단) 이번 방문 동안은 화면에 그대로 반영됩니다. */
  const toggleHud = useCallback(
    (name: keyof HudPrefs) => {
      const next = { ...useGridStore.getState().hud, [name]: !useGridStore.getState().hud[name] };
      setHud(next);
      writeHudPrefs(localStore, next);
    },
    [setHud],
  );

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

  // ESC는 가장 위에 열린 것부터 한 단계씩 닫습니다: 대화상자 → 메뉴 → Full → 줌인.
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
      } else if (event.code === HUD_MENU_KEY && TV_LIST_KEYBOARD && !event.repeat && !isTyping(event.target)) {
        // TV 빠른 목록. HUD가 숨거나 막힌 동안(불러오기·인트로·미래 장면·탈출 결말)에는 받지 않습니다(HUD의 inert와 같음).
        const state = useGridStore.getState();
        if (state.stage !== "ready" || state.shift !== "idle" || state.escape === "running") return;
        event.preventDefault();
        setMenuOpen((open) => !open);
      } else if (Object.hasOwn(HUD_TOGGLE_KEYS, event.code) && !event.repeat && !isTyping(event.target)) {
        // HUD가 숨어 있는 동안(불러오기·인트로)에는 받지 않습니다.
        if (useGridStore.getState().stage !== "ready") return;
        toggleHud(HUD_TOGGLE_KEYS[event.code]);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen, stepBack, toggleFull, toggleHud]);

  // TV 목록을 열면 첫 항목(누를 수 없으면 목록 자체)으로 포커스를 옮겨 키보드로 바로 고르게 합니다.
  // 닫히면 포커스가 목록 안에 있었을 때만 연 곳으로 되돌립니다(숨은 목록에 포커스가 남아 길을 잃지 않게).
  useEffect(() => {
    if (!menuOpen) return;
    const nav = menuRef.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const first = nav?.querySelector<HTMLButtonElement>("button:not(:disabled)");
    (first ?? nav)?.focus({ preventScroll: true });
    return () => {
      const active = document.activeElement;
      const lost = !active || active === document.body || (nav?.contains(active) ?? false);
      if (lost && opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [menuOpen]);

  return (
    <div
      className="hud-safe pointer-events-none fixed inset-0 z-10 flex flex-col justify-between text-xs"
      data-mode={mode}
      data-load={over ? "over" : "ok"}
      data-lock={locked ? "on" : "off"}
      data-stage={stage}
      data-shift={shifting ? "on" : "off"}
      inert={stage !== "ready" || shifting}
    >
      {/* 차단기 쪽 화면 끝 화살표: 차단기가 화면 밖일 때만 */}
      <GuideArrow />
      {/* 카메라가 화면에 다가가는 방식의 Full 모드에서는 화면을 가리지 않게 머리말을 숨깁니다. */}
      <header className={`flex flex-col items-end gap-2 text-right ${full === "pose" ? "invisible" : ""}`}>
        {/* 이 묶음의 아래 끝이 --hud-top입니다(터치 기기에서 자막이 그 아래에 섬). 열린 메뉴는 자막 위를 덮으므로 넣지 않습니다. */}
        <div ref={topRef} className="flex flex-col items-end gap-2">
          {/* TV 목록 건너뛰기 버튼: 평소에는 보이지 않고, Tab으로 포커스하면 나타납니다. 화면 낭독기와 키보드 사용자가
              3D 조작 없이 TV에 닿는 길입니다(M 키와 같음). 자리를 차지하지 않도록 머리말 흐름 밖(absolute)에 섭니다. */}
          {TV_LIST_KEYBOARD && (
            <button
              type="button"
              className="hud-skip pointer-events-auto"
              aria-expanded={menuOpen}
              aria-controls={menuId}
              aria-keyshortcuts="M"
              onClick={() => setMenuOpen((open) => !open)}
            >
              {menuOpen ? "TV 목록 닫기" : "TV 목록으로 건너뛰기"} <kbd>M</kbd>
            </button>
          )}
          {/* 사이트 이름. 누르면 줌인을 풀고 페이지 맨 위(첫 시기)로 돌아갑니다. */}
          <button
            type="button"
            className="hud-wordmark pointer-events-auto"
            aria-label={`${SITE.wordmark} — 맨 위로`}
            onClick={(event) => {
              // 마우스·터치로 누른 뒤에는 포커스를 풀어, 다음 스페이스가 이 버튼을 다시 누르지 않고 점프가 되게 합니다.
              if (event.detail > 0) event.currentTarget.blur();
              unfocus();
              window.scrollTo({ top: 0, behavior: "instant" });
            }}
          >
            {/* 터치 기기는 글자 전체 대신 작은 표식. 둘 다 DOM에 두고 CSS가 고릅니다. */}
            <span className={PLACE_COARSE.wordmark === "mark" ? "hud-fine-only" : undefined}>{SITE.wordmark}</span>
            {PLACE_COARSE.wordmark === "mark" && (
              <span className="hud-wordmark-mark hud-coarse-only" aria-hidden="true">
                {SITE.mark}
              </span>
            )}
          </button>
          {TAGLINE !== null && (
            <p className={`hud-rule font-mono text-[0.65rem] tracking-[0.28em] text-studio-100 uppercase ${TAGLINE}`}>{SITE.tagline}</p>
          )}
          {/* YouTube 출처 표시(썸네일이 보이는 동안 로고)와 개인정보처리방침·YouTube 약관 링크.
              로고와 링크 모두 어느 기기에서도 이 띠에 남습니다(메뉴가 없어져 터치 기기의 링크도 로고 아래 작은 글자). */}
          {/* 손짓 안내 다시 보기(터치 기기만): 메뉴 대신 링크 줄 끝의 작은 "?" 하나. 데스크톱은 키 안내(K)가 그 몫이고,
              상태 정보는 버튼 없이 I 키로만 켜고 끕니다. */}
          <LegalLinks
            linksClassName={LEGAL_BAR}
            markHeight={touch ? 52 : 64}
            extra={
              HELP_BAR !== null && (
                <button
                  type="button"
                  className={`hud-toggle hud-help ${HELP_BAR}`}
                  aria-label="손짓 안내 다시 보기"
                  title="손짓 안내 다시 보기"
                  onClick={(event) => {
                    if (event.detail > 0) event.currentTarget.blur();
                    setOnboardingOpen(true);
                  }}
                >
                  <span aria-hidden="true">?</span>
                </button>
              )
            }
          />
          {/* 상태 정보: 칩을 나열하지 않고 판 하나에 두 줄로 묶습니다. 부하 초과는 이것을 숨겨도 배경(붉은 층)과 아래 알림으로 알립니다. */}
          {hud.status && (
            <ul className="hud-status" aria-label="시스템 상태">
              <li>
                <span className="hud-status-dot" aria-hidden="true" />
                Online
              </li>
              <li>Render {rendererBackend ?? "boot"}</li>
              <li>Mon {pad(FIELD_TVS.length)}</li>
              <li>Twr {future ? TOWER_TVS.length : ORIGINAL_TOWER.total}</li>
              <li data-streams={streamCount}>Live {pad(streamCount)}</li>
              {/* 부하 점수(한도 대비 %). 초과는 색과 함께 글자(Over)와 기호로도 알립니다. */}
              <li className="tabular-nums" data-load={over ? "over" : "ok"}>
                {over && <span aria-hidden="true">▲ </span>}
                Load {loadPercent}%{over ? " Over" : ""}
              </li>
              <li className="tabular-nums">
                <PositionReadout />
              </li>
            </ul>
          )}
          {/* 초과 사유, 조작 잠금, NPC의 대답. 상태 정보를 꺼도 늘 보입니다. 알림 영역은 늘 DOM에 두어, 내용이 생길 때 화면 낭독기가 읽게 합니다. */}
          <div role="status" className="flex flex-col items-end gap-2">
            {over && (
              <p className="hud-plate hud-alert" data-load="over">
                <span className="mr-1.5" aria-hidden="true">
                  ▲
                </span>
                Overload — {overReasons}
              </p>
            )}
            {locked && (
              <p className="hud-plate hud-alert" data-lock="on">
                <span className="mr-1.5" aria-hidden="true">
                  ■
                </span>
                Locked — TV 조작 잠금
                <span className="sr-only"> {NPC.lockMs / 1000}초</span>
                <LockCountdown until={lockedUntil} />
              </p>
            )}
            {npcTalking && (
              <p className="hud-plate hud-alert" data-npc="talking">
                {npcWords ? (
                  <>GUIDE — “{npcWords}”</>
                ) : (
                  <>
                    GUIDE — “…”<span className="sr-only"> 말없이 쳐다보기만 합니다</span>
                  </>
                )}
              </p>
            )}
          </div>
        </div>

        {/* TV 빠른 목록(키보드 전용). M 키나 건너뛰기 버튼으로 열고, M·ESC·닫기 버튼으로 닫습니다. */}
        <nav
          ref={menuRef}
          id={menuId}
          hidden={!menuOpen}
          tabIndex={-1}
          aria-label="TV 빠른 목록"
          className="hud-plate hud-menu pointer-events-auto"
        >
          <section>
            <h2>Monitors</h2>
            {!future && <p className="hud-menu-note">2026 시기(스크롤 끝)에서 열립니다</p>}
            <ul>
              {FIELD_TVS.map((tv) => (
                <li key={tv.id}>
                  <button
                    type="button"
                    className="hud-menu-item"
                    aria-current={focusedId === tv.id ? "true" : undefined}
                    disabled={locked || !future}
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
                  disabled={locked || !future}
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
          <button type="button" className="hud-menu-close" onClick={() => setMenuOpen(false)}>
            닫기 <kbd>M</kbd> · <kbd>ESC</kbd>
          </button>
        </nav>
      </header>

      {/* 이 묶음의 위 끝이 --hud-bottom입니다(데스크톱에서 자막이 그 위에 섬). */}
      <footer ref={bottomRef} className="flex flex-col items-start gap-2">
        {/* 처음 온 방문자에게 한 번: YouTube API Services 사용 · 약관 · 개인정보처리방침 */}
        <YouTubeNotice />
        {/* 줌인한 YouTube TV의 출처(로고·제목·YouTube에서 보기). 플레이어 위가 아니라 HUD 아래 띠에 둡니다. */}
        <FocusedYouTube titleOf={(videoId) => trends.find((item) => item.videoId === videoId)?.title} />
        {/* 지금 할 수 있는 일 한 줄(lib/hint). 터치 기기에서는 조작 버튼 위 가운데로 옮깁니다(globals.css). */}
        <ContextHint touch={touch} />
        {/* 앞에 있는 TV·NPC의 이름. 대상이 없으면 비워 두고(CSS가 숨김) 알림 영역만 남깁니다. 데스크톱에서는 왼쪽 위로 올립니다(globals.css). */}
        <p
          aria-live="polite"
          className="hud-plate hud-target border-l-2 border-l-(--accent) px-3 py-2"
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
              {targetScreen && (
                <span className="ml-3 text-studio-300 normal-case" data-screen={targetScreen.kind}>
                  [{describeScreen(targetScreen, trends, youtubeShown)}]
                </span>
              )}
            </>
          ) : nearNpc ? (
            <>
              <span className="text-white">NPC // GUIDE</span>
              <span className="ml-3 text-studio-300">안내자{npcAlert ? " · 경고 중" : ""}</span>
            </>
          ) : null}
        </p>
        {/* 걷는 동안의 조작 키. 넓은 화면에서만 보이고, 터치 기기에서는 TouchControls가 대신합니다(globals.css). K로 켜고 끕니다. */}
        {!focusedId && hud.keys && (
          <ul className="hud-keys hidden sm:flex" aria-label="조작 키">
            <li>
              <kbd>W</kbd>
              <kbd>A</kbd>
              <kbd>S</kbd>
              <kbd>D</kbd>
              {/* 방향키도 같은 이동(lib/input). 키캡 넷을 따로 그리면 띠가 약 6rem 길어져 한 키캡에 모읍니다. */}
              <span className="hud-keys-or" aria-hidden="true">
                /
              </span>
              <kbd className="hud-keys-arrows" title="방향키" aria-label="방향키">
                ←↑↓→
              </kbd>
              <span>Move</span>
            </li>
            {/* 시점: Q/E는 좌우, R/F는 위아래. A/D는 시점을 돌리지 않습니다. */}
            {/* 동작은 그림(components/ui/KeyIcons)으로. 낭독용 글자와 툴팁을 함께 둡니다. */}
            <li title="좌우로 돌기">
              <kbd>Q</kbd>
              <kbd>E</kbd>
              <TurnIcon />
              <span className="sr-only">Turn — 좌우로 돌기</span>
            </li>
            <li title="위아래로 보기">
              <kbd>R</kbd>
              <kbd>F</kbd>
              <LookIcon />
              <span className="sr-only">Look — 위아래로 보기</span>
            </li>
            <li title="달리기">
              <kbd>Shift</kbd>
              <RunIcon />
              <span className="sr-only">Run — 달리기</span>
            </li>
            {/* 휠(과 PageUp/PageDown)은 페이지 스크롤이고, 스크롤은 시기만 바꿉니다(카메라는 움직이지 않음). */}
            <li title="휠이나 PageUp, PageDown으로 시기를 바꿉니다">
              <kbd>Wheel</kbd>
              <span>Era</span>
              <span className="sr-only"> — 스크롤하면 시기가 바뀝니다</span>
            </li>
            {/* 타워는 밀려 나온 TV(디딤돌)를 더블점프로 밟고 오릅니다. 띠를 늘리지 않게 설명은 툴팁과 낭독용 글자로만 둡니다. */}
            <li title="더블점프. 타워에서 밀려 나온 TV를 밟고 오릅니다">
              <kbd>Space</kbd>
              <JumpIcon />
              <span className="hud-key-count" aria-hidden="true">×2</span>
              <span className="sr-only">Jump ×2 — 더블점프, 타워에서 밀려 나온 TV를 밟고 오릅니다</span>
            </li>
            {/* NPC 앞에서는 말 걸기, TV 앞에서는 줌인. 잠긴 동안에는 TV 앞에서도 켜지지 않습니다. */}
            <li
              data-active={nearNpc || (nearby && !locked) ? "true" : undefined}
              style={{ "--accent": nearNpc ? NPC.color.accent : nearby?.accentColor } as CSSProperties}
            >
              <kbd>C</kbd>
              <span>{interactHint}</span>
            </li>
            {/* 보이는 버튼이 없는 키: 상태 정보 I. TV 빠른 목록 M은 기능만 두고 키 안내에서는 뺐습니다(사용자 결정). */}
            <li title="상태 정보 보기 및 숨기기">
              <kbd>I</kbd>
              <span>Status</span>
            </li>
            {/* 깨기: 7b·7c에서 탑 화면 앞이나 안테나에서 X를 길게(깨기 0.9초, 끊기 1.5초: lib/escape의 holdSecondsFor). 대상이 없으면 흐리게 */}
            {/* 대상(탑 화면·안테나 차단기)이 있을 때만 보입니다. 늘 띄우면 눌러도 아무 일이 없는 키처럼 보였습니다. */}
            {future && breakable && (
              <li data-active={!occupied ? "true" : undefined} title="길게 눌러 깨기. 안테나에서는 신호 끊기">
                <kbd>X</kbd>
                <span>{breakable === "antenna" ? "Hold — 신호 끊기" : "Hold — 깨기"}</span>
              </li>
            )}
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
          {/* 영상 주소로 화면 바꾸기(Feed URL): 줌인한 TV의 조작 띠에서 전원 옆. 붙여 넣은 영상은 영상 확인 서버가 상태를
              조회해야 재생할 수 있어, 서버 주소(NEXT_PUBLIC_VIDEO_CHECK_URL)가 있을 때만 FEATURES.pasteUrl이 켜집니다. 대화상자가 열리면
              usePlayerCover가 플레이어를 내립니다. */}
          {focused && FEED_BAR !== null && (
            <button
              type="button"
              className={`hud-plate hud-button px-3 py-2 ${FEED_BAR}`}
              aria-haspopup="dialog"
              aria-describedby={pasteNote ? "hud-paste-note" : undefined}
              disabled={locked || pasteBlocked !== null}
              onClick={() => setUrlModalOpen(true)}
            >
              ▶ 영상 주소로 화면 바꾸기
            </button>
          )}
          {/* 버튼이 꺼진 까닭. 지금은 바꿔도 우리 그림만 보여 버그처럼 보이므로 글자로 알립니다(플레이어가 없는 동안이라 가리지 않음). */}
          {focused && FEED_BAR !== null && pasteNote && (
            <p id="hud-paste-note" className="hud-plate hud-paste-note px-3 py-2" role="status">
              {pasteNote}
            </p>
          )}
          {/* 키 안내 켜고 끄기(K). 걷는 동안 데스크톱에서만 보입니다(터치 기기에는 키 안내가 없음). */}
          {!focusedId && (
            <button
              type="button"
              className="hud-toggle hud-keys-toggle"
              aria-pressed={hud.keys}
              aria-keyshortcuts="K"
              title={hud.keys ? "조작 키 안내 숨기기 (K)" : "조작 키 안내 보기 (K)"}
              onClick={(event) => {
                if (event.detail > 0) event.currentTarget.blur();
                toggleHud("keys");
              }}
            >
              Keys <kbd>K</kbd>
            </button>
          )}
          {/* 줌인한 동안의 Full과 나가기는 터치 기기에서 TouchControls의 큰 버튼이 맡으므로, 거기서는 이 둘을 숨깁니다
              (hud-touch-dup). */}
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
          {focusedId && (
            <button
              type="button"
              className="hud-plate hud-button hud-touch-dup px-3 py-2 text-white"
              onClick={backToGrid}
            >
              나가기 / 필드로 <kbd className="ml-2 font-mono text-studio-300">ESC</kbd>
            </button>
          )}
        </div>
      </footer>

      {/* 터치 화면용 조작(조이스틱, 점프, 상호작용, 줌인 중의 Full·나가기). 메뉴나 대화상자가 열려 있으면 그 위를 덮지 않게 뺍니다. */}
      {!menuOpen && !urlModalOpen && <TouchControls onToggleFull={toggleFull} onExit={backToGrid} />}

      {FEATURES.pasteUrl && urlModalOpen && <UrlInputModal target={feedTarget} onClose={() => setUrlModalOpen(false)} />}
      <LockBanner touch={touch} />
      <Onboarding touch={touch} reopen={onboardingOpen} onClose={() => setOnboardingOpen(false)} />
    </div>
  );
}
