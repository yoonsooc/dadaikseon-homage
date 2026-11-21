import { CanvasTexture, SRGBColorSpace } from "three";
import type { GradientDefinition, GradientSet, GradientUniform } from "@/lib/gradients";
import { rampAverage, type Rgb } from "@/lib/light";
import {
  PLAIN_VERSION,
  STATIC_TILE,
  applyTone,
  dominantHue,
  isPlainTone,
  tileId,
  versionCounts,
  versionOf,
  type LookConfig,
  type Version,
} from "@/lib/look";

// gradient 화면과 지지직 화면을 그리는 단일 렌더러.
//
// 원본 HTML은 화면 하나마다 WebGL 컨텍스트를 만들지만 브라우저는 컨텍스트를 십여 개까지만 허용합니다.
// 그래서 숨긴 WebGL 캔버스 하나로 작은 그림들을 차례로 그려 2D 캔버스에 복사하고, 그 2D 캔버스를
// three.js 텍스처로 씁니다. gradient 파일이 늘어도 컨텍스트는 하나이고, 셰이더 소스가 같은 파일은
// 프로그램도 함께 씁니다. GLSL은 이 캔버스 안에서만 돌고 장면의 재질은 내장 재질 그대로라서,
// WebGPU와 WebGL2 어느 렌더러에서도 같은 텍스처를 씁니다.
//
// 그림(tile)은 "gradient 한 종류의 한 판"입니다. 0번 판은 원본 그대로이고, 1·2번 판은 같은 무늬를
// 색을 돌리고(따뜻한 판) 밝게 올려(밝은 판) 확대해 잘라 본 것입니다(lib/look.ts의 versionOf).
// 원본 HTML과 정의는 건드리지 않고, 셰이더 소스에 "잘라 볼 자리"와 "색 변환"만 덧붙여 씁니다.
// 여기에 지지직 화면 한 장이 더 있습니다.

/** 타워 화면용 텍스처의 크기(4:3)와 갱신 간격. 화면이 작아 20fps면 충분합니다. */
const TILE = { width: 256, height: 192 } as const;
const TILE_INTERVAL = 1000 / 20;
/** 그림들을 몇 조로 나눠 서로 다른 프레임에 그릴지. 60fps에서 한 프레임에 전체의 1/3만 그립니다. */
const TILE_GROUPS = 3;
/** 줌인·Full 화면(DOM 캔버스)의 갱신 간격과 긴 변의 상한(px) */
const SURFACE_INTERVAL = 1000 / 30;
const SURFACE_MAX_EDGE = 1280;

interface Program {
  handle: WebGLProgram;
  position: number;
  locations: Map<string, WebGLUniformLocation | null>;
}

interface Tile {
  /** null이면 지지직 화면입니다. */
  definition: GradientDefinition | null;
  version: Version;
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D | null;
  texture: CanvasTexture;
  /** WebGL을 쓸 수 없을 때 대신 그리는 정지 그림 */
  fallback: HTMLCanvasElement | null;
  /** 몇 번째 조인지와, 마지막으로 그린 시각(rAF 시각, ms) */
  group: number;
  drawn: number;
}

interface Surface {
  tile: Tile;
  context: CanvasRenderingContext2D | null;
}

// 원본 프래그먼트 셰이더에 덧붙이는 부분.
// - u_origin: 확대한 그림에서 잘라 볼 영역의 왼쪽 아래 구석(px). 원본은 좌표를 gl_FragCoord에서만 얻으므로
//   그 값에 더해 주면 "더 큰 그림의 한 부분"이 그려집니다(텍스처를 늘려 자르는 것과 달리 흐려지지 않습니다).
// - u_tone: 색 판의 색 변환(색상 회전, 밝기 곡선의 지수, 흰색 쪽으로 올림). lib/look.ts의 applyTone과 같은 식입니다.
const ORIGIN_UNIFORM = "uniform vec2 u_origin;";
const TONE_GLSL = `
uniform vec3 u_tone;
vec3 tvHsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y);
  float e = 1.0e-10;
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}
vec3 tvRgb(vec3 c) {
  vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
  vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
  return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}
void main() {
  gradientMain();
  // 원본 판(0, 1, 0)은 계산을 거치지 않아 전과 한 비트도 다르지 않습니다.
  if (u_tone.x != 0.0 || u_tone.y != 1.0 || u_tone.z != 0.0) {
    vec3 hsv = tvHsv(clamp(gl_FragColor.rgb, 0.0, 1.0));
    hsv.x = fract(hsv.x + u_tone.x);
    vec3 c = 1.0 - pow(1.0 - tvRgb(hsv), vec3(u_tone.y));
    gl_FragColor.rgb = mix(c, vec3(1.0), u_tone.z);
  }
}
`;

