"use client";

import { useEffect, useRef, useState } from "react";
import { breakSignals } from "@/components/canvas/escapeSignals";
import { FUTURE_START } from "@/lib/eraTower";
import { TOUCH_HUD } from "@/config/world";
import { contextHint, type Hint } from "@/lib/hint";
import { hintVisible } from "@/lib/touchHud";
import { readOnboardingSeen, writeOnboardingSeen } from "@/lib/hudPrefs";
import { NPC_ID } from "@/lib/npc";
import { NOISE_START, QUIET_START } from "@/lib/noise";
import { canControl, selectMode, useGridStore } from "@/lib/store";
import { findTv } from "@/lib/tvs";

// 친절한 HUD 조각: 지금 할 수 있는 일을 한 줄로 알리는 안내 줄, 길게 누르기의 둥근 게이지, 봇 점령의 잠금 알림,
// 처음 온 터치 방문자의 손짓 안내 세 장. 판정은 lib/hint(순수 함수), 저장은 lib/hudPrefs(localStorage를 try/catch로).

/** 터치(굵은 포인터)가 주 입력인지. 처음 그릴 때는 false(정적 HTML과 같음)이고 붙은 뒤 실제 값으로 바꿉니다. */
export function useTouch(): boolean {
  const [touch, setTouch] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(pointer: coarse)");
    const update = () => setTouch(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return touch;
}

/** 지금의 안내(lib/hint의 contextHint)에 넣을 값을 스토어에서 고릅니다. 바뀔 때만 다시 그립니다. */
function useHint(touch: boolean): Hint | null {
  const control = useGridStore((state) => canControl(state));
  const mode = useGridStore(selectMode);
  const occupied = useGridStore((state) => state.occupied);
  const future = useGridStore((state) => state.era.progress >= FUTURE_START);
  const noise = useGridStore((state) => state.era.progress >= NOISE_START);
  const quiet = useGridStore((state) => state.era.progress >= QUIET_START || state.escape === "done");
  const nearNpc = useGridStore((state) => state.nearbyId === NPC_ID);
  const zoomable = useGridStore((state) => state.nearbyId !== null && state.nearbyId !== NPC_ID && findTv(state.nearbyId) !== undefined);
  const tvLocked = useGridStore((state) => state.lockedUntil > 0);
  const blocked = useGridStore((state) => state.blockedId !== null);
  const breakable = useGridStore((state) => state.breakable);
  return contextHint({ control, touch, mode, occupied, future, noise, quiet, nearNpc, zoomable, tvLocked, blocked, breakable });
}

/**
 * 조작 위의 한 줄 안내. 새 동작이 생기면(안내가 바뀜) 1.4초 동안 강조합니다(동작 줄이기에서는 움직임 없이 색만).
 * 화면 낭독기에는 바뀔 때 한 번 읽힙니다(aria-live polite).
 */
export function ContextHint({ touch }: { touch: boolean }) {
  const hint = useHint(touch);
  const [fresh, setFresh] = useState(false);
  // 터치 기기에서는 같은 안내가 몇 초 떠 있으면 숨깁니다(lib/touchHud의 hintVisible). 안내가 바뀌면 다시 뜹니다.
  const [stale, setStale] = useState<string | null>(null);
  useEffect(() => {
    const id = hint?.id ?? null;
    if (!id || hintVisible(Infinity, touch, TOUCH_HUD.hintMs)) return;
    const timer = window.setTimeout(() => setStale(id), TOUCH_HUD.hintMs);
    return () => {
      window.clearTimeout(timer);
      setStale(null);
    };
  }, [hint?.id, touch]);
  const last = useRef<string | null>(null);
  useEffect(() => {
    const id = hint?.id ?? null;
    if (id === last.current) return;
    const first = last.current === null;
    last.current = id;
    if (!id || first) return;
    setFresh(true);
    const timer = window.setTimeout(() => setFresh(false), 1400);
    return () => window.clearTimeout(timer);
  }, [hint?.id]);
  return (
    <p
      className="hud-hint"
      aria-live="polite"
      data-fresh={fresh ? "true" : undefined}
      data-stale={hint && stale === hint.id ? "true" : undefined}
      hidden={!hint}
      data-hint={hint?.id}
    >
      {hint && (
        <>
          {hint.keys && <kbd className="hud-hint-keys">{hint.keys}</kbd>}
          <span>{hint.text}</span>
          {(hint.id === "break" || hint.id === "break-only" || hint.id === "antenna") && <HoldGauge />}
        </>
      )}
    </p>
  );
}

/** 길게 누르기의 둥근 게이지. 매 프레임 바뀌는 값이라 React를 거치지 않고 CSS 변수(--gauge)만 고칩니다. */
export function HoldGauge({ className = "hold-gauge" }: { className?: string }) {
  const ring = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let frame = 0;
    const paint = () => {
      const value = breakSignals.hold.value;
      ring.current?.style.setProperty("--gauge", value.toFixed(3));
      if (ring.current) ring.current.dataset.held = value > 0 ? "true" : "false";
      frame = requestAnimationFrame(paint);
    };
    frame = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(frame);
  }, []);
  return <span ref={ring} className={className} aria-hidden="true" />;
}

