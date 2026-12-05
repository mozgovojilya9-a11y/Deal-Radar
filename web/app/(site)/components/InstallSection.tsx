"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Dictionary } from "@/lib/site/i18n";
import { siteConfig } from "@/site-config";
import { Icon, type IconName } from "./Icon";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
type PlatformKey = "iphone" | "android" | "mac" | "windows";

const PLATFORM_ICON: Record<PlatformKey, IconName> = { iphone: "smartphone", android: "smartphone", mac: "laptop", windows: "laptop" };

function detectPlatform(): PlatformKey | null {
  const agent = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1)) return "iphone";
  if (/Android/.test(agent)) return "android";
  if (/Macintosh/.test(agent)) return "mac";
  if (/Windows/.test(agent)) return "windows";
  return null;
}

type BrowserKey = "safari" | "chrome" | "edge" | "firefox" | "other";
const BROWSER_NAME: Partial<Record<BrowserKey, string>> = { safari: "Safari", chrome: "Chrome", edge: "Edge", firefox: "Firefox" };

function detectBrowser(): BrowserKey {
  const agent = navigator.userAgent;
  if (/Edg\//.test(agent)) return "edge";
  if (/Firefox|FxiOS/.test(agent)) return "firefox";
  if (/Chrome|Chromium|CriOS/.test(agent)) return "chrome";
  if (/Safari/.test(agent)) return "safari";
  return "other";
}

/** Which install steps fit this device and browser. */
function guideFor(platform: PlatformKey | null, browser: BrowserKey): "safariMac" | "ios" | "chrome" | "edge" | "android" | "firefox" {
  if (platform === "iphone") return "ios";
  if (platform === "android") return "android";
  if (browser === "firefox") return "firefox";
  if (browser === "safari") return "safariMac";
  return browser === "edge" ? "edge" : "chrome";
}

const noSubscribe = () => () => {};
function subscribeDisplayMode(onChange: () => void) {
  const query = window.matchMedia("(display-mode: standalone)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** Install button (Chrome, Edge) and per-platform steps; the visitor's own platform comes first. */
export function InstallSection({ t }: { t: Dictionary }) {
  const d = t.download;
  // Known only in the browser: the server renders the neutral version.
  const platform = useSyncExternalStore(noSubscribe, detectPlatform, () => null);
  const standalone = useSyncExternalStore(subscribeDisplayMode, isStandalone, () => false);
  const browser = useSyncExternalStore(noSubscribe, detectBrowser, () => "other" as BrowserKey);
  const [guideOpen, setGuideOpen] = useState(false);
  const guideRef = useRef<HTMLDivElement>(null);
  const [installEvent, setInstallEvent] = useState<InstallEvent | null>(null);
  const [justInstalled, setInstalled] = useState(false);
  const installed = standalone || justInstalled;

  useEffect(() => {
    const onPrompt = (event: Event) => { event.preventDefault(); setInstallEvent(event as InstallEvent); };
    const onInstalled = () => { setInstalled(true); setInstallEvent(null); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, []);

  // Chrome and Edge allow a one-click install (once the site has been used a little); Safari and Firefox
  // never do, so the button then shows the steps for this exact browser.
  const install = async () => {
    if (!installEvent) {
      setGuideOpen(true);
      window.setTimeout(() => guideRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 50);
      return;
    }
    await installEvent.prompt();
    if ((await installEvent.userChoice.catch(() => null))?.outcome === "accepted") setInstalled(true);
  };
  const platforms = [...d.platforms].sort((a, b) => Number(b.key === platform) - Number(a.key === platform));

  return (
    <section className="sec">
      <div className="wrap">
        <div className="install-cta rv">
          {installed ? <p className="install-done"><Icon name="check" size={18} strokeWidth={2.2} />{d.installed}</p> : (
            <>
              <button type="button" className="btn btn-primary" onClick={() => void install()} aria-expanded={installEvent ? undefined : guideOpen}>{d.installNow}<Icon name="arrow" size={16} className="arrow" /></button>
              <a className="btn btn-ghost" href={siteConfig.appPath}>{d.openApp}</a>
              {installEvent ? <span className="muted small">{d.installHint}</span> : null}
            </>
          )}
        </div>
        {guideOpen && !installEvent && !installed ? (
          <div className="box install-guide" ref={guideRef} role="region" aria-label={d.guideTitle.replace("{browser}", BROWSER_NAME[browser] || d.yourBrowser)}>
            <h2 className="h3">{d.guideTitle.replace("{browser}", BROWSER_NAME[browser] || d.yourBrowser)}</h2>
            <ol className="install-steps">{d.guides[guideFor(platform, browser)].map((step) => <li key={step}>{step}</li>)}</ol>
            {guideFor(platform, browser) !== "firefox" ? <a className="btn btn-primary" href={siteConfig.appPath}>{d.openApp}<Icon name="arrow" size={16} className="arrow" /></a> : null}
          </div>
        ) : null}
        <div className="install-grid">
          {platforms.map((item) => (
            <article className={"box install-card rv" + (item.key === platform ? " on" : "")} key={item.key}>
              <div className="install-card-head">
                <span className="pipe-ico"><Icon name={PLATFORM_ICON[item.key as PlatformKey]} size={20} /></span>
                <h2 className="h3">{item.title}</h2>
                {item.key === platform ? <span className="install-badge">{d.thisDevice}</span> : null}
              </div>
              <ol className="install-steps">{item.steps.map((step) => <li key={step}>{step}</li>)}</ol>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