/** 원본 셰이더 소스에 잘라 보기와 색 변환을 덧붙입니다. 형식이 예상과 다르면 그대로 돌려줍니다(변형 없이 원본만 그려짐). */
function patchFragment(source: string): string {
  const main = /void\s+main\s*\(\s*\)/;
  const precision = /precision\s+\w+\s+float\s*;/;
  if (!main.test(source) || !precision.test(source)) return source;
  return (
    source
      .replace(precision, (line) => `${line}\n${ORIGIN_UNIFORM}`)
      .replace(/gl_FragCoord\.xy/g, "(gl_FragCoord.xy + u_origin)")
      .replace(main, "void gradientMain()") + TONE_GLSL
  );
}

// 지지직 화면(신호 없는 CRT). 영상 파일 없이 여기서 그립니다.
// - 알갱이 크기는 화면에 대한 비율로 정해, 작은 텍스처(256×192)와 줌인한 큰 화면이 같은 모습입니다.
// - 알갱이는 초당 20번 바뀝니다. 시각을 1/20초로 끊어 쓰므로 30fps로 그리는 큰 화면도 텍스처와 같은 순간에 같은 그림입니다.
// - 광과민성: 알갱이는 잘게 흩어져 화면 전체의 평균 밝기는 그대로입니다. 넓은 면이 함께 바뀌는 것은
//   초당 2번 바뀌는 옅은 얼룩(±7%), 9초에 한 번 내려오는 어두운 띠, 0.6Hz·±5%의 밝기 출렁임뿐입니다.
const STATIC_VERTEX = "attribute vec2 a_pos;\nvoid main() {\n  gl_Position = vec4(a_pos, 0.0, 1.0);\n}";
const STATIC_FRAGMENT = `precision highp float;
uniform vec2 u_res;
uniform float u_time;
float tvHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
void main() {
  vec2 uv = gl_FragCoord.xy / u_res;
  float frame = mod(floor(u_time * 20.0), 997.0);
  float slow = mod(floor(u_time * 2.0), 997.0);
  float fine = tvHash(floor(uv * vec2(128.0, 96.0)) + frame * vec2(17.0, 31.0));
  float smear = tvHash(floor(uv * vec2(32.0, 96.0)) + frame * vec2(7.0, 13.0));
  float blot = tvHash(floor(uv * vec2(16.0, 12.0)) + slow * vec2(3.0, 5.0));
  float v = fine * 0.6 + smear * 0.26 + blot * 0.14;
  v *= 0.84 + 0.16 * step(0.5, fract(uv.y * 48.0));
  float bar = fract(uv.y + u_time * 0.11);
  v *= 1.0 - 0.3 * smoothstep(0.0, 0.06, bar) * (1.0 - smoothstep(0.06, 0.28, bar));
  v *= 0.95 + 0.05 * sin(u_time * 3.8);
  v = 0.05 + 0.8 * v;
  gl_FragColor = vec4(v * vec3(0.95, 1.0, 1.05), 1.0);
}`;

function decodeRamp(definition: GradientDefinition): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(definition.ramp), (char) => char.charCodeAt(0));
}

function applyUniform(gl: WebGLRenderingContext, location: WebGLUniformLocation, { t, v }: GradientUniform): void {
  const list = v as number[];
  switch (t) {
    case "1i":
      return gl.uniform1i(location, v as number);
    case "1f":
      return gl.uniform1f(location, v as number);
    case "2f":
      return gl.uniform2f(location, list[0], list[1]);
    case "3f":
      return gl.uniform3f(location, list[0], list[1], list[2]);
    case "4f":
      return gl.uniform4f(location, list[0], list[1], list[2], list[3]);
    case "1fv":
      return gl.uniform1fv(location, list);
    case "2fv":
      return gl.uniform2fv(location, list);
    case "3fv":
      return gl.uniform3fv(location, list);
    case "4fv":
      return gl.uniform4fv(location, list);
  }
}

