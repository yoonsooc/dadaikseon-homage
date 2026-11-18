import { create } from "zustand";

export type RendererBackend = "webgpu" | "webgl2";

interface GridState {
  /** 실제로 초기화된 렌더러 백엔드. 캔버스가 준비되기 전에는 null입니다. */
  rendererBackend: RendererBackend | null;
  /** 커서가 올라가 있는 모니터 */
  hoveredId: string | null;
  /** 초점 모드의 대상 모니터. null이면 개요 모드입니다. */
  focusedId: string | null;
  /** 카메라가 한 번이라도 도착했거나 영상을 지정받은 모니터. 그 전에는 플레이어 대신 포스터만 보여 줍니다. */
  activatedIds: Record<string, true>;
  /** 글 패널(PostDrawer)이 열려 있는지. 패널이 마운트·표시될 때 스스로 알립니다. */
  postOpen: boolean;
  /** 방문자가 실시간으로 지정한 영상 ID(모니터 ID → 영상 ID). 없으면 설정 파일의 기본 피드를 씁니다. */
  videoOverrides: Record<string, string>;

  setRendererBackend: (backend: RendererBackend) => void;
  setHovered: (id: string | null) => void;
  setPostOpen: (open: boolean) => void;
  focus: (id: string) => void;
  activate: (id: string) => void;
  unfocus: () => void;
  assignVideo: (monitorId: string, videoId: string) => void;
  resetVideo: (monitorId: string) => void;
}

// 3D 캔버스(R3F 루트), drei <Html>의 별도 React 루트, 일반 DOM UI가 같은 상태를 봐야 하므로
// React 컨텍스트 대신 모듈 단위 스토어를 씁니다.
export const useGridStore = create<GridState>((set) => ({
  rendererBackend: null,
  hoveredId: null,
  focusedId: null,
  activatedIds: {},
  videoOverrides: {},
  postOpen: false,

  setRendererBackend: (rendererBackend) => set({ rendererBackend }),
  setHovered: (hoveredId) => set({ hoveredId }),
  setPostOpen: (postOpen) => set({ postOpen }),
  focus: (focusedId) => set({ focusedId }),
  activate: (id) => set((state) => ({ activatedIds: { ...state.activatedIds, [id]: true } })),
  unfocus: () => set({ focusedId: null }),
  assignVideo: (monitorId, videoId) =>
    set((state) => ({
      videoOverrides: { ...state.videoOverrides, [monitorId]: videoId },
      activatedIds: { ...state.activatedIds, [monitorId]: true },
    })),
  resetVideo: (monitorId) =>
    set((state) => {
      const videoOverrides = { ...state.videoOverrides };
      delete videoOverrides[monitorId];
      return { videoOverrides };
    }),
}));
