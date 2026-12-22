import { isModuleScriptHtml } from "./detect.js";

const ONCE_KEY = "module-script-html:once";

let installed = false;

export function installModuleScriptHtml(): () => void {
  if (typeof window === "undefined") return () => {};
  if (installed) return () => {};
  installed = true;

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

function reloadOnce(error: unknown): void {
  if (!isModuleScriptHtml(error)) return;
  try {
    if (sessionStorage.getItem(ONCE_KEY)) return;
    sessionStorage.setItem(ONCE_KEY, "1");
  } catch {
    return;
  }
  location.reload();
}

export default installModuleScriptHtml;
