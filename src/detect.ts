/** Stable substrings from browser module MIME errors. */
export const MODULE_SCRIPT_HTML_MARKERS = [
  "Failed to load module script",
  "was blocked because of a disallowed MIME type",
  "is not a valid JavaScript MIME type",
  "is not a valid WebAssembly MIME type",
] as const;

function readMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (typeof error === "object" && error !== null && "message" in error) {
    const message = (error as { message: unknown }).message;
    if (typeof message === "string") return message;
  }
  return "";
}

function matchesMessage(error: unknown): boolean {
  const message = readMessage(error);
  if (!MODULE_SCRIPT_HTML_MARKERS.some((marker) => message.includes(marker))) return false;
  if (message.includes("text/html")) return true;

  // For other types, match the reported MIME value, not a URL or unrelated label.
  const reported =
    /Failed to load module script: Expected a (?:JavaScript(?:-or-Wasm| or WebAssembly)?|WebAssembly) module script but the server responded with a MIME type of ["']([^"']*)["']/.exec(message)?.[1] ??
    /Loading module from .+ was blocked because of a disallowed MIME type \(["“']([^"”']*)["”']\)/.exec(message)?.[1] ??
    /['"]([^'"]*)['"] is not a valid (?:JavaScript|WebAssembly) MIME type/.exec(message)?.[1];
  if (reported === undefined) return false;
  if (reported === "") return true;

  const type = reported.split(";", 1)[0].trim().toLowerCase();
  if (!/^[\w.+-]+\/[\w.+-]+$/.test(type)) return false;
  const isJavaScript =
    /^(?:text|application)\/(?:x-)?(?:javascript|ecmascript)$/.test(type) ||
    /^text\/(?:javascript1\.[0-5]|jscript|livescript)$/.test(type);
  return !isJavaScript && type !== "application/wasm";
}

function matchesCauseChain(error: unknown, seen: Set<object>): boolean {
  // Walk iteratively so a long or circular Error.cause chain cannot overflow.
  while (typeof error === "object" && error !== null) {
    if (seen.has(error)) return false;
    seen.add(error);
    if (matchesMessage(error)) return true;
    if (!("cause" in error)) return false;
    error = error.cause;
  }
  return matchesMessage(error);
}

export function isModuleScriptHtml(error: unknown): boolean {
  const seen = new Set<object>();
  if (matchesCauseChain(error, seen)) return true;
  if (typeof error !== "object" || error === null) return false;
  return (
    ("error" in error && matchesCauseChain(error.error, seen)) ||
    ("reason" in error && matchesCauseChain(error.reason, seen))
  );
}
