const DEPLOY_KEY = "module-script-html:deploy";

export interface DeployTransition {
  previous: string | null;
  next: string | null;
}

function isDeployTransition(value: unknown): value is DeployTransition {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    (typeof record.previous === "string" || record.previous === null) &&
    (typeof record.next === "string" || record.next === null)
  );
}

export function readDeployTransition(): DeployTransition | null {
  if (typeof window === "undefined") return null;

  try {
    const raw = window.sessionStorage?.getItem(DEPLOY_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isDeployTransition(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
