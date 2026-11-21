// 같은 그림을 쓰는 타워 TV들이 서로 달라 보이게 하는 값. three.js에 기대지 않는 순수 계산이라 node --test로 검증합니다.
//
// 방법은 셋입니다(설정은 config/tower.ts의 look).
// 1. 판(version): gradient 한 종류를 색·확대·박자가 다른 그림 몇 장으로 그립니다. 그림(텍스처)이 늘어납니다.
// 2. 반전: TV마다 화면 면을 좌우·상하로 뒤집습니다. 인스턴스 행렬만 다르므로 그림도 드로 콜도 늘지 않습니다.
// 3. 색조·밝기: TV마다 화면에 곱하는 색을 다르게 합니다. 인스턴스 색이라 역시 늘지 않습니다.
// 어느 TV가 어떤 모습인지는 TV의 id에서 정해지므로 새로 고쳐도 같습니다.
import { seededRandom } from "./tower.ts";

export interface LookConfig {
  /** gradient 한 종류에 더하는 색 판의 수(0~2). 0이면 원본만 씁니다. */
  palettes: number;
  /** 아틀라스 그림 수의 상한(지지직 화면 한 장 포함). 넘으면 뒤쪽 종류부터 색 판을 덜 만듭니다. */
  maxTiles: number;
  /** 색 판을 밝게 올리는 정도(0~1) */
  lift: number;
  /** 색 판을 확대해 잘라 보는 최대 배율(1이면 확대하지 않음) */
  zoom: number;
  /** TV마다 다른 색조의 세기(0~1, 0이면 끔) */
  tint: number;
  /** TV마다 다른 밝기의 폭(0~1, 0이면 끔). 가장 어두운 TV가 1 − dim배입니다. */
  dim: number;
  /** 좌우·상하 반전을 섞을지 */
  flip: boolean;
  /** 걷는 화면에 얹는 주사선 한 줄이 가리는 정도(0~1, 0이면 끔). lib/crtScreen.ts */
  scanlines: number;
  /** 걷는 화면의 네 귀퉁이가 가려지는 정도(0~1, 0이면 끔). 줌인한 DOM 화면에도 같이 걸립니다. */
  vignette: number;
  /** 켜진 화면의 유리 반사: 비스듬히 볼 때의 최대 세기(0~1, 0이면 끔). lib/light.ts의 glassStrength */
  glass: number;
  /** 켜진 화면 둘레 번짐의 세기 배율(0이면 끔). 시각에 따른 세기(config/sky.ts의 screenGlow)와 곱합니다. */
  glow: number;
}

/** 지지직 화면이 쓰는 그림의 id. gradient id는 영문 소문자·숫자·-·_뿐이라 겹치지 않습니다. */
export const STATIC_TILE = "#static";

/** 문자열 → 32비트 정수(FNV-1a 뒤에 비트를 한 번 더 섞음). id가 한 글자만 달라도 값이 고르게 흩어집니다. */
export function hashId(id: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < id.length; index++) {
    hash ^= id.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return hash >>> 0;
}

type Rgb = [number, number, number];

