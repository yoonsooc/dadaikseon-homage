"use client";

import { useEffect, useSyncExternalStore, type MouseEvent } from "react";
import { ERA_FINAL_MOTION } from "@/config/era";
import { minimizeMotion } from "@/lib/eraFinal";

/**
 * 마지막 구간(질문과 메시지 원문)의 글 판을 최소화하고 되살리는 버튼 둘(Phase 17h, 17c·17e의 화살표 하나를 바꿈).
 * - `EraFinalMinimize`: 판 안 오른쪽 위의 "— 최소화". 누르면 판이 줄어들며 "질문 보기" 버튼 자리로 날아가 사라집니다(약 0.36초,
 *   계산은 lib/eraFinal의 minimizeMotion). 그래서 방문자가 되살리는 버튼의 자리를 봅니다.
 * - `EraFinalRestore`: 판을 최소화한 동안만 보이는 "질문 보기 ▲" 알약(17e에서 잰 자리: 데스크톱 오른쪽 아래, 터치는 조이스틱 위).
 *   누르면 버튼 자리에서 판이 거꾸로 커지며 돌아옵니다.
 * 동작 줄이기에서는 움직이지 않고 바로 숨기거나 보이며, 최소화하면 되살리는 버튼을 잠깐 밝힙니다.
 * 상태는 <html data-era-final="off">로 적고 globals.css가 판을 숨깁니다. 기본은 켬이고, 새로 고침하면 다시 켜집니다.
 * 키보드로 누르면 포커스가 최소화 뒤에는 "질문 보기"로, 되살린 뒤에는 판 안의 최소화 버튼으로 옮겨 갑니다. 마우스·터치로 누르면
 * 포커스를 풀어 다음 스페이스(점프)가 버튼을 다시 누르지 않게 합니다(17c 규칙).
 */

let open = true;
const listeners = new Set<() => void>();
function setOpen(next: boolean) {
  open = next;
  listeners.forEach((listener) => listener());
}
function useOpen(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => open,
    () => true,
  );
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const panelOf = () => document.getElementById("era-final");
const restoreOf = () => document.querySelector<HTMLButtonElement>(".era-final-restore");
const minimizeOf = () => document.querySelector<HTMLButtonElement>(".era-final-minimize");

/** 움직이는 동안 CSS의 opacity·visibility 전환을 끄는 표시(움직임과 전환이 겹쳐 판이 한 번 번쩍이지 않게) */
function marking(on: boolean) {
  const root = document.documentElement;
  if (on) root.dataset.eraFinalAnim = "on";
  else delete root.dataset.eraFinalAnim;
}

let running: Animation | null = null;

/**
 * 움직임을 돌리고 끝나면 then을 부름. 창이 가려져 문서 시계가 느려져도(검증 중 실측: 0.7초 뒤에도 끝나지 않음) 상태가 어중간하게 남지 않게,
 * 정한 시간 + 여유가 지나면 움직임을 끝으로 보냅니다.
 */
function play(panel: HTMLElement, keyframes: Keyframe[], options: KeyframeAnimationOptions, then: (animation: Animation) => void) {
  const animation = panel.animate(keyframes, { duration: ERA_FINAL_MOTION.ms, ...options });
  running = animation;
  const guard = window.setTimeout(() => animation.playState !== "finished" && animation.playState !== "idle" && animation.finish(), ERA_FINAL_MOTION.ms + 200);
  animation.onfinish = () => {
    window.clearTimeout(guard);
    then(animation);
  };
}

