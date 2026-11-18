import { useMemo } from "react";
import { useThree } from "@react-three/fiber";
import { INITIAL_MONITORS, type MonitorConfig } from "@/config/monitors";
import type { PostSummary } from "@/lib/mdx";
import { useGridStore } from "@/lib/store";
import { CrtMonitor } from "./CrtMonitor";
import { findBlockers, focusPose, focusView } from "./focus";

interface MonitorClusterProps {
  /** 모든 글(최신순). frontmatter의 featuredMonitorId로 각 모니터 화면의 목록에 나뉘어 실립니다. */
  posts: PostSummary[];
  onActivate: (monitor: MonitorConfig) => void;
  onOpenPost: (slug: string) => void;
}

/** config/monitors.ts의 비대칭 배치를 그대로 장면에 올립니다. */
export function MonitorCluster({ posts, onActivate, onOpenPost }: MonitorClusterProps) {
  const size = useThree((state) => state.size);
  const focusedId = useGridStore((state) => state.focusedId);
  const postOpen = useGridStore((state) => state.postOpen);

  // 초점 모니터의 정면 시야를 막는 모니터는 초점이 유지되는 동안 비켜 둡니다.
  const blockers = useMemo(() => {
    const focused = INITIAL_MONITORS.find((monitor) => monitor.id === focusedId);
    return focused ? findBlockers(focused, focusPose(focused, focusView(size, postOpen))) : [];
  }, [focusedId, postOpen, size]);

  const postsByMonitor = useMemo(
    () =>
      new Map(
        INITIAL_MONITORS.map((monitor) => [
          monitor.id,
          posts.filter((post) => post.featuredMonitorId === monitor.id),
        ]),
      ),
    [posts],
  );

  return (
    <group>
      {INITIAL_MONITORS.map((monitor) => (
        <CrtMonitor
          key={monitor.id}
          config={monitor}
          posts={postsByMonitor.get(monitor.id) ?? []}
          ducked={blockers.includes(monitor.id)}
          onActivate={onActivate}
          onOpenPost={onOpenPost}
        />
      ))}
    </group>
  );
}
