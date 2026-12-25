import { DEPLOY_KEY, readDeployTransition } from "./deploy.js";
import { isModuleScriptHtml } from "./detect.js";

const ONCE_KEY = "module-script-html:once";

declare global {
  interface Window {
    __MODULE_SCRIPT_HTML_DEPLOY_ID?: string;
  }
}

let installed = false;

export function installModuleScriptHtml(): () => void {
  if (typeof window === "undefined") return () => {};
  if (installed) return () => {};
  installed = true;

  resetOnceIfDeployChanged();

  const target = window;
  const onError = (event: ErrorEvent) => {
    reloadOnce(event.error ?? event.message);
  };
  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    reloadOnce(event.reason);
  };

  target.addEventListener("error", onError);
  target.addEventListener("unhandledrejection", onUnhandledRejection);

  let active = true;
  return () => {
    if (!active) return;
    active = false;
    target.removeEventListener("error", onError);
    target.removeEventListener("unhandledrejection", onUnhandledRejection);
    installed = false;
  };
}

function readDeployId(): string | null {
  if (
    typeof document === "object" &&
    document !== null &&
    typeof document.querySelector === "function"
  ) {
    const meta = document.querySelector('meta[name="deploy-id"]');
    if (typeof HTMLMetaElement !== "undefined" && meta instanceof HTMLMetaElement) {
      const content = meta.content.trim();
      if (content !== "") return content;
    }
  }
  const fromWindow = window.__MODULE_SCRIPT_HTML_DEPLOY_ID;
  if (typeof fromWindow === "string" && fromWindow.trim() !== "") return fromWindow.trim();
  return null;
}

function previousDeployId(): string | null {
  const raw = sessionStorage.getItem(DEPLOY_KEY);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null && "next" in parsed) {
      const next = (parsed as { next: unknown }).next;
      return typeof next === "string" ? next : null;
    }
  } catch {
    return null;
  }
  return null;
}

function resetOnceIfDeployChanged(): void {
  try {
    if (!sessionStorage.getItem(ONCE_KEY)) return;
    const current = readDeployId();
    if (!current) return;
    const transition = readDeployTransition();
    if (!transition || !transition.next) return;
    const storedNext = transition.next.trim();
    if (storedNext !== "" && current !== storedNext) {
      sessionStorage.removeItem(ONCE_KEY);
    }
  } catch {
    return;
  }
}

function reloadOnce(error: unknown): void {
  if (!isModuleScriptHtml(error)) return;
  try {
    if (sessionStorage.getItem(ONCE_KEY)) return;
    const previous = previousDeployId();
    const next = readDeployId();
    sessionStorage.setItem(DEPLOY_KEY, JSON.stringify({ previous, next }));
    sessionStorage.setItem(ONCE_KEY, "1");
  } catch {
    return;
  }
  location.reload();
}

export default installModuleScriptHtml;
