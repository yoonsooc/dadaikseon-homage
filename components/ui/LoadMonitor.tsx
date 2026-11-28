"use client";

import { useEffect } from "react";
import { sceneLoop } from "@/components/canvas/playerBody";
import { selectThumbnailsShown } from "@/components/canvas/youtubeGate";
import { LOAD } from "@/config/load";
import {
  INITIAL_LOAD_MEMORY,
  createFrameTracker,
  evaluateLoad,
  frameLimitMs,
  liveStreamCount,
  loadMuted,
  parseLoadForce,
  realLoadScore,
  sceneLoadForce,
  streamLimit,
  type PressureState,
} from "@/lib/load";
import { noiseAt } from "@/lib/noise";
import { useGridStore } from "@/lib/store";

// TypeScript의 DOM 타입에 아직 없는 것들: Compute Pressure API와 Chromium 전용 값
interface PressureObserverLike {
  observe(source: "cpu", options?: { sampleInterval?: number }): Promise<void>;
  disconnect(): void;
}
type PressureObserverConstructor = new (
  callback: (records: { state: PressureState }[]) => void,
) => PressureObserverLike;
type ChromiumPerformance = Performance & { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } };

const round = (value: number, digits: number) => Number(value.toFixed(digits));

type SceneSource = Parameters<typeof selectThumbnailsShown>[0];
/** 부하가 보는 장면(lib/load의 LoadScene): 진행률·탈출 단계·YouTube 화면이 그대로 보이는지 */
const sceneOf = (state: SceneSource) => ({ progress: state.era.progress, escape: state.escape, youtubeShown: selectThumbnailsShown(state) });
/** 셀 스트림·꺼진 장면이 바뀌는 순간(효과 구간·7c·탈출의 경계)을 알아채는 열쇠 */
const sceneKey = (state: SceneSource) => {
  const scene = sceneOf(state);
  return `${scene.youtubeShown ? 1 : 0}${loadMuted(scene) ? 1 : 0}`;
};

/**
 * 부하 신호를 모아 스토어의 `load`에 반영합니다. 화면에는 아무것도 그리지 않습니다.
 *
 * - 프레임 간격: 자체 requestAnimationFrame 루프. 프레임마다 하는 일은 숫자 하나를 배열에 넣는 것뿐이고,
 *   통계와 스토어 갱신은 0.5초마다 합니다.
 * - CPU pressure: PressureObserver("cpu"). 지원하는 브라우저(Chromium)에서만.
 * - JS 힙: performance.memory. 역시 Chromium에서만.
 * - 스트림 수: 스토어의 streamSince 가운데 영상이 실제로 보이거나 재생되는 화면만(Phase 17h, lib/load의 liveStreamCount).
 *   7c 질문·탈출 중·뒤에는 어떤 신호로도 초과를 알리지 않습니다(loadMuted → 강제 calm). 바뀌면 다음 주기를 기다리지 않고 바로 다시 평가합니다.
 *
 * 문서가 숨겨졌거나 포커스가 없으면 프레임과 pressure는 "지금 잴 수 없음"으로 빠집니다. 브라우저가 그런 창의
 * 프레임을 일부러 늦추기 때문에, 그 값을 부하로 읽으면 가만히 둔 탭이 초과로 뜹니다.
 * 3D 장면을 그리지 않는 동안(시작 전, Full 모드)에도 프레임은 재지 않습니다.
 * 그때의 프레임은 장면의 부하와 무관하고, 브라우저가 그리는 것이 없는 문서의 rAF를 늦추기도 합니다.
 */
