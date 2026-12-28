export const DEFAULT_STORAGE_KEY = "module-script-html";
export const DEPLOY_KEY = `${DEFAULT_STORAGE_KEY}:deploy`;

export interface DeployTransition {
  previous: string | null;
  next: string | null;
}

export function normalizeStorageKey(storageKey?: string): string {
  const trimmed = typeof storageKey === "string" ? storageKey.trim() : "";
  return trimmed === "" ? DEFAULT_STORAGE_KEY : trimmed;
}

export function readDeployTransition(storageKey?: string): DeployTransition | null {
  if (typeof window === "undefined") return null;

  try {
    const raw = sessionStorage.getItem(`${normalizeStorageKey(storageKey)}:deploy`);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      !("previous" in parsed) ||
      !("next" in parsed)
    ) {
      return null;
    }

    const { previous, next } = parsed;
    if (previous !== null && typeof previous !== "string") return null;
    if (next !== null && typeof next !== "string") return null;
    return { previous, next };
  } catch {
    return null;
  }
}

export function resetReloadGuard(storageKey?: string): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.removeItem(`${normalizeStorageKey(storageKey)}:once`);
  } catch {
    // Storage may be unavailable (privacy mode, disabled cookies).
  }
}
