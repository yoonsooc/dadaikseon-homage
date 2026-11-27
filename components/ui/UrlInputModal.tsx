"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { sameScreen } from "@/lib/screens";
import { isTvLocked, useGridStore } from "@/lib/store";
import { FIELD_TVS, findTv, type TvUnit } from "@/lib/tvs";
import { extractYouTubeId } from "@/lib/youtube";

interface UrlInputModalProps {
  /** 영상을 지정할 TV(줌인했거나 바로 앞에 있는 TV). null이면 필드 TV 중에서 고릅니다. */
  target: TvUnit | null;
  onClose: () => void;
}

/**
 * YouTube 주소를 붙여 넣어 TV의 영상을 실시간으로 바꾸는 플로팅 대화상자.
 * 지정하면 그 TV는 그 영상의 썸네일을 띄웁니다. 정적 사이트는 붙여 넣은 영상의 아동용 여부를 조회할 수 없어(정책 III.E.4.j)
 * 여기서는 재생하지 않고, 줌인하면 HUD에 "YouTube에서 보기" 링크가 뜹니다(Phase 14e, components/ui/YouTubeLegal).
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
  const tv = target ?? findTv(pickedId);
  const tvId = tv?.id ?? pickedId;
  const changed = useGridStore((state) => !sameScreen(state.screens[tvId], state.defaults[tvId]));
  const assignVideo = useGridStore((state) => state.assignVideo);
  const resetScreen = useGridStore((state) => state.resetScreen);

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
    // 대화상자를 연 뒤에 NPC가 조작을 잠갔을 수 있습니다. 조용히 무시하지 않고 이유를 알립니다.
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
            붙여 넣은 영상은 아동용 여부를 확인할 수 없어 썸네일과 YouTube 링크만 보입니다(재생은 YouTube에서).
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
          {error}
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
          <button type="submit" className="hud-plate hud-button border-white/60 px-4 py-2 text-white">
            적용
          </button>
        </div>
      </form>
    </dialog>
  );
}
