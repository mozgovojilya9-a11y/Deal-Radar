import { appIcon } from "@/lib/app-icon";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

/** Home-screen icon on iPhone and iPad ("На экран Домой"). iOS rounds the corners itself. */
export default function AppleIcon() {
  return appIcon(180, { maskable: true });
}
