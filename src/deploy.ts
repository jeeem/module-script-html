export const DEPLOY_KEY = "module-script-html:deploy";

export interface DeployTransition {
  previous: string | null;
  next: string | null;
}

export function readDeployTransition(): DeployTransition | null {
  if (typeof window === "undefined") return null;

  try {
    const raw = sessionStorage.getItem(DEPLOY_KEY);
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
