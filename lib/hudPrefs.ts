// HUD에서 방문자가 켜고 끄는 것(상태 정보, 조작 키 안내)과 그 기억. 방문자 브라우저의 localStorage에만 남깁니다.
// 저장소는 사생활 보호 창·차단된 사이트 데이터·미리보기에서 비어 있거나 접근만 해도 오류를 내므로, 읽기·쓰기를 모두 감싸고
// 실패하면 기본값으로 동작합니다. DOM에 기대지 않아(저장소를 인자로 받음) node --test로 검증합니다.

export interface HudPrefs {
  /** 오른쪽 위의 상태 정보(렌더러, 모니터·타워 수, 재생 수, 부하, 좌표) */
  status: boolean;
  /** 왼쪽 아래의 조작 키 안내(데스크톱만. 터치 기기에서는 늘 숨김) */
  keys: boolean;
}

/** 처음 온 사람: 상태 정보는 끄고(심사·감상에 필요 없는 기술 정보), 키 안내는 켭니다(걷는 법을 모르면 장면을 못 씀). */
export const HUD_DEFAULTS: HudPrefs = { status: false, keys: true };

export const HUD_STORAGE_KEY = "grid-system:hud";

/** 켜고 끄는 단축키(event.code). 걷기·시점·점프·줌인(lib/input), ESC·F(HudOverlay)가 쓰지 않는 키입니다. */
export const HUD_TOGGLE_KEYS: Readonly<Record<string, keyof HudPrefs>> = { KeyI: "status", KeyK: "keys" };

/**
 * TV 빠른 목록(Monitors·TV TOWER)을 여닫는 키(event.code, Phase 17c). 보이는 메뉴 버튼이 없어져 키보드·화면 낭독기 사용자가
 * 3D 조작 없이 TV에 닿는 길입니다. 위의 두 키, 걷기·시점·점프·줌인·깨기(lib/input), ESC·F와 겹치지 않습니다(hudPrefs.test).
 * 열린 상태는 저장하지 않습니다.
 */
export const HUD_MENU_KEY = "KeyM";

type StorageLike = Pick<Storage, "getItem" | "setItem">;

/** 저장된 글자 → 설정. 모르는 값·깨진 JSON은 기본값으로 채웁니다. */
export function parseHudPrefs(raw: string | null | undefined): HudPrefs {
  if (!raw) return { ...HUD_DEFAULTS };
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return { ...HUD_DEFAULTS };
    const record = value as Record<string, unknown>;
    return {
      status: typeof record.status === "boolean" ? record.status : HUD_DEFAULTS.status,
      keys: typeof record.keys === "boolean" ? record.keys : HUD_DEFAULTS.keys,
    };
  } catch {
    return { ...HUD_DEFAULTS };
  }
}

/** 저장소에서 읽습니다. 저장소를 꺼내는 것(`window.localStorage` 접근)부터 오류가 날 수 있어 함수로 받습니다. */
export function readHudPrefs(storage: () => StorageLike | null | undefined): HudPrefs {
  try {
    return parseHudPrefs(storage()?.getItem(HUD_STORAGE_KEY));
  } catch {
    return { ...HUD_DEFAULTS };
  }
}

/** 저장소에 씁니다. 실패하면 false(이번 방문 동안은 화면의 상태가 그대로 유지됩니다). */
export function writeHudPrefs(storage: () => StorageLike | null | undefined, prefs: HudPrefs): boolean {
  try {
    const target = storage();
    if (!target) return false;
    target.setItem(HUD_STORAGE_KEY, JSON.stringify({ status: prefs.status, keys: prefs.keys }));
    return true;
  } catch {
    return false;
  }
}

// ---------- 처음 온 터치 방문자의 손짓 안내(세 장) ----------

export const ONBOARDING_STORAGE_KEY = "grid-system:onboarding";

/** 손짓 안내를 이미 봤는지. 저장소가 막혀 있으면 false(이번 방문에는 다시 보임)지만 예외는 밖으로 나오지 않습니다. */
export function readOnboardingSeen(storage: () => StorageLike | null | undefined): boolean {
  try {
    return storage()?.getItem(ONBOARDING_STORAGE_KEY) === "seen";
  } catch {
    return false;
  }
}

/** 손짓 안내를 봤다고 적습니다. 실패하면 false */
export function writeOnboardingSeen(storage: () => StorageLike | null | undefined): boolean {
  try {
    const target = storage();
    if (!target) return false;
    target.setItem(ONBOARDING_STORAGE_KEY, "seen");
    return true;
  } catch {
    return false;
  }
}
