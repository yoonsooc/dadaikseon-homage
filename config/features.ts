/**
 * 켜고 끄는 기능(Phase 16b).
 * - pasteUrl: HUD의 "Feed URL" 버튼과 주소 붙여 넣기 대화상자(components/ui/UrlInputModal). Phase 14e부터 붙여 넣은 영상은 아동용(Made-For-Kids)
 *   여부를 서버 없이 확인할 수 없어 재생하지 않으므로, 피드 서버가 생길 때까지 끕니다. 코드는 그대로 두고 이 값만 바꾸면 다시 나옵니다.
 */
export const FEATURES = {
  pasteUrl: false,
} as const;
