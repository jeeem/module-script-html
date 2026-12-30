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

type ModuleResource = { url: string; kind: "script" | "preload" };

function moduleResource(target: EventTarget | null): ModuleResource | undefined {
  if (typeof window.HTMLScriptElement !== "undefined" && target instanceof window.HTMLScriptElement) {
    if (target.type.toLowerCase() === "module" && target.src) {
      return { url: target.src, kind: "script" };
    }
  }
  if (typeof window.HTMLLinkElement !== "undefined" && target instanceof window.HTMLLinkElement) {
    // Bundlers such as Vite emit <link rel="modulepreload"> for entry and shared chunks.
    // A stale preload served as text/html fires a non-bubbling error on the link.
    if (target.rel.toLowerCase() === "modulepreload" && target.href) {
      return { url: target.href, kind: "preload" };
    }
  }
}

function isHtmlModuleFailure({ url, kind }: ModuleResource): boolean {
  // A script or preload link can emit a plain Event with no MIME diagnostic.
  // Don't infer HTML from a generic load failure or an older request.
  const entries = window.performance?.getEntriesByName?.(url, "resource");
  const latest = entries?.[entries.length - 1];
  if (!latest) return false;
  // Chromium does not report initiatorType "link" for modulepreload requests:
  // a static <link rel="modulepreload"> is "other", and a link inserted by a
  // module script is "script". Only script elements require a matching initiator.
  if (kind === "script" && (!("initiatorType" in latest) || latest.initiatorType !== "script")) {
    return false;
  }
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

  clearOnceGuardForNewDeploy(`${prefix}:once`, prefix);

  const recover = (error: unknown, scriptUrl?: string) =>
    reloadOnce(error, reload, onBeforeReload, shouldReload, prefix, scriptUrl);
  const target = window;
  const onError = (event: ErrorEvent) => {
    const error = event.error ?? event.message;
    const resource = moduleResource(event.target);
    const scriptUrl = resource?.kind === "script" ? resource.url : undefined;
    if (isModuleScriptHtml(error)) recover(error, scriptUrl);
    else if (resource && isHtmlModuleFailure(resource)) recover(event, scriptUrl);
  };
  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    if (isModuleScriptHtml(event.reason)) recover(event.reason);
  };

  // Resource errors on scripts and preload links do not bubble.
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
  prefix: string,
  scriptUrl?: string,
): void {
  const onceKey = `${prefix}:once`;
  const deployKey = `${prefix}:deploy`;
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
    const failedUrlKey = `${prefix}:failed-url`;
    if (scriptUrl) sessionStorage.setItem(failedUrlKey, scriptUrl);
    else sessionStorage.removeItem(failedUrlKey);
  } catch {
    // Optional URL metadata must not block a guarded reload.
  }
  try {
    onBeforeReload?.(error);
  } catch {
    // A failing callback must never block the recovery reload.
  }
  reload();
}

export default installModuleScriptHtml;