export function LoadMonitor() {
  useEffect(() => {
    const store = useGridStore;
    const forced = parseLoadForce(new URLSearchParams(window.location.search).get("load"));
    if (forced) store.getState().forceLoad(forced);

    const tracker = createFrameTracker();
    let memory = INITIAL_LOAD_MEMORY;
    let active = false;
    let pressure: PressureState | null = null;

    // 포커스가 iframe(플레이어) 안으로 들어가도 hasFocus()는 true입니다. blur 이벤트만 보면 그 경우를 놓칩니다.
    function refreshActive() {
      active = document.visibilityState === "visible" && document.hasFocus();
    }
    refreshActive();

    let frame = requestAnimationFrame(function loop(time) {
      tracker.frame(time, active && sceneLoop.running);
      frame = requestAnimationFrame(loop);
    });

    const Observer = (window as { PressureObserver?: PressureObserverConstructor }).PressureObserver;
    let observer: PressureObserverLike | null = null;
    if (Observer) {
      try {
        observer = new Observer((records) => {
          pressure = records[records.length - 1]?.state ?? pressure;
        });
        // 권한 정책으로 막혔거나 이 기기가 cpu 소스를 지원하지 않으면 거절됩니다. 그러면 이 신호 없이 갑니다.
        observer.observe("cpu", { sampleInterval: LOAD.pressure.sampleIntervalMs }).catch(() => {
          pressure = null;
        });
      } catch {
        observer = null;
      }
    }

    const coarsePointer = window.matchMedia("(pointer: coarse)");
    const { deviceMemory } = navigator as Navigator & { deviceMemory?: number };

    function tick() {
      refreshActive();
      const now = performance.now();
      const state = store.getState();
      const heap = (performance as ChromiumPerformance).memory;
      const frameStats = tracker.stats(now);
      const scene = sceneOf(state);
      const muted = loadMuted(scene);
      const sample = {
        now,
        streams: liveStreamCount(state.streamSince, scene),
        streamLimit: streamLimit({ coarsePointer: coarsePointer.matches, deviceMemoryGb: deviceMemory }),
        frame: frameStats,
        pressure: active ? pressure : null,
        heapRatio: heap && heap.jsHeapSizeLimit > 0 ? heap.usedJSHeapSize / heap.jsHeapSizeLimit : null,
        // 7b ③ 과잉: 장면이 일부러 넘치게 하는 노이즈 비율(진행률의 함수, lib/noise). 기기 등급과 상관없습니다.
        // 탈출 결말(Phase 13c) 중과 끝난 뒤에는 신호가 끊겨 0
        noise: muted ? 0 : noiseAt(state.era.progress, "desktop").load,
        force: sceneLoadForce(state.loadForce, scene),
      };
      const result = evaluateLoad(memory, sample);
      memory = result.memory;
      state.setLoad({
        score: round(result.reading.score, 2),
        realScore: round(realLoadScore(result.reading.ratios), 2),
        over: result.reading.over,
        reasons: result.reading.reasons,
        streamLimit: sample.streamLimit,
        signals: {
          streams: sample.streams,
          frameP95Ms: frameStats ? round(frameStats.p95Ms, 1) : null,
          frameLimitMs: frameStats ? round(frameLimitMs(frameStats.baselineMs), 1) : null,
          pressure: sample.pressure,
          heapRatio: sample.heapRatio === null ? null : round(sample.heapRatio, 3),
          noise: round(sample.noise, 2),
        },
      });
    }

    const timer = window.setInterval(tick, LOAD.sampleIntervalMs);
    const unsubscribe = store.subscribe((state, previous) => {
      if (state.streamSince !== previous.streamSince || state.loadForce !== previous.loadForce || sceneKey(state) !== sceneKey(previous)) tick();
      // 노이즈가 한도를 넘거나 내려오는 순간(③ 과잉, 7c 질문, 되감기)은 주기를 기다리지 않고 바로 반영합니다.
      else if (state.era.progress !== previous.era.progress) {
        const now = noiseAt(state.era.progress, "desktop").load >= LOAD.enterScore;
        const before = noiseAt(previous.era.progress, "desktop").load >= LOAD.enterScore;
        if (now !== before) tick();
      }
    });
    // 전체 화면을 오갈 때는 창 크기가 바뀌며 프레임이 잠깐 튑니다. 그 구간은 표본에서 뺍니다.
    const resetFrames = () => tracker.reset();

    window.addEventListener("focus", refreshActive);
    window.addEventListener("blur", refreshActive);
    document.addEventListener("visibilitychange", refreshActive);
    document.addEventListener("fullscreenchange", resetFrames);
    tick();

    return () => {
      cancelAnimationFrame(frame);
      window.clearInterval(timer);
      unsubscribe();
      observer?.disconnect();
      window.removeEventListener("focus", refreshActive);
      window.removeEventListener("blur", refreshActive);
      document.removeEventListener("visibilitychange", refreshActive);
      document.removeEventListener("fullscreenchange", resetFrames);
    };
  }, []);

  return null;
}
