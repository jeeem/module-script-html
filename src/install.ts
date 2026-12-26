import { normalizeStorageKey, readDeployTransition } from "./deploy.js";
import { isModuleScriptHtml } from "./detect.js";

declare global {
  interface Window {
    __MODULE_SCRIPT_HTML_DEPLOY_ID?: string;
  }
}

export interface InstallOptions {
  onBeforeReload?: (error: unknown) => void;
  reload?: () => void;
  shouldReload?: (error: unknown) => boolean;
  storageKey?: string;
}

let installed = false;

function isHtmlModuleFailure(target: EventTarget | null): boolean {
  let url: string;
  let initiator: "script" | "link";
  if (typeof window.HTMLScriptElement !== "undefined" && target instanceof window.HTMLScriptElement) {
    if (target.type.toLowerCase() !== "module" || !target.src) return false;
    url = target.src;
    initiator = "script";
  } else if (typeof window.HTMLLinkElement !== "undefined" && target instanceof window.HTMLLinkElement) {
    // Bundlers such as Vite emit <link rel="modulepreload"> for entry and shared chunks.
    // A stale preload served as text/html fires a non-bubbling error on the link.
    if (target.rel.toLowerCase() !== "modulepreload" || !target.href) return false;
    url = target.href;
    initiator = "link";
  } else {
    return false;
  }

  // A script or preload link can emit a plain Event with no MIME diagnostic.
  // Don't infer HTML from a generic load failure or an older request.
  const entries = window.performance?.getEntriesByName?.(url, "resource");
  const latest = entries?.[entries.length - 1];
  if (!latest || !("initiatorType" in latest) || latest.initiatorType !== initiator) return false;
  if (!("contentType" in latest) || typeof latest.contentType !== "string") return false;
  return latest.contentType.split(";", 1)[0].trim().toLowerCase() === "text/html";
}

export function installModuleScriptHtml(options?: InstallOptions): () => void {
  if (typeof window === "undefined") return () => {};
  if (installed) return () => {};
  installed = true;

  const {
    onBeforeReload,
    reload = () => location.reload(),
    shouldReload,
    storageKey,
  } = options ?? {};
  const prefix = normalizeStorageKey(storageKey);
  const onceKey = `${prefix}:once`;
  const deployKey = `${prefix}:deploy`;

  clearOnceGuardForNewDeploy(onceKey, prefix);

  const recover = (error: unknown) =>
    reloadOnce(error, reload, onBeforeReload, shouldReload, onceKey, deployKey);
  const target = window;
  const onError = (event: ErrorEvent) => {
    const error = event.error ?? event.message;
    if (isModuleScriptHtml(error)) recover(error);
    else if (isHtmlModuleFailure(event.target)) recover(event);
  };
  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    if (isModuleScriptHtml(event.reason)) recover(event.reason);
  };

  // Resource errors on script elements do not bubble.
  target.addEventListener("error", onError, true);
  target.addEventListener("unhandledrejection", onUnhandledRejection);

  let active = true;
  return () => {
    if (!active) return;
    active = false;
    target.removeEventListener("error", onError, true);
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

function previousDeployId(deployKey: string): string | null {
  const raw = sessionStorage.getItem(deployKey);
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

// A tab can outlive the deploy it last reloaded for: `v1` -> reload -> `v2`
// loaded, then `v3` deploys and the next MIME error must recover once again.
// The guard is cleared only when the current deploy ID is a non-empty string
// that differs from the stored `next` deploy ID. When the current ID equals
// the stored one, or either side is missing or corrupt, the guard stays, so a
// broken deploy can never reload twice.
function clearOnceGuardForNewDeploy(onceKey: string, storageKey: string): void {
  try {
    if (!sessionStorage.getItem(onceKey)) return;
    const transition = readDeployTransition(storageKey);
    const storedNext = transition === null ? null : transition.next;
    const current = readDeployId();
    if (current === null || storedNext === null || storedNext === "") return;
    if (current === storedNext) return;
    sessionStorage.removeItem(onceKey);
  } catch {
    return;
  }
}

function reloadOnce(
  error: unknown,
  reload: () => void,
  onBeforeReload: ((error: unknown) => void) | undefined,
  shouldReload: ((error: unknown) => boolean) | undefined,
  onceKey: string,
  deployKey: string,
): void {
  try {
    if (sessionStorage.getItem(onceKey)) return;
  } catch {
    return;
  }
  if (shouldReload) {
    try {
      if (!shouldReload(error)) return;
    } catch {
      // A failing predicate must never block the recovery reload.
    }
  }
  try {
    if (sessionStorage.getItem(onceKey)) return;
    const previous = previousDeployId(deployKey);
    const next = readDeployId();
    sessionStorage.setItem(deployKey, JSON.stringify({ previous, next }));
    sessionStorage.setItem(onceKey, "1");
  } catch {
    return;
  }
  try {
    onBeforeReload?.(error);
  } catch {
    // A failing callback must never block the recovery reload.
  }
  reload();
}

export default installModuleScriptHtml;