function minimize(keyboard: boolean) {
  const panel = panelOf();
  const restore = restoreOf();
  running?.cancel();
  running = null;
  const done = () => {
    marking(false);
    if (keyboard) restore?.focus({ preventScroll: true });
  };
  if (!panel || !restore || reducedMotion() || typeof panel.animate !== "function") {
    setOpen(false);
    // 동작 줄이기: 움직임 대신 되살리는 버튼을 잠깐 밝혀 자리를 알림
    if (restore) {
      restore.dataset.flash = "on";
      window.setTimeout(() => delete restore.dataset.flash, ERA_FINAL_MOTION.flashMs);
    }
    done();
    return;
  }
  const motion = minimizeMotion(panel.getBoundingClientRect(), restore.getBoundingClientRect());
  marking(true);
  panel.style.transformOrigin = motion.origin;
  play(
    panel,
    [
      { transform: "none", opacity: 1 },
      { transform: motion.transform, opacity: 0.15 },
    ],
    { easing: "cubic-bezier(0.4, 0, 0.7, 0.2)", fill: "forwards" },
    (animation) => {
      setOpen(false);
      // 숨김(React가 <html>에 적음)이 적용된 뒤 움직임을 지움(지우는 순간 판이 제자리에 한 번 보이지 않게)
      window.setTimeout(() => {
        if (running === animation) {
          animation.cancel();
          running = null;
        }
        done();
      }, 50);
    },
  );
}

function restoreFrom(keyboard: boolean) {
  const panel = panelOf();
  const restore = restoreOf();
  running?.cancel();
  running = null;
  const done = () => {
    marking(false);
    if (keyboard) minimizeOf()?.focus({ preventScroll: true });
  };
  if (!panel || !restore || reducedMotion() || typeof panel.animate !== "function") {
    setOpen(true);
    done();
    return;
  }
  // 숨긴 판도 자리는 그대로라(visibility) 지금 잴 수 있음. 버튼 자리의 모습에서 시작해(fill backwards) 판을 보이게 함
  const motion = minimizeMotion(panel.getBoundingClientRect(), restore.getBoundingClientRect());
  marking(true);
  panel.style.transformOrigin = motion.origin;
  play(
    panel,
    [
      { transform: motion.transform, opacity: 0.15 },
      { transform: "none", opacity: 1 },
    ],
    { easing: "cubic-bezier(0.3, 0.8, 0.6, 1)", fill: "backwards" },
    (animation) => {
      if (running === animation) running = null;
      done();
    },
  );
  setOpen(true);
}

/** 판을 <html data-era-final>에 적음(두 버튼이 함께 씀). 판 안의 최소화 버튼이 맡습니다. */
function useFinalAttribute(value: boolean) {
  useEffect(() => {
    const root = document.documentElement;
    if (value) delete root.dataset.eraFinal;
    else root.dataset.eraFinal = "off";
  }, [value]);
  useEffect(
    () => () => {
      delete document.documentElement.dataset.eraFinal;
      marking(false);
    },
    [],
  );
}

const keyboardPress = (event: MouseEvent<HTMLButtonElement>) => {
  if (event.detail > 0) {
    event.currentTarget.blur();
    return false;
  }
  return true;
};

/** 판 안 오른쪽 위의 최소화 버튼 */
export function EraFinalMinimize() {
  const shown = useOpen();
  useFinalAttribute(shown);
  return (
    <button
      type="button"
      className="hud-toggle era-final-minimize"
      aria-controls="era-final"
      aria-expanded={shown}
      aria-label="질문 최소화"
      title="질문 최소화"
      onClick={(event) => minimize(keyboardPress(event))}
    >
      <span aria-hidden="true">—</span>
      <span aria-hidden="true">최소화</span>
    </button>
  );
}

/** 최소화한 동안 보이는 "질문 보기" 알약 */
export function EraFinalRestore() {
  const shown = useOpen();
  return (
    <button
      type="button"
      className="hud-toggle era-final-restore"
      aria-controls="era-final"
      aria-expanded={shown}
      aria-label="질문 보기"
      title="질문 보기"
      tabIndex={shown ? -1 : undefined}
      onClick={(event) => restoreFrom(keyboardPress(event))}
    >
      <span aria-hidden="true">질문 보기</span>
      {/* U+FE0E: 휴대폰에서 그림 문자로 바뀌지 않게 글자 모양으로 고정 */}
      <span className="era-final-restore-arrow" aria-hidden="true">
        {"▲︎"}
      </span>
    </button>
  );
}