class GradientAtlas {
  /** 그림 id 전체(gradient의 판들, 그리고 지지직 화면). 화면 묶음을 이 순서로 만듭니다. */
  readonly tileIds: string[];
  private readonly set: GradientSet;
  private readonly tiles = new Map<string, Tile>();
  private readonly counts = new Map<string, number>();
  private readonly colors = new Map<string, Rgb>();
  private readonly surfaces = new Map<HTMLCanvasElement, Surface>();
  private readonly glCanvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext | null = null;
  private programs: Array<Program | null> = [];
  private staticProgram: Program | null = null;
  private ramps = new Map<string, WebGLTexture>();
  private users = 0;
  private frame = 0;
  private start = 0;
  private lastSurfaces = -Infinity;
  private readonly motion = window.matchMedia("(prefers-reduced-motion: reduce)");

  constructor(set: GradientSet, look: LookConfig) {
    this.set = set;
    this.glCanvas = document.createElement("canvas");
    this.glCanvas.width = TILE.width;
    this.glCanvas.height = TILE.height;
    // 컨텍스트가 유실되면 그리기를 멈췄다가, 복구되면 프로그램과 텍스처를 다시 만듭니다.
    this.glCanvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      this.programs = [];
      this.staticProgram = null;
      this.ramps.clear();
    });
    this.glCanvas.addEventListener("webglcontextrestored", () => {
      this.build();
      this.redraw();
    });

    const counts = versionCounts(set.gradients.length, look.palettes, look.maxTiles);
    set.gradients.forEach((definition, index) => {
      this.counts.set(definition.id, counts[index]);
      const baseHue = counts[index] > 1 ? dominantHue(decodeRamp(definition)) : 0;
      for (let version = 0; version < counts[index]; version++) {
        this.addTile(tileId(definition.id, version), definition, versionOf(definition.id, index, version, baseHue, look));
      }
    });
    this.addTile(STATIC_TILE, null, PLAIN_VERSION);
    this.tileIds = [...this.tiles.keys()];
  }

  private addTile(id: string, definition: GradientDefinition | null, version: Version): void {
    const canvas = document.createElement("canvas");
    canvas.width = TILE.width;
    canvas.height = TILE.height;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    this.tiles.set(id, {
      definition,
      version,
      canvas,
      context: canvas.getContext("2d"),
      texture,
      fallback: null,
      group: this.tiles.size % TILE_GROUPS,
      drawn: -Infinity,
    });
  }

  /** TV 화면 재질에 넣는 텍스처. 주기적으로 내용이 갱신됩니다. */
  texture(id: string): CanvasTexture | undefined {
    return this.tiles.get(id)?.texture;
  }

  /**
   * gradient 그림의 대표 색(sRGB 0~1): 색 램프의 평균에 그 판의 색 변환을 건 값. 화면 둘레 번짐과 바닥 빛 웅덩이의 색에 씁니다.
   * 지지직 화면처럼 램프가 없는 그림은 null입니다.
   */
  tileColor(id: string): Rgb | null {
    const cached = this.colors.get(id);
    if (cached) return cached;
    const tile = this.tiles.get(id);
    if (!tile?.definition) return null;
    const color = applyTone(rampAverage(decodeRamp(tile.definition)), tile.version.tone);
    this.colors.set(id, color);
    return color;
  }

  /** gradient 한 종류를 몇 판으로 그리는지(원본 포함) */
  versions(gradientId: string): number {
    return this.counts.get(gradientId) ?? 1;
  }

  /**
   * 텍스처를 쓰는 동안 그리기 루프를 돌립니다. 돌려받은 함수를 부르면 사용을 마칩니다.
   * 쓰는 곳이 하나도 없으면 루프를 멈추고 GPU 자원을 내려놓습니다.
   */
  retain(): () => void {
    if (this.users++ === 0) this.wake();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (--this.users === 0) this.sleep();
    };
  }

  /** 줌인·Full 화면의 DOM 캔버스를 등록합니다. 같은 렌더러가 그 캔버스의 크기에 맞춰 더 크게 그립니다. */
  attach(id: string, canvas: HTMLCanvasElement): () => void {
    const tile = this.tiles.get(id);
    if (!tile) return () => {};
    const surface: Surface = { tile, context: canvas.getContext("2d") };
    this.surfaces.set(canvas, surface);
    // 첫 프레임을 기다리지 않고 바로 그려 빈 화면이 보이지 않게 합니다. Full 모드로 크기가 바뀔 때도 같습니다.
    this.drawSurface(canvas, surface, this.time(performance.now()));
    const observer = new ResizeObserver(() => this.drawSurface(canvas, surface, this.time(performance.now())));
    observer.observe(canvas);
    const release = this.retain();
    return () => {
      observer.disconnect();
      this.surfaces.delete(canvas);
      release();
    };
  }

  private wake(): void {
    this.build();
    this.start = performance.now();
    // 조마다 첫 차례를 1/3 간격씩 늦춰, 한 프레임에 모든 그림을 몰아 그리지 않게 합니다.
    for (const tile of this.tiles.values()) {
      tile.drawn = this.start - TILE_INTERVAL + (tile.group * TILE_INTERVAL) / TILE_GROUPS;
    }
    this.motion.addEventListener("change", this.restart);
    this.restart();
  }

  private sleep(): void {
    cancelAnimationFrame(this.frame);
    this.motion.removeEventListener("change", this.restart);
    const gl = this.gl;
    if (gl) {
      for (const program of [...this.programs, this.staticProgram]) if (program) gl.deleteProgram(program.handle);
      for (const ramp of this.ramps.values()) gl.deleteTexture(ramp);
    }
    this.programs = [];
    this.staticProgram = null;
    this.ramps.clear();
    for (const tile of this.tiles.values()) tile.texture.dispose();
  }

  private restart = (): void => {
    cancelAnimationFrame(this.frame);
    this.redraw();
    // 동작 줄이기 설정에서는 정지 화면 한 장만 그리고 루프를 돌리지 않습니다.
    if (!this.motion.matches) this.frame = requestAnimationFrame(this.tick);
  };

  private time(now: number): number {
    return this.motion.matches ? 0 : (now - this.start) / 1000;
  }

  private redraw(): void {
    const time = this.time(performance.now());
    for (const tile of this.tiles.values()) this.drawTile(tile, time);
    for (const [canvas, surface] of this.surfaces) this.drawSurface(canvas, surface, time);
  }

  private tick = (now: number): void => {
    this.frame = requestAnimationFrame(this.tick);
    // 숨겨진 탭에서는 rAF가 멈추지만, 브라우저에 따라 드물게 오는 프레임까지 확실히 건너뜁니다.
    if (document.hidden) return;
    const time = this.time(now);
    for (const tile of this.tiles.values()) {
      if (now - tile.drawn < TILE_INTERVAL - 2) continue;
      tile.drawn = now;
      this.drawTile(tile, time);
    }
    if (this.surfaces.size > 0 && now - this.lastSurfaces >= SURFACE_INTERVAL - 2) {
      this.lastSurfaces = now;
      for (const [canvas, surface] of this.surfaces) this.drawSurface(canvas, surface, time);
    }
  };

  private drawTile(tile: Tile, time: number): void {
    if (!tile.context) return;
    this.paint(tile, tile.context, TILE.width, TILE.height, time);
    tile.texture.needsUpdate = true;
  }

  private drawSurface(canvas: HTMLCanvasElement, surface: Surface, time: number): void {
    if (!surface.context) return;
    // 3D 변환 안에서도 clientWidth는 변환 전 배치 크기(640×480, Full 모드에서는 뷰포트)입니다.
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let width = canvas.clientWidth * dpr;
    let height = canvas.clientHeight * dpr;
    if (width < 1 || height < 1) return;
    const shrink = Math.min(1, SURFACE_MAX_EDGE / Math.max(width, height));
    width = Math.round(width * shrink);
    height = Math.round(height * shrink);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    this.paint(surface.tile, surface.context, width, height, time);
  }

  /** 그림 하나를 width×height로 그려 2D 캔버스에 복사합니다. */
  private paint(tile: Tile, target: CanvasRenderingContext2D, width: number, height: number, time: number): void {
    const { definition, version } = tile;
    const gl = this.gl;
    const program = definition ? this.programs[definition.shader] : this.staticProgram;
    const ramp = definition ? this.ramps.get(definition.id) : undefined;
    if (!gl || !program || (definition && !ramp) || gl.isContextLost()) {
      this.paintFallback(tile, target, width, height);
      return;
    }

    // 캔버스 크기를 바꾸면 버퍼를 다시 잡으므로 커지기만 하게 두고, 그 왼쪽 아래 구석에 그립니다.
    const canvas = this.glCanvas;
    if (canvas.width < width || canvas.height < height) {
      canvas.width = Math.max(canvas.width, width);
      canvas.height = Math.max(canvas.height, height);
    }
    gl.viewport(0, 0, width, height);
    gl.useProgram(program.handle);
    gl.enableVertexAttribArray(program.position);
    gl.vertexAttribPointer(program.position, 2, gl.FLOAT, false, 0, 0);

    const location = (name: string): WebGLUniformLocation | null => {
      let found = program.locations.get(name);
      if (found === undefined) {
        found = gl.getUniformLocation(program.handle, name);
        program.locations.set(name, found);
      }
      return found;
    };

    if (definition && ramp) {
      gl.bindTexture(gl.TEXTURE_2D, ramp);
      // 프로그램을 여러 gradient가 함께 쓰므로 그릴 때마다 그 gradient의 유니폼을 다시 넣습니다.
      for (const name in definition.uniforms) {
        const found = location(name);
        if (found) applyUniform(gl, found, definition.uniforms[name]);
      }
      // 확대한 판은 "zoom배로 큰 그림"의 한 부분(width×height)만 그립니다.
      const fullWidth = Math.round(width * version.zoom);
      const fullHeight = Math.round(height * version.zoom);
      // 아래 다섯 개는 원본 HTML의 프레임 루프가 넣던 값입니다(마우스 반응은 쓰지 않아 가운데로 고정).
      const elapsed = (time + version.timeOffset) * definition.speed * version.rate;
      gl.uniform2f(location("u_res"), fullWidth, fullHeight);
      gl.uniform1f(location("u_time"), elapsed);
      gl.uniform1f(location("u_shift"), elapsed * definition.cycle * 0.2);
      gl.uniform1f(location("u_px"), Math.max(1, fullHeight / 900));
      gl.uniform3f(location("u_mouse"), 0.5, 0.5, 0);
      gl.uniform1i(location("u_ramp"), 0);
      gl.uniform2f(
        location("u_origin"),
        Math.round((fullWidth - width) * version.anchorX),
        Math.round((fullHeight - height) * version.anchorY),
      );
      gl.uniform3f(location("u_tone"), version.tone.hue, version.tone.gamma, version.tone.lift);
    } else {
      gl.uniform2f(location("u_res"), width, height);
      gl.uniform1f(location("u_time"), time);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // WebGL의 원점은 왼쪽 아래, 캔버스 이미지의 원점은 왼쪽 위입니다.
    target.drawImage(canvas, 0, canvas.height - height, width, height, 0, 0, width, height);
  }

  /** WebGL을 쓸 수 없는 환경: 색 램프를 가로로 펼친 정지 그림(지지직 화면은 회색 알갱이)으로 대신합니다. */
  private paintFallback(tile: Tile, target: CanvasRenderingContext2D, width: number, height: number): void {
    if (!tile.fallback) {
      const image = document.createElement("canvas");
      let pixels: Uint8ClampedArray<ArrayBuffer>;
      if (tile.definition) {
        image.width = tile.definition.rampWidth;
        image.height = tile.definition.rampHeight;
        pixels = new Uint8ClampedArray(decodeRamp(tile.definition));
        if (!isPlainTone(tile.version.tone)) {
          for (let index = 0; index + 3 < pixels.length; index += 4) {
            const toned = applyTone(
              [pixels[index] / 255, pixels[index + 1] / 255, pixels[index + 2] / 255],
              tile.version.tone,
            );
            for (let channel = 0; channel < 3; channel++) pixels[index + channel] = toned[channel] * 255;
          }
        }
      } else {
        image.width = 64;
        image.height = 48;
        pixels = new Uint8ClampedArray(image.width * image.height * 4);
        for (let index = 0; index < pixels.length; index += 4) {
          const gray = 24 + (Math.imul(index + 7, 0x9e3779b1) >>> 25);
          pixels.set([gray, gray, gray, 255], index);
        }
      }
      image.getContext("2d")?.putImageData(new ImageData(pixels, image.width, image.height), 0, 0);
      tile.fallback = image;
    }
    target.drawImage(tile.fallback, 0, 0, width, height);
  }

  /** 프로그램(셰이더 소스마다 하나, 지지직 화면용 하나)과 색 램프 텍스처(gradient마다 하나)를 만듭니다. */
  private build(): void {
    const gl = (this.gl ??= this.glCanvas.getContext("webgl", { alpha: false, antialias: false }));
    if (!gl || gl.isContextLost()) return;

    const compile = (type: number, source: string): WebGLShader | null => {
      const shader = gl.createShader(type);
      if (!shader) return null;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      return shader;
    };
    const link = (vertexSource: string, fragmentSource: string, label: string): Program | null => {
      const handle = gl.createProgram();
      const vertex = compile(gl.VERTEX_SHADER, vertexSource);
      const fragment = compile(gl.FRAGMENT_SHADER, fragmentSource);
      if (!handle || !vertex || !fragment) return null;
      gl.attachShader(handle, vertex);
      gl.attachShader(handle, fragment);
      gl.linkProgram(handle);
      // 링크가 끝난 프로그램은 셰이더 객체 없이도 동작합니다.
      gl.deleteShader(vertex);
      gl.deleteShader(fragment);
      if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) {
        console.warn(`[gradient] 셰이더 ${label}를 링크하지 못했습니다: ${gl.getProgramInfoLog(handle) ?? ""}`);
        gl.deleteProgram(handle);
        return null;
      }
      return { handle, position: gl.getAttribLocation(handle, "a_pos"), locations: new Map() };
    };
    this.programs = this.set.shaders.map(
      (source, index) =>
        // 덧붙인 소스가 어떤 기기에서 컴파일되지 않으면 원본 소스로 한 번 더 시도합니다(변형 없이 원본만 그려짐).
        link(source.vertex, patchFragment(source.fragment), String(index)) ??
        link(source.vertex, source.fragment, `${index}(원본)`),
    );
    this.staticProgram = link(STATIC_VERTEX, STATIC_FRAGMENT, "static");

    // 화면을 덮는 사각형 하나를 모든 프로그램이 함께 씁니다.
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    this.ramps.clear();
    gl.activeTexture(gl.TEXTURE0);
    for (const definition of this.set.gradients) {
      const texture = gl.createTexture();
      if (!texture) continue;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      for (const key of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, key, gl.LINEAR);
      for (const key of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, key, gl.CLAMP_TO_EDGE);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        definition.rampWidth,
        definition.rampHeight,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        decodeRamp(definition),
      );
      this.ramps.set(definition.id, texture);
    }
  }
}

export type { GradientAtlas };

// 페이지에 하나만 둡니다. 3D 장면(R3F 루트)과 화면 DOM(drei <Html>의 별도 React 루트)이 같은 렌더러를
// 써야 하므로 React 컨텍스트가 아니라 모듈 단위로 공유합니다.
let shared: GradientAtlas | null = null;

/** 렌더러를 (처음 한 번만) 만듭니다. 브라우저에서만 부릅니다. look은 처음 만들 때의 값이 쓰입니다. */
export function gradientAtlas(set: GradientSet, look: LookConfig): GradientAtlas {
  shared ??= new GradientAtlas(set, look);
  return shared;
}

/** 화면 DOM의 캔버스를 렌더러에 연결합니다(id는 그림 id). 렌더러가 아직 없으면 아무것도 하지 않습니다. */
export function attachGradientSurface(id: string, canvas: HTMLCanvasElement): () => void {
  return shared ? shared.attach(id, canvas) : () => {};
}
