"use client";

import { useEffect, useState } from "react";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
type Platform = "prompt" | "ios" | "mac-safari" | "other";

const DISMISSED_KEY = "deal-radar-install-dismissed";

/** In a browser (not Telegram, not already installed): how to install Deal Radar as an app. */
export function InstallPrompt() {
  const [platform, setPlatform] = useState<Platform | null>(null);
  const [installEvent, setInstallEvent] = useState<InstallEvent | null>(null);

  useEffect(() => {
    const inTelegram = Boolean(window.Telegram?.WebApp?.initData);
    // The Mac, Windows and Android apps (apps/) mark their user agent: they are installed already.
    if (/DealRadarApp\//.test(navigator.userAgent)) return;
    const installed = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    let dismissed = false;
    try { dismissed = localStorage.getItem(DISMISSED_KEY) === "1"; } catch { /* private mode */ }
    if (inTelegram || installed || dismissed) return;
    const agent = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);
    const safari = /Safari/.test(agent) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS/.test(agent);
    const onPrompt = (event: Event) => { event.preventDefault(); setInstallEvent(event as InstallEvent); setPlatform("prompt"); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    // Chrome and Edge fire beforeinstallprompt; Safari never does and needs its own menu.
    const timer = window.setTimeout(() => setPlatform((current) => current ?? (ios ? "ios" : safari && /Macintosh/.test(agent) ? "mac-safari" : "other")), 1200);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.clearTimeout(timer); };
  }, []);

  if (!platform) return null;
  const dismiss = () => { try { localStorage.setItem(DISMISSED_KEY, "1"); } catch { /* ignore */ } setPlatform(null); };
  const install = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    const choice = await installEvent.userChoice.catch(() => null);
    if (choice?.outcome === "accepted") dismiss();
  };
  const how: Record<Platform, string> = {
    prompt: "Своё окно и иконка на компьютере — как обычная программа.",
    ios: "В Safari нажми «Поделиться» (квадрат со стрелкой) → «На экран „Домой“».",
    "mac-safari": "В Safari: меню «Файл» → «Добавить в Dock».",
    other: "В Chrome или Edge: значок установки в адресной строке или меню ⋮ → «Установить Deal Radar».",
  };
  return (
    <div className="install-prompt" role="region" aria-label="Установить приложение">
      <div className="install-mark" aria-hidden="true">◎</div>
      <div className="install-text"><b>Установи Deal Radar как приложение</b><span>{how[platform]}</span></div>
      {platform === "prompt" ? <button type="button" className="install-button" onClick={() => void install()}>Установить</button> : null}
      <button type="button" className="install-close" onClick={dismiss} aria-label="Скрыть">×</button>
    </div>
  );
}