/** h는 바퀴 수(0~1), s·v는 0~1 */
export function hsvToRgb(h: number, s: number, v: number): Rgb {
  const channel = (offset: number) => {
    const k = (offset + h * 6) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return [channel(5), channel(3), channel(1)];
}

export function rgbToHsv(r: number, g: number, b: number): Rgb {
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  let h = 0;
  if (delta > 0) {
    if (max === r) h = ((g - b) / delta + 6) % 6;
    else if (max === g) h = (b - r) / delta + 2;
    else h = (r - g) / delta + 4;
  }
  return [h / 6, max === 0 ? 0 : delta / max, max];
}

export interface TvLook {
  /** 색 판을 고르는 값(0 이상 1 미만). 판이 n개면 floor(pick × n)번째를 씁니다. */
  pick: number;
  flipX: boolean;
  flipY: boolean;
  /** 화면에 곱하는 색(sRGB 값 기준의 채널별 계수, 0~1). [1, 1, 1]이면 그대로입니다. */
  tint: Rgb;
}

/** TV 한 대의 모습. id가 같으면 언제나 같습니다. */
export function tvLook(id: string, config: Pick<LookConfig, "tint" | "dim" | "flip">): TvLook {
  // 설정 하나를 꺼도 나머지 값이 바뀌지 않도록, 난수는 언제나 같은 순서로 다섯 개를 뽑습니다.
  const random = seededRandom(hashId(id));
  const pick = random();
  const mirror = random();
  const upside = random();
  const hue = random();
  const shade = random();
  const level = 1 - Math.min(1, Math.max(0, config.dim)) * shade;
  const [r, g, b] = hsvToRgb(hue, Math.min(1, Math.max(0, config.tint)), 1);
  return {
    pick,
    flipX: config.flip && mirror < 0.5,
    flipY: config.flip && upside < 0.5,
    tint: [r * level, g * level, b * level],
  };
}

/**
 * gradient 종류마다 몇 판을 그릴지(원본 포함). 색 판을 palettes개까지 더하되, 그림 수 합계가 maxTiles를 넘지 않게
 * 앞 종류부터 한 판씩 채웁니다. reserved는 gradient가 아닌 그림(지지직 화면)의 수입니다.
 */
export function versionCounts(kinds: number, palettes: number, maxTiles: number, reserved = 1): number[] {
  const counts = Array.from({ length: kinds }, () => 1);
  let room = maxTiles - reserved - kinds;
  const extra = Math.min(2, Math.max(0, Math.floor(palettes)));
  for (let round = 0; round < extra; round++) {
    for (let index = 0; index < kinds && room > 0; index++, room--) counts[index] += 1;
  }
  return counts;
}

/** 아틀라스에서 그 판을 가리키는 id. 0번 판(원본)은 gradient id 그대로라 필드 TV가 쓰던 이름과 같습니다. */
export function tileId(gradientId: string, version: number): string {
  return version === 0 ? gradientId : `${gradientId}~${version}`;
}

export function pickVersion(pick: number, count: number): number {
  return Math.min(Math.max(1, count) - 1, Math.floor(pick * count));
}

/** 색 판의 색 변환. 숨긴 캔버스의 셰이더와 applyTone이 같은 식을 씁니다. */
export interface Tone {
  /** 색상 회전(바퀴 수, 0~1) */
  hue: number;
  /** 밝기 곡선의 지수: 1 − (1 − c)^gamma. 1이면 그대로이고 클수록 검정은 둔 채 중간 밝기가 올라갑니다. */
  gamma: number;
  /** 흰색 쪽으로 섞는 정도(0~1). 검정까지 밝아집니다. */
  lift: number;
}

export interface Version {
  tone: Tone;
  /** 확대 배율과, 확대한 그림에서 잘라 볼 자리(0~1) */
  zoom: number;
  anchorX: number;
  anchorY: number;
  /** 같은 무늬가 같은 박자로 움직이지 않게 하는 시간 차(초)와 빠르기 배율 */
  timeOffset: number;
  rate: number;
}

export const PLAIN_VERSION: Version = {
  tone: { hue: 0, gamma: 1, lift: 0 },
  zoom: 1,
  anchorX: 0.5,
  anchorY: 0.5,
  timeOffset: 0,
  rate: 1,
};

export function isPlainTone(tone: Tone): boolean {
  return tone.hue === 0 && tone.gamma === 1 && tone.lift === 0;
}

/** 색 하나(sRGB 0~1)에 색 판 변환을 적용합니다: 색상 회전 → 밝기 곡선 → 흰색 쪽으로 올림 */
export function applyTone(color: Rgb, tone: Tone): Rgb {
  if (isPlainTone(tone)) return color;
  const [h, s, v] = rgbToHsv(...color);
  const turned = hsvToRgb((((h + tone.hue) % 1) + 1) % 1, s, v);
  return turned.map((value) => {
    const curved = 1 - (1 - Math.min(1, Math.max(0, value))) ** tone.gamma;
    return curved + (1 - curved) * tone.lift;
  }) as Rgb;
}

/** 색 램프(RGBA 바이트)의 주된 색상(도). 채도가 높은 칸일수록 무겁게 쳐서 평균합니다. */
export function dominantHue(ramp: ArrayLike<number>): number {
  let x = 0;
  let y = 0;
  for (let index = 0; index + 3 < ramp.length; index += 4) {
    const [h, s, v] = rgbToHsv(ramp[index] / 255, ramp[index + 1] / 255, ramp[index + 2] / 255);
    x += Math.cos(h * Math.PI * 2) * s * v;
    y += Math.sin(h * Math.PI * 2) * s * v;
  }
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** 1번 판(따뜻한 판)이 주된 색을 옮겨 놓는 색상(도). 종류마다 돌려 써서 주황·노랑·빨강이 섞입니다. */
const WARM_HUES = [28, 48, 8, 58];
/** 2번 판(밝은 판)의 색상 회전(도). 이웃한 색으로만 옮기고 밝기를 크게 올립니다. */
const BRIGHT_TURN = 40;

/**
 * gradient 한 종류의 version번째 판. 0은 원본 그대로입니다.
 * 1은 따뜻한 판(주된 색을 주황~노랑으로, 조금 밝게, 중간 배율로 확대, 느리게),
 * 2는 밝은 판(색을 조금 옮기고 크게 밝게, 최대 배율로 확대, 빠르게)입니다.
 * @param index gradient 목록에서의 순서
 * @param baseHue 원본의 주된 색상(도)
 */
export function versionOf(
  gradientId: string,
  index: number,
  version: number,
  baseHue: number,
  config: Pick<LookConfig, "lift" | "zoom">,
): Version {
  if (version <= 0) return PLAIN_VERSION;
  const random = seededRandom(hashId(tileId(gradientId, version)));
  const anchorX = random();
  const anchorY = random();
  const timeOffset = 11 + random() * 40;
  const lift = Math.min(1, Math.max(0, config.lift));
  const reach = Math.max(1, config.zoom) - 1;
  if (version === 1) {
    let turn = WARM_HUES[index % WARM_HUES.length] - baseHue;
    // 원본이 이미 그 근처의 색이면 거의 달라지지 않으므로 노랑 쪽으로 더 돌립니다.
    if (Math.abs(((turn + 540) % 360) - 180) < 30) turn += 40;
    return {
      tone: { hue: (((turn / 360) % 1) + 1) % 1, gamma: 1 + lift * 0.8, lift: lift * 0.2 },
      zoom: 1 + reach * 0.55,
      anchorX,
      anchorY,
      timeOffset,
      rate: 0.8,
    };
  }
  return {
    tone: { hue: BRIGHT_TURN / 360, gamma: 1 + lift * 2, lift: lift * 0.5 },
    zoom: 1 + reach,
    anchorX,
    anchorY,
    timeOffset,
    rate: 1.25,
  };
}

/**
 * 주소의 쿼리로 설정을 덮어씁니다(나란히 놓고 비교하거나 비용을 잴 때 씁니다).
 * `?look=plain`은 변형을 모두 끄고(색 판·확대·색조·밝기·반전·주사선·비네트·유리 반사·화면 둘레 번짐), `?palettes=0|1|2`는 색 판 수만 바꿉니다.
 */
export function lookFromQuery(search: string, base: LookConfig): LookConfig {
  const params = new URLSearchParams(search);
  const look: LookConfig = { ...base };
  if (params.get("look") === "plain") Object.assign(look, { palettes: 0, zoom: 1, tint: 0, dim: 0, flip: false, scanlines: 0, vignette: 0, glass: 0, glow: 0 });
  const palettes = params.get("palettes");
  if (palettes !== null && /^[0-2]$/.test(palettes)) look.palettes = Number(palettes);
  return look;
}
