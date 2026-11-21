// content/gradients/*.html에서 TV 화면에 쓸 gradient 정의를 뽑아냅니다(빌드 때 서버에서 실행).
// 원본 HTML은 파일마다 WebGL 컨텍스트를 하나씩 만드는 독립 스니펫이라, 그대로 수백 대의 화면에 쓸 수 없습니다.
// 그래서 내용(유니폼, 속도, 셰이더, 색 램프)만 꺼내 두고, 그리기는 클라이언트의 단일 렌더러
// (components/canvas/gradientAtlas.ts)가 맡습니다.
//
// node --test에서도 불러오므로 Node 내장 모듈만 import합니다.
import fs from "node:fs";
import path from "node:path";

export type GradientUniformType = "1i" | "1f" | "2f" | "3f" | "4f" | "1fv" | "2fv" | "3fv" | "4fv";

export interface GradientUniform {
  /** WebGL uniform 함수의 접미사(gl.uniform + t) */
  t: GradientUniformType;
  v: number | number[];
}

export interface GradientShader {
  vertex: string;
  fragment: string;
}

export interface GradientDefinition {
  /** 파일 이름에서 `gradient_`(또는 `gradients_`) 접두어와 확장자를 뗀 값(예: blobs) */
  id: string;
  /** GradientSet.shaders의 인덱스. 셰이더 소스가 같은 파일은 같은 프로그램을 씁니다. */
  shader: number;
  uniforms: Record<string, GradientUniform>;
  /** 시간 배율. 0이면 정지 화면입니다. */
  speed: number;
  /** 색 램프가 흐르는 빠르기(u_shift = 시간 × cycle × 0.2) */
  cycle: number;
  /** 색 램프 텍스처(RGBA, base64) */
  ramp: string;
  rampWidth: number;
  rampHeight: number;
}

export interface GradientSet {
  shaders: GradientShader[];
  gradients: GradientDefinition[];
}

const GRADIENTS_DIR = path.join(process.cwd(), "content", "gradients");

/** 유니폼 타입별 성분 수 */
const COMPONENTS: Record<GradientUniformType, number> = {
  "1i": 1,
  "1f": 1,
  "2f": 2,
  "3f": 3,
  "4f": 4,
  "1fv": 1,
  "2fv": 2,
  "3fv": 3,
  "4fv": 4,
};

/** 렌더러가 매 프레임 직접 넣는 유니폼. 셰이더가 이 이름들을 선언하고 있어야 같은 방식으로 그릴 수 있습니다. */
const RUNTIME_UNIFORMS = ["u_res", "u_time", "u_shift", "u_px", "u_mouse", "u_ramp"];

