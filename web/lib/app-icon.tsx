import { ImageResponse } from "next/og";

/** The radar mark of app/icon.svg, drawn at any size; `maskable` keeps it inside the safe zone. */
export function appIcon(size: number, { maskable = false, layer }: { maskable?: boolean; layer?: "foreground" | "background" } = {}): ImageResponse {
  // Android adaptive icons are two layers: the mark on transparency and the plain green square.
  if (layer === "background") return new ImageResponse(<div style={{ width: "100%", height: "100%", display: "flex", background: "#a7f36b" }} />, { width: size, height: size });
  const mark = layer === "foreground" ? 0.5 : maskable ? 0.62 : 1;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><g fill="none" stroke="#0c1308" stroke-width="2.4" stroke-linecap="round"><circle cx="16" cy="16" r="9.5"/><circle cx="16" cy="16" r="4.5"/><path d="M16 16 22.8 9.2"/></g></svg>`;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: layer === "foreground" ? "transparent" : "#a7f36b", borderRadius: maskable || layer ? 0 : size * 0.22 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img alt="" width={size * mark} height={size * mark} src={"data:image/svg+xml;base64," + Buffer.from(svg).toString("base64")} />
      </div>
    ),
    { width: size, height: size },
  );
}
