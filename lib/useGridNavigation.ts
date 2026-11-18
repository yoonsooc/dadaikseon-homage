"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import type { MonitorConfig } from "@/config/monitors";
import type { PostSummary } from "@/lib/mdx";
import { useGridStore } from "@/lib/store";

/**
 * 3D 모니터 클릭과 2D 메뉴가 같은 동작을 하도록 내비게이션을 한곳에 모읍니다.
 * `posts`는 최신순이어야 합니다(모니터의 대표 글 = 그 모니터에 실린 가장 최근 글).
 */
export function useGridNavigation(posts: PostSummary[]) {
  const router = useRouter();

  const openPost = useCallback((slug: string) => router.push(`/posts/${slug}`), [router]);

  /** 모니터를 고릅니다. 글이 실린 블로그·프로젝트·소개 모니터는 대표 글 패널도 함께 엽니다. */
  const activateMonitor = useCallback(
    (monitor: MonitorConfig) => {
      const { focus, postOpen } = useGridStore.getState();
      focus(monitor.id);
      const lead =
        monitor.actionType === "youtube"
          ? undefined
          : posts.find((post) => post.featuredMonitorId === monitor.id);
      if (lead) router.push(`/posts/${lead.slug}`);
      else if (postOpen) router.push("/"); // 영상 모니터로 옮겨 가면 읽던 글 패널은 닫습니다
    },
    [posts, router],
  );

  /** 한 단계 뒤로: 글 패널이 열려 있으면 패널을 닫고, 아니면 초점을 풉니다. */
  const stepBack = useCallback(() => {
    const { postOpen, unfocus } = useGridStore.getState();
    if (postOpen) router.push("/");
    else unfocus();
  }, [router]);

  /** 초점과 글 패널을 모두 정리하고 개요로 돌아갑니다. */
  const backToGrid = useCallback(() => {
    const { postOpen, unfocus } = useGridStore.getState();
    unfocus();
    if (postOpen) router.push("/");
  }, [router]);

  return { openPost, activateMonitor, stepBack, backToGrid };
}
