"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { sameScreen } from "@/lib/screens";
import { isTvLocked, useGridStore } from "@/lib/store";
import { FIELD_TVS, findTv, type TvUnit } from "@/lib/tvs";
import { registerCheckedVideo } from "@/components/canvas/youtubeGate";
import { VIDEO_CHECK_URL } from "@/config/features";
import { fetchVideoStatus, UNKNOWN_STATUS } from "@/lib/videoCheck";
import { extractYouTubeId } from "@/lib/youtube";

interface UrlInputModalProps {
  /** 영상을 지정할 TV(줌인했거나 바로 앞에 있는 TV). null이면 필드 TV 중에서 고릅니다. */
  target: TvUnit | null;
  onClose: () => void;
}

/**
 * YouTube 주소를 붙여 넣어 TV의 영상을 실시간으로 바꾸는 플로팅 대화상자.
 * 지정하기 전에 영상 확인 서버(VIDEO_CHECK_URL, workers/video-check)에 영상 ID만 보내 상태(아동용·임베드 여부)를 묻습니다(Phase 17d,
 * 정책 III.E.4.j). 서버가 상태를 조회했고 임베드할 수 있다고 하면 빌드 목록의 영상처럼 14e 규칙으로 재생하고
 * (lib/youtubePolicy의 checkedEmbedAllowed), 아니면 썸네일과 "YouTube에서 보기" 링크만입니다(components/ui/YouTubeLegal).
 * 네이티브 <dialog>라서 포커스 가두기와 ESC 닫기는 브라우저가 처리합니다.
 */
export function UrlInputModal({ target, onClose }: UrlInputModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const urlInput = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const errorId = useId();
  const [pickedId, setPickedId] = useState(FIELD_TVS[0].id);
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const tv = target ?? findTv(pickedId);
  const tvId = tv?.id ?? pickedId;
  const changed = useGridStore((state) => !sameScreen(state.screens[tvId], state.defaults[tvId]));
  const assignVideo = useGridStore((state) => state.assignVideo);
  const resetScreen = useGridStore((state) => state.resetScreen);

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (checking) return;
    const videoId = extractYouTubeId(url);
    if (!videoId) {
      setError("YouTube 주소를 인식하지 못했습니다. watch, youtu.be, Shorts 주소를 붙여 넣어 주세요.");
      return;
    }
    // 대화상자를 연 뒤에 NPC가 조작을 잠갔을 수 있습니다. 조용히 무시하지 않고 이유를 알립니다.
    if (isTvLocked(useGridStore.getState())) {
      setError("지금은 TV 조작이 잠겨 있습니다. 잠시 뒤에 다시 시도해 주세요.");
      return;
    }
    setChecking(true);
    // 서버가 없거나 실패하면 모름: 썸네일과 YouTube 링크만(재생하지 않음).
    const status = VIDEO_CHECK_URL ? await fetchVideoStatus(VIDEO_CHECK_URL, videoId) : UNKNOWN_STATUS;
    setChecking(false);
    // 상태를 먼저 넣어야 assignVideo로 다시 그리는 TV가 그 값을 읽습니다.
    registerCheckedVideo(videoId, status);
    if (isTvLocked(useGridStore.getState())) {
      setError("지금은 TV 조작이 잠겨 있습니다. 잠시 뒤에 다시 시도해 주세요.");
      return;
    }
    assignVideo(tvId, videoId);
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
          Feed URL // TV 영상 변경
        </h2>

        {target ? (
          <p className="flex flex-col gap-1.5">
            <span className="text-xs text-studio-300">대상 TV</span>
            <span className="hud-field" data-target={target.id}>
              {target.codeName} — {target.label}
            </span>
          </p>
        ) : (
          <label className="flex flex-col gap-1.5">
            <span className="text-xs text-studio-300">대상 TV</span>
            <select className="hud-field" value={pickedId} onChange={(event) => setPickedId(event.target.value)}>
              {FIELD_TVS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.codeName} — {item.label}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="flex flex-col gap-1.5">
          <span className="text-xs text-studio-300">YouTube 주소</span>
          <span className="text-xs text-studio-300 normal-case">
            영상 ID만 이 사이트의 영상 확인 서버로 보내 상태를 조회합니다. 확인되고 임베드할 수 있는 영상만 여기서 재생하고, 아니면 썸네일과
            YouTube 링크만 보입니다.
          </span>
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
          {error ?? (checking ? "영상 상태를 확인하는 중…" : null)}
        </p>

        <div className="flex flex-wrap justify-end gap-2 text-xs">
          <button
            type="button"
            className="hud-plate hud-button mr-auto px-3 py-2"
            disabled={!changed}
            onClick={() => {
              resetScreen(tvId);
              urlInput.current?.focus(); // 이 버튼은 곧 비활성화되므로 포커스를 입력란으로 옮깁니다
            }}
          >
            처음 화면으로
          </button>
          <button type="button" className="hud-plate hud-button px-3 py-2" onClick={onClose}>
            닫기
          </button>
          <button type="submit" className="hud-plate hud-button border-white/60 px-4 py-2 text-white" disabled={checking} aria-busy={checking}>
            적용
          </button>
        </div>
      </form>
    </dialog>
  );
}
