// 정적 내보내기 결과(out/)를 로컬에서 띄우는 미리보기 서버. Node 내장 모듈만 씁니다.
// 주소를 파일로 찾는 규칙은 Cloudflare Pages와 같게 맞췄습니다: `/about` → about.html(지금 사이트는 한 장이라 index.html뿐),
// `/` → index.html, 없는 주소 → 404.html을 상태 404로.
//   npm run preview                 → http://localhost:3000
//   npm run preview -- --port 3211  (또는 -p 3211, PORT=3211 npm run preview)
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".wasm": "application/wasm",
  ".glb": "model/gltf-binary",
  ".ktx2": "image/ktx2",
  ".xml": "application/xml",
  ".webmanifest": "application/manifest+json",
};

/**
 * 요청 경로(쿼리 제외)를 out/ 안의 파일로 바꿉니다. 파일 시스템은 `isFile(상대 경로)`로만 봅니다(테스트에서 바꿔 끼움).
 * 돌려주는 값: { file: 상대 경로 | null, status }. file이 null이면 보낼 파일이 없습니다(404.html도 없음).
 */
export async function resolveRequest(pathname, isFile) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return { file: null, status: 400 };
  }
  if (decoded.includes("\0")) return { file: null, status: 400 };
  // 절대 경로로 정규화하면 `..`는 루트에서 멈춥니다(`/../x` → `/x`). 그래서 out/ 밖으로 나가지 않습니다.
  const clean = path.posix.normalize(`/${decoded.replaceAll("\\", "/")}`);
  const rel = clean.slice(1);
  const candidates = clean.endsWith("/")
    ? [`${rel}index.html`]
    : [rel, `${rel}.html`, `${rel}/index.html`];
  for (const candidate of candidates) {
    if (candidate !== "" && (await isFile(candidate))) return { file: candidate, status: 200 };
  }
  return (await isFile("404.html")) ? { file: "404.html", status: 404 } : { file: null, status: 404 };
}

/** `--port 3211`, `-p 3211`, `--port=3211`, 환경 변수 PORT 순으로 읽습니다. 기본 3000. */
export function readPort(argv, env) {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--port" || arg === "-p") return Number(argv[i + 1]);
    if (arg.startsWith("--port=")) return Number(arg.slice("--port=".length));
  }
  return env.PORT ? Number(env.PORT) : 3000;
}

function serve(root, port) {
  const isFile = async (rel) => {
    const full = path.join(root, rel);
    // 정규화를 거쳤어도 한 번 더: out/ 밖의 파일은 보내지 않습니다.
    if (!full.startsWith(root + path.sep)) return false;
    try {
      return (await stat(full)).isFile();
    } catch {
      return false;
    }
  };
  const server = createServer(async (request, response) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }
    const { pathname } = new URL(request.url ?? "/", "http://localhost");
    const { file, status } = await resolveRequest(pathname, isFile);
    if (!file) {
      response.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" }).end(`${status}\n`);
      return;
    }
    const full = path.join(root, file);
    response.writeHead(status, {
      "Content-Type": TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream",
      "Content-Length": (await stat(full)).size,
      // 미리보기는 빌드를 자주 바꾸므로 브라우저가 캐시하지 않게 합니다(실제 호스트의 캐시 정책과는 다릅니다).
      "Cache-Control": "no-store",
    });
    if (request.method === "HEAD") response.end();
    else createReadStream(full).pipe(response);
    console.log(`${status} ${pathname} → ${file}`);
  });
  server.listen(port, () => console.log(`out/ 미리보기: http://localhost:${port}`));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "out");
  const port = readPort(process.argv.slice(2), process.env);
  if (!Number.isInteger(port) || port <= 0) {
    console.error("포트가 올바르지 않습니다. 예: npm run preview -- --port 3211");
    process.exit(1);
  }
  stat(path.join(root, "index.html")).then(
    () => serve(root, port),
    () => {
      console.error("out/index.html이 없습니다. 먼저 npm run build를 실행합니다.");
      process.exit(1);
    },
  );
}
