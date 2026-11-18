import Link from "next/link";

export default function NotFound() {
  return (
    <main className="pointer-events-none fixed inset-0 z-20 grid place-items-center p-6">
      <div className="hud-plate pointer-events-auto max-w-sm p-6 text-sm">
        <h1 className="font-display text-lg text-white">404 // SIGNAL LOST</h1>
        <p className="mt-3 tracking-normal text-studio-300 normal-case">요청한 화면을 찾지 못했습니다.</p>
        <Link href="/" className="hud-plate hud-button mt-5 inline-block px-3 py-2 text-white">
          ← 그리드로
        </Link>
      </div>
    </main>
  );
}
