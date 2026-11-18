"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { INITIAL_MONITORS } from "@/config/monitors";
import { useGridStore } from "@/lib/store";
import { extractYouTubeId } from "@/lib/youtube";

interface UrlInputModalProps {
  /** 처음 선택되어 있을 모니터 */
  initialMonitorId: string;
  onClose: () => void;
}

/**
 * YouTube 주소를 붙여 넣어 선택한 모니터의 피드를 실시간으로 바꾸는 플로팅 대화상자.
 * 네이티브 <dialog>라서 포커스 가두기와 ESC 닫기는 브라우저가 처리합니다.
 */
export function UrlInputModal({ initialMonitorId, onClose }: UrlInputModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const urlInput = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const errorId = useId();
  const [monitorId, setMonitorId] = useState(initialMonitorId);
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const hasOverride = useGridStore((state) => monitorId in state.videoOverrides);
  const assignVideo = useGridStore((state) => state.assignVideo);
  const resetVideo = useGridStore((state) => state.resetVideo);

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const videoId = extractYouTubeId(url);
    if (!videoId) {
      setError("YouTube 주소를 인식하지 못했습니다. watch, youtu.be, Shorts 주소를 붙여 넣어 주세요.");
      return;
    }
    assignVideo(monitorId, videoId);
    onClose();
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className="hud-plate hud-dialog"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose(); // 바깥(백드롭) 클릭으로 닫기
      }}
    >
      <form className="flex flex-col gap-4 p-5 text-sm" noValidate onSubmit={handleSubmit}>
        <h2 id={titleId} className="text-xs tracking-[0.3em] text-white uppercase">
          Feed URL // 모니터 영상 변경
        </h2>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs text-studio-300">대상 모니터</span>
          <select
            className="hud-field"
            value={monitorId}
            onChange={(event) => setMonitorId(event.target.value)}
          >
            {INITIAL_MONITORS.map((monitor) => (
              <option key={monitor.id} value={monitor.id}>
                {monitor.codeName} — {monitor.label}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className="text-xs text-studio-300">YouTube 주소</span>
          <input
            ref={urlInput}
            className="hud-field"
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder="https://youtu.be/…"
            value={url}
            aria-invalid={error !== null}
            aria-describedby={error ? errorId : undefined}
            onChange={(event) => {
              setUrl(event.target.value);
              setError(null);
            }}
          />
        </label>

        <p id={errorId} role="alert" className="min-h-5 text-xs text-red-300">
          {error}
        </p>

        <div className="flex flex-wrap justify-end gap-2 text-xs">
          <button
            type="button"
            className="hud-plate hud-button mr-auto px-3 py-2"
            disabled={!hasOverride}
            onClick={() => {
              resetVideo(monitorId);
              urlInput.current?.focus(); // 이 버튼은 곧 비활성화되므로 포커스를 입력란으로 옮깁니다
            }}
          >
            기본 피드로
          </button>
          <button type="button" className="hud-plate hud-button px-3 py-2" onClick={onClose}>
            닫기
          </button>
          <button type="submit" className="hud-plate hud-button border-white/60 px-4 py-2 text-white">
            적용
          </button>
        </div>
      </form>
    </dialog>
  );
}