/** 봇 점령의 잠금 알림: 위로 밀어(휠을 올려) 7b 앞으로 돌아가야 풀립니다. */
export function LockBanner({ touch }: { touch: boolean }) {
  const occupied = useGridStore((state) => state.occupied);
  if (!occupied) return null;
  return (
    <div className="hud-lock-banner" role="alert">
      <span className="hud-lock-arrow" aria-hidden="true">
        ↑
      </span>
      <span>
        <strong>봇에게 둘러싸였습니다</strong>
        <span className="hud-lock-sub">{touch ? "위로 밀어 이전 시기로" : "휠을 올려 이전 시기로"} · 걷기, 점프, 깨기가 잠겼습니다</span>
      </span>
    </div>
  );
}

const CARDS = [
  { icon: "◉", title: "왼쪽 끌기 = 걷기", body: "왼쪽 아래 원을 끌면 걷고, 끝까지 밀면 달립니다." },
  { icon: "✚", title: "방향 패드 = 둘러보기", body: "오른쪽 아래 십자를 누르고 있으면 시점이 위아래, 좌우로 돕니다." },
  { icon: "↕", title: "세로 밀기 = 시기 바꾸기", body: "화면을 위아래로 밀거나 오른쪽 위 ▲▼를 누르면 1988부터 2026까지 시기가 바뀝니다." },
] as const;

const localStore = () => window.localStorage;

/**
 * 처음 온 터치 방문자의 손짓 안내 세 장. 누르면 다음 장, 마지막 장을 누르면 닫히고 다시 뜨지 않습니다(localStorage, 막혀 있어도 동작).
 * 메뉴의 "손짓 안내"로 다시 엽니다(open이 참). 열린 동안에는 버튼에 포커스가 가고 Esc로 닫힙니다.
 */
export function Onboarding({ touch, reopen, onClose }: { touch: boolean; reopen: boolean; onClose: () => void }) {
  const stage = useGridStore((state) => state.stage);
  const [step, setStep] = useState(0);
  const [auto, setAuto] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  // 장면이 먼저 보이도록 조작이 풀리고 조금 뒤에 띄움
  useEffect(() => {
    if (!touch || stage !== "ready" || readOnboardingSeen(localStore)) return;
    const timer = window.setTimeout(() => setAuto(true), 600);
    return () => window.clearTimeout(timer);
  }, [touch, stage]);
  const open = reopen || auto;
  useEffect(() => {
    if (open) button.current?.focus({ preventScroll: true });
  }, [open, step]);
  const close = () => {
    writeOnboardingSeen(localStore);
    setAuto(false);
    setStep(0);
    onClose();
  };
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      close();
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  });
  if (!open) return null;
  const card = CARDS[step];
  const last = step === CARDS.length - 1;
  const next = () => (last ? close() : setStep(step + 1));
  return (
    <div className="onboarding" role="dialog" aria-modal="true" aria-labelledby="onboarding-title" onClick={next}>
      <div className="onboarding-card">
        <span className="onboarding-icon" aria-hidden="true">
          {card.icon}
        </span>
        <p className="onboarding-step">
          {step + 1} / {CARDS.length}
        </p>
        <h2 id="onboarding-title">{card.title}</h2>
        <p>{card.body}</p>
        <button
          ref={button}
          type="button"
          className="onboarding-next"
          onClick={(event) => {
            event.stopPropagation();
            next();
          }}
        >
          {last ? "시작하기" : "다음"}
        </button>
        {!last && (
          <button
            type="button"
            className="onboarding-skip"
            onClick={(event) => {
              event.stopPropagation();
              close();
            }}
          >
            건너뛰기
          </button>
        )}
      </div>
    </div>
  );
}

/** NPC에게 말을 걸었을 때 지금 들려줄 짧은 말(7b·탈출). 없으면 null(예전처럼 "…") */
export function useGuideWords(): { escape: "idle" | "running" | "done"; noise: boolean; broke: boolean; antenna: boolean } {
  const escape = useGridStore((state) => state.escape);
  const noise = useGridStore((state) => state.era.progress >= NOISE_START);
  const broke = useGridStore((state) => state.broke);
  const antenna = useGridStore((state) => state.breakable === "antenna");
  return { escape, noise, broke, antenna };
}
