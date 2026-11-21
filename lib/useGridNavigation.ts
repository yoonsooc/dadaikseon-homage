"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import type { PostSummary } from "@/lib/mdx";
import { isBroken } from "@/lib/screens";
import { isTvLocked, useGridStore } from "@/lib/store";
import type { TvUnit } from "@/lib/tvs";

/**
 * 3D의 TV 클릭·C 키와 2D 메뉴가 같은 동작을 하도록 내비게이션을 한곳에 모읍니다.
 * `posts`는 최신순이어야 합니다(TV의 대표 글 = 그 TV에 실린 가장 최근 글).
 */
export function useGridNavigation(posts: PostSummary[]) {
  const router = useRouter();

  const openPost = useCallback((slug: string) => router.push(`/posts/${slug}`), [router]);

  /**
   * TV를 골라 줌인합니다. 글 목록을 띄우고 있는 필드 TV(블로그·프로젝트·소개)는 대표 글 패널도 함께 엽니다.
   * 전원을 껐거나 영상을 지정해 목록이 보이지 않는 동안에는 패널을 열지 않습니다.
   */
  const activateTv = useCallback(
    (tv: TvUnit) => {
      const state = useGridStore.getState();
      // 불러오는 동안과 인트로 중에는 클릭·C·빠른 메뉴 어느 길로도 줌인하지 않습니다(글 주소의 줌인은 이 길이 아님).
      if (state.stage !== "ready") return;
      // NPC가 사용자를 멈춘 뒤 잠긴 동안에는 C·클릭·빠른 메뉴 어느 길로도 줌인하지 않습니다.
      if (isTvLocked(state)) return;
      const { focus, postOpen, screens } = state;
      // 고장 난 TV(깨진 화면)는 클릭·탭·C·빠른 메뉴 어느 길로도 줌인하지 않습니다. 읽던 글 패널도 그대로 둡니다.
      if (isBroken(screens[tv.id])) return;
      focus(tv.id);
      const lead =
        screens[tv.id]?.kind === "panel" ? posts.find((post) => post.featuredMonitorId === tv.id) : undefined;
      if (lead) router.push(`/posts/${lead.slug}`);
      else if (postOpen) router.push("/"); // 글이 없는 TV로 옮겨 가면 읽던 글 패널은 닫습니다
    },
    [posts, router],
  );

  /** 한 단계 뒤로: Full(카메라 대체 방식) → 글 패널 → 줌인 순으로 풉니다. */
  const stepBack = useCallback(() => {
    const { full, postOpen, setFull, unfocus } = useGridStore.getState();
    if (full === "pose") setFull("off");
    else if (postOpen) router.push("/");
    else unfocus();
  }, [router]);

  /** 초점과 글 패널을 모두 정리하고 걷는 상태로 돌아갑니다. */
  const backToGrid = useCallback(() => {
    const { postOpen, unfocus } = useGridStore.getState();
    unfocus();
    if (postOpen) router.push("/");
  }, [router]);

  return { openPost, activateTv, stepBack, backToGrid };
}
