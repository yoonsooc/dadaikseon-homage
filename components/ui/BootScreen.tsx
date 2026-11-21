"use client";

import { useEffect, useState, type CSSProperties } from "react";
import Link from "next/link";
import { BOOT } from "@/config/world";
import { BOOT_LABELS, BOOT_STEPS, bootProgress, bootVerdict } from "@/lib/boot";
import { IntroInputGate, shouldPlayIntro, type GateVerdict } from "@/lib/intro";
import { useGridStore } from "@/lib/store";

interface BootScreenProps {
  /** 3D를 쓸 수 없을 때 안내에 적는 글 목록 */
  posts: { slug: string; title: string }[];
}

/**
 * 불러오기 화면과 인트로의 건너뛰기.
 * 정적 HTML에 처음부터 들어 있어(클라이언트 컴포넌트도 빌드 때 첫 모습을 그림) JS가 늦게 와도 빈 화면이 보이지 않고,
 * 색은 <head>의 하늘 스크립트가 심은 --sky-0~3·data-sky-tone을 그대로 씁니다.
 * 장면 쪽(SceneRoot)이 단계마다 스토어에 시각을 적으면(markBoot), 여기서 준비를 판정해 인트로나 조작 단계로 넘깁니다.
 */
export function BootScreen({ posts }: BootScreenProps) {
  const marks = useGridStore((state) => state.boot.marks);
  const failed = useGridStore((state) => state.boot.failed);
  const stage = useGridStore((state) => state.stage);
  const [timedOut, setTimedOut] = useState(false);
  /** 사라지는 전환이 끝나 DOM에서 숨겼는지 */
  const [gone, setGone] = useState(false);
  const progress = bootProgress(marks);
  const verdict = bootVerdict(marks, failed !== null, timedOut ? BOOT.timeoutMs : 0, BOOT.timeoutMs);
  const covering = stage === "boot" || verdict === "failed";

  // 인트로를 재생할지는 처음에 한 번 정합니다(주소와 동작 줄이기 설정). 카메라는 이 값을 보고 불러오는 동안 시작 구도에 섭니다.
  useEffect(() => {
    useGridStore.getState().planIntro(
      shouldPlayIntro({
        pathname: window.location.pathname,
        search: window.location.search,
        reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      }),
    );
    const timer = window.setTimeout(() => setTimedOut(true), BOOT.timeoutMs);
    return () => window.clearTimeout(timer);
  }, []);

  // 준비되면(또는 시간 상한에 렌더러만이라도 떴으면) 인트로로, 인트로가 없으면 바로 조작 단계로 넘어갑니다.
  // 실패해도 조작 단계로 둡니다. 그래야 HUD의 메뉴가 열려 3D 없이 TV와 글에 닿을 수 있습니다.
  useEffect(() => {
    const store = useGridStore.getState();
    if (store.stage !== "boot" || verdict === "loading") return;
    store.setStage(verdict !== "failed" && store.introPlanned ? "intro" : "ready");
  }, [verdict]);

  // <html data-boot>: 검증 스크립트가 읽습니다(boot | intro | ready | failed).
  useEffect(() => {
    document.documentElement.dataset.boot = verdict === "failed" ? "failed" : stage;
  }, [stage, verdict]);

  // 사라지는 전환이 끝나면 hidden으로 숨겨, 화면 낭독기와 포인터가 지나간 덮개를 만나지 않게 합니다.
  useEffect(() => {
    if (covering) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => setGone(true), reduced ? 0 : BOOT.fadeMs);
    return () => window.clearTimeout(timer);
  }, [covering]);

  // 인트로 동안의 입력: window의 캡처 단계에서 다른 처리기(캐릭터 키, HUD 단축키, 장면의 클릭, 터치 조작)보다 먼저 받습니다.
  // 아무 키·클릭·탭이나 인트로를 건너뛰고, 그 입력은 조작으로 넘기지 않습니다(lib/intro의 IntroInputGate).
  useEffect(() => {
    const gate = new IntroInputGate();
    const stageNow = () => useGridStore.getState().stage;
    const apply = (result: GateVerdict, event: Event) => {
      if (result === "pass") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (result === "skip" && stageNow() === "intro") useGridStore.getState().setStage("ready");
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return; // 브라우저 단축키는 그대로
      apply(gate.keyDown(event.code, event.repeat, stageNow()), event);
    };
    const onKeyUp = (event: KeyboardEvent) => void gate.keyUp(event.code);
    const onPointerDown = (event: PointerEvent) => apply(gate.pointerDown(event.pointerId, stageNow()), event);
    const onPointerUp = (event: PointerEvent) => apply(gate.pointerUp(event.pointerId, event.timeStamp), event);
    const onClick = (event: MouseEvent) => apply(gate.click(event.timeStamp), event);
    // 창이 포커스를 잃으면 포인터 기억만 비웁니다. 키 기억은 남겨 둡니다: 남은 키는 같은 키를 새로 누르면 지워지므로 해가 없고,
    // 지우면 포커스가 잠깐 흔들린 사이(자동화 창 등)에 누르고 있던 키의 반복이 이동으로 새어 나갑니다.
    const onBlur = () => gate.releasePointers();
    const listeners = [
      ["keydown", onKeyDown],
      ["keyup", onKeyUp],
      ["pointerdown", onPointerDown],
      ["pointerup", onPointerUp],
      ["click", onClick],
    ] as const;
    for (const [type, listener] of listeners) window.addEventListener(type, listener as EventListener, true);
    window.addEventListener("blur", onBlur);
    return () => {
      for (const [type, listener] of listeners) window.removeEventListener(type, listener as EventListener, true);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  const state = verdict === "failed" ? "failed" : covering ? "loading" : "done";
  const currentLabel = progress.current ? BOOT_LABELS[progress.current] : "Ready";

  return (
    <>
      <div className="boot-screen" data-state={state} hidden={gone && !covering}>
        <div className="boot-card">
          <p className="boot-wordmark" aria-hidden="true">
            GRID SYSTEM
          </p>
          {state === "failed" ? (
            <div className="boot-panel boot-failure hud-plate" role="alert">
              <p className="text-white">3D SCENE UNAVAILABLE</p>
              <p className="boot-note">
                이 브라우저에서 3D 장면(WebGPU·WebGL2)을 시작하지 못했습니다. 오른쪽 위 <strong>≡ Menu</strong>나 아래 글
                목록에서 모든 글을 읽을 수 있습니다.
              </p>
              <ul className="boot-links">
                {posts.map((post) => (
                  <li key={post.slug}>
                    <Link href={`/posts/${post.slug}`}>{post.title}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="boot-panel hud-plate">
              <p className="boot-head">
                <span>Boot sequence</span>
                <span className="tabular-nums">
                  {progress.done}/{progress.total}
                </span>
              </p>
              <div
                className="boot-bar"
                role="progressbar"
                aria-label="3D 장면 불러오기"
                aria-valuemin={0}
                aria-valuemax={progress.total}
                aria-valuenow={progress.done}
                aria-valuetext={`${progress.done}/${progress.total} — ${currentLabel}`}
                style={{ "--boot-ratio": progress.ratio } as CSSProperties}
              >
                <span />
              </div>
              <ol className="boot-steps">
                {BOOT_STEPS.map((step) => {
                  const done = marks[step] !== undefined;
                  const current = progress.current === step;
                  return (
                    <li key={step} data-done={done ? "true" : undefined} data-current={current ? "true" : undefined}>
                      <span className="boot-mark" aria-hidden="true">
                        {done ? "[OK]" : current ? "[..]" : "[  ]"}
                      </span>
                      {BOOT_LABELS[step]}
                    </li>
                  );
                })}
              </ol>
              {/* 단계가 바뀔 때마다 화면 낭독기가 한 번 읽습니다. */}
              <p className="sr-only" aria-live="polite">
                {progress.current ? `3D 장면 불러오는 중: ${currentLabel}` : "3D 장면 준비 완료"}
              </p>
            </div>
          )}
        </div>
      </div>
      {stage === "intro" && (
        <p className="intro-skip hud-plate" role="status">
          <span className="intro-skip-key" aria-hidden="true">
            Press any key to skip
          </span>
          <span className="intro-skip-tap" aria-hidden="true">
            Tap to skip
          </span>
          <span className="sr-only">시작 연출 중입니다. 아무 키나 누르거나 화면을 누르면 건너뜁니다.</span>
        </p>
      )}
    </>
  );
}
