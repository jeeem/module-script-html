import { DEPLOY_KEY, readDeployTransition } from "./deploy.js";
import { isModuleScriptHtml } from "./detect.js";

const ONCE_KEY = "module-script-html:once";

declare global {
  interface Window {
    __MODULE_SCRIPT_HTML_DEPLOY_ID?: string;
  }
}

export interface InstallOptions {
  onBeforeReload?: (error: unknown) => void;
}

let installed = false;

export function installModuleScriptHtml(options?: InstallOptions): () => void {
  if (typeof window === "undefined") return () => {};
  if (installed) return () => {};
  installed = true;

  clearOnceGuardForNewDeploy();

  const onBeforeReload = options?.onBeforeReload;
  const target = window;
  const onError = (event: ErrorEvent) => {
    reloadOnce(event.error ?? event.message, onBeforeReload);
  };
  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    reloadOnce(event.reason, onBeforeReload);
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

// A tab can outlive the deploy it last reloaded for: `v1` -> reload -> `v2`
// loaded, then `v3` deploys and the next MIME error must recover once again.
// The guard is cleared only when the current deploy ID is a non-empty string
// that differs from the stored `next` deploy ID. When the current ID equals
// the stored one, or either side is missing or corrupt, the guard stays, so a
// broken deploy can never reload twice.
function clearOnceGuardForNewDeploy(): void {
  try {
    if (!sessionStorage.getItem(ONCE_KEY)) return;
    const transition = readDeployTransition();
    const storedNext = transition === null ? null : transition.next;
    const current = readDeployId();
    if (current === null || storedNext === null || storedNext === "") return;
    if (current === storedNext) return;
    sessionStorage.removeItem(ONCE_KEY);
  } catch {
    return;
  }
}

function reloadOnce(error: unknown, onBeforeReload?: (error: unknown) => void): void {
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
  try {
    onBeforeReload?.(error);
  } catch {
    // A failing callback must never block the recovery reload.
  }
  location.reload();
}

export default installModuleScriptHtml;