// JS 문자열 리터럴(큰따옴표). 원본의 이스케이프는 \n 정도라 JSON으로 그대로 읽힙니다.
const STRING_LITERAL = String.raw`"(?:[^"\\]|\\.)*"`;
const PATTERNS = {
  uniforms: /const U = (\{.*\});\s*$/m,
  timing: /const SPEED = ([-\d.e]+), CYCLE = ([-\d.e]+), FORCE = ([-\d.e]+);/,
  vertex: new RegExp(String.raw`sh\(gl\.VERTEX_SHADER,\s*(${STRING_LITERAL})\)`),
  fragment: new RegExp(String.raw`sh\(gl\.FRAGMENT_SHADER,\s*(${STRING_LITERAL})\)`),
  ramp: /gl\.texImage2D\(gl\.TEXTURE_2D, 0, gl\.RGBA, (\d+), (\d+), 0, gl\.RGBA, gl\.UNSIGNED_BYTE, Uint8Array\.from\(atob\('([A-Za-z0-9+/=]+)'\)/,
};

export interface ParsedGradient extends Omit<GradientDefinition, "shader"> {
  source: GradientShader;
}

/**
 * gradient HTML 하나를 읽습니다. 형식이 예상과 다르면 조용히 넘기지 않고 오류를 던져 빌드를 멈춥니다
 * (lib/mdx.ts의 frontmatter 검증과 같은 방침).
 */
export function parseGradientHtml(file: string, html: string): ParsedGradient {
  const fail = (message: string): never => {
    throw new Error(`content/gradients/${file}: ${message}`);
  };
  const capture = (name: keyof typeof PATTERNS): RegExpMatchArray =>
    html.match(PATTERNS[name]) ?? fail(`"${name}" 부분을 찾지 못했습니다. gradient 내보내기 형식이 바뀌었는지 확인하세요.`);
  const parseJson = (text: string, what: string): unknown => {
    try {
      return JSON.parse(text);
    } catch {
      return fail(`${what}을(를) JSON으로 읽지 못했습니다.`);
    }
  };

  const id = file.replace(/\.html$/, "").replace(/^gradients?_/, "");
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(id)) fail(`파일 이름은 영문 소문자·숫자·-·_만 써야 합니다.`);

  const raw = parseJson(capture("uniforms")[1], "유니폼 U");
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) fail("유니폼 U는 객체여야 합니다.");
  const uniforms: Record<string, GradientUniform> = {};
  for (const [name, value] of Object.entries(raw as Record<string, { t?: unknown; v?: unknown }>)) {
    const type = value?.t as GradientUniformType;
    const size = COMPONENTS[type];
    if (!size) fail(`유니폼 "${name}"의 타입 "${String(value?.t)}"은(는) 지원하지 않습니다.`);
    const numbers = Array.isArray(value.v) ? value.v : [value.v];
    if (!numbers.every((item): item is number => typeof item === "number" && Number.isFinite(item))) {
      fail(`유니폼 "${name}"의 값은 숫자여야 합니다.`);
    }
    const isArray = type.endsWith("v");
    if (isArray ? numbers.length === 0 || numbers.length % size !== 0 : numbers.length !== size) {
      fail(`유니폼 "${name}"(${type})의 값 개수 ${numbers.length}이(가) 타입과 맞지 않습니다.`);
    }
    uniforms[name] = { t: type, v: size === 1 && !isArray ? numbers[0] : numbers };
  }

  const [, speed, cycle] = capture("timing").map(Number);
  if (![speed, cycle].every(Number.isFinite)) fail("SPEED, CYCLE은 숫자여야 합니다.");

  const vertex = parseJson(capture("vertex")[1], "버텍스 셰이더") as string;
  const fragment = parseJson(capture("fragment")[1], "프래그먼트 셰이더") as string;
  for (const name of RUNTIME_UNIFORMS) {
    if (!new RegExp(String.raw`uniform \w+ ${name}\b`).test(fragment)) {
      fail(`프래그먼트 셰이더에 "${name}" 유니폼이 없습니다. 렌더러가 전제하는 형식과 다릅니다.`);
    }
  }
  for (const name of Object.keys(uniforms)) {
    if (!new RegExp(String.raw`\b${name.replace(/\[0\]$/, "")}\b`).test(fragment)) {
      fail(`유니폼 "${name}"이(가) 셰이더에 없습니다.`);
    }
  }

  const [, width, height, ramp] = capture("ramp");
  const rampWidth = Number(width);
  const rampHeight = Number(height);
  if (Buffer.from(ramp, "base64").length !== rampWidth * rampHeight * 4) {
    fail(`색 램프의 크기가 ${rampWidth}×${rampHeight} RGBA와 맞지 않습니다.`);
  }

  return { id, uniforms, speed, cycle, ramp, rampWidth, rampHeight, source: { vertex, fragment } };
}

/** 여러 파일을 묶으면서 같은 셰이더 소스는 하나로 합칩니다(클라이언트가 프로그램을 공유하고, 전송량도 줄어듭니다). */
export function bundleGradients(parsed: ParsedGradient[]): GradientSet {
  const shaders: GradientShader[] = [];
  const gradients = parsed.map(({ source, ...definition }) => {
    let shader = shaders.findIndex((item) => item.vertex === source.vertex && item.fragment === source.fragment);
    if (shader < 0) shader = shaders.push(source) - 1;
    return { ...definition, shader };
  });
  return { shaders, gradients };
}

/** content/gradients의 모든 gradient. id순이라 빌드마다 순서가 같습니다. */
export function getGradients(): GradientSet {
  const files = fs.readdirSync(GRADIENTS_DIR).filter((file) => file.endsWith(".html"));
  const parsed = files
    .map((file) => parseGradientHtml(file, fs.readFileSync(path.join(GRADIENTS_DIR, file), "utf8")))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  // 접두어만 다른 두 파일(gradient_x, gradients_x)은 같은 id가 되어 한쪽 화면이 가려집니다.
  const repeated = parsed.find((gradient, index) => index > 0 && gradient.id === parsed[index - 1].id);
  if (repeated) throw new Error(`content/gradients: id "${repeated.id}"인 파일이 둘입니다. 파일 이름을 바꾸세요.`);
  return bundleGradients(parsed);
}
