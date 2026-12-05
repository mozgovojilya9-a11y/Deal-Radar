"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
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

  const install = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    if ((await installEvent.userChoice.catch(() => null))?.outcome === "accepted") setInstalled(true);
  };
  const platforms = [...d.platforms].sort((a, b) => Number(b.key === platform) - Number(a.key === platform));

  return (
    <section className="sec">
      <div className="wrap">
        <div className="install-cta rv">
          {installed ? <p className="install-done"><Icon name="check" size={18} strokeWidth={2.2} />{d.installed}</p>
            : installEvent ? (
              <>
                <button type="button" className="btn btn-primary" onClick={() => void install()}>{d.installNow}<Icon name="arrow" size={16} className="arrow" /></button>
                <span className="muted small">{d.installHint}</span>
              </>
            ) : <a className="btn btn-primary" href={siteConfig.appPath}>{d.openApp}<Icon name="arrow" size={16} className="arrow" /></a>}
        </div>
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
