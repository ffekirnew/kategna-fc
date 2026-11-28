// Inside Telegram the site runs as a Mini App: telegram-web-app.js (loaded in index.html)
// puts the launch details on window.Telegram.WebApp. In a normal browser initData is empty.
interface WebApp {
  initData: string;
  ready(): void;
  expand(): void;
  isVersionAtLeast(version: string): boolean;
  disableVerticalSwipes?(): void;
}

declare global {
  interface Window { Telegram?: { WebApp?: WebApp } }
}

const webApp = window.Telegram?.WebApp;
export const initData = webApp?.initData ?? "";
export const inTelegram = initData !== "";

export function startTelegram() {
  if (!webApp || !inTelegram) return;
  webApp.ready();
  webApp.expand();
  // Dragging players on the pitch would otherwise swipe the app closed.
  if (webApp.isVersionAtLeast("7.7")) webApp.disableVerticalSwipes?.();
}
