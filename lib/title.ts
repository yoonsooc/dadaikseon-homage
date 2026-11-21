// 문서 제목(<title>) 규칙. 레이아웃의 템플릿이 "%s — GRID SYSTEM"으로 사이트 이름을 덧붙입니다.

export const SITE_NAME = "GRID SYSTEM";

/**
 * 글 페이지의 제목. 글 제목에 이미 사이트 이름이 들어 있으면("GRID SYSTEM — 이 사이트의 구조") 템플릿을 건너뛰어
 * 사이트 이름이 두 번 나오지 않게 합니다(Next의 metadata `title.absolute`).
 */
export function postTitle(title: string, site: string = SITE_NAME): string | { absolute: string } {
  return title.includes(site) ? { absolute: title } : title;
}
