import { Download, Share, SquarePlus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { inTelegram } from "./telegram";

// Chrome and Edge on Android fire this when the site can be installed; it's kept so a
// button can show the install prompt later. It can fire before React starts, so the
// listener is added as soon as this module loads.
interface InstallEvent extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }
let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferred = e as InstallEvent;
  listeners.forEach((l) => l());
});
window.addEventListener("appinstalled", () => { deferred = null; listeners.forEach((l) => l()); });

const ua = navigator.userAgent;
const isIOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isAndroid = /Android/.test(ua);
export const installed = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

const KEY = "kategna.install-dismissed";
const dismissedAt = () => { try { return Number(localStorage.getItem(KEY) ?? 0); } catch { return 0; } };

// A card on Home asking players to add the site to their home screen.
export function InstallCard() {
  const [, rerender] = useState(0);
  const [hidden, setHidden] = useState(() => Date.now() - dismissedAt() < 14 * 86400000);
  useEffect(() => {
    const l = () => rerender((n) => n + 1);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);

  if (hidden || installed() || inTelegram || !(isIOS || isAndroid || deferred)) return null;
  const dismiss = () => {
    try { localStorage.setItem(KEY, String(Date.now())); } catch { /* private mode: hide for this visit only */ }
    setHidden(true);
  };
  const install = async () => {
    if (!deferred) return;
    await deferred.prompt();
    deferred = null;
    setHidden(true);
  };

  return (
    <section className="install-card" aria-label="Install the app">
      <img src="/apple-touch-icon.png" alt="" />
      <div className="install-text">
        <strong>Put Kategna on your home screen</strong>
        {deferred ? (
          <span>One tap, and it opens like an app: full screen, straight to this week's game.</span>
        ) : isIOS ? (
          <span>In Safari, tap <Share size={14} className="inline-icon" /> <b>Share</b>, then <SquarePlus size={14} className="inline-icon" /> <b>Add to Home Screen</b>.</span>
        ) : (
          <span>In Chrome, tap the <b>⋮</b> menu, then <b>Add to home screen</b> or <b>Install app</b>.</span>
        )}
      </div>
      {deferred && <button className="btn primary" onClick={install}><Download size={15} />Install</button>}
      <button className="btn icon ghost install-close" onClick={dismiss} aria-label="Not now"><X size={16} /></button>
    </section>
  );
}
