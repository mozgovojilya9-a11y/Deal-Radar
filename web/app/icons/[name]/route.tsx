import { appIcon } from "@/lib/app-icon";

/** PNG icons: the web app manifest (192, 512, maskable-512) and the sources of the native apps (1024). */
const ICONS: Record<string, { size: number; maskable?: boolean; layer?: "foreground" | "background" }> = {
  "192.png": { size: 192 }, "512.png": { size: 512 }, "maskable-512.png": { size: 512, maskable: true },
  // Sources for the Mac, Windows and Android apps (apps/), 1024 px.
  "1024.png": { size: 1024 }, "maskable-1024.png": { size: 1024, maskable: true },
  "foreground-1024.png": { size: 1024, layer: "foreground" }, "background-1024.png": { size: 1024, layer: "background" },
};

export const dynamic = "force-static";

export function generateStaticParams() {
  return Object.keys(ICONS).map((name) => ({ name }));
}

export async function GET(_request: Request, { params }: { params: Promise<{ name: string }> }) {
  const icon = ICONS[(await params).name];
  if (!icon) return new Response("Not found", { status: 404 });
  return appIcon(icon.size, { maskable: icon.maskable, layer: icon.layer });
}
