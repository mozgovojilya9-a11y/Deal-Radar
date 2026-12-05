import type { MetadataRoute } from "next";

/** Installable app (Chrome, Edge, Safari): its own window and icon on Mac, Windows, iPhone and Android. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Deal Radar",
    short_name: "Deal Radar",
    description: "Выгодные объявления Marktplaats ниже рыночной цены: оценка по независимым ценам, прибыль и проверка подлинности.",
    lang: "ru",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#0b0e13",
    theme_color: "#0b0e13",
    categories: ["shopping", "finance", "utilities"],
    icons: [
      { src: "/icons/192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
