/** Which database backs the app, so the UI can warn when it is running on the fallback. */
export type DbStatus =
  | { mode: "postgres" }
  | { mode: "fallback"; reason: "not-configured" | "unavailable" };

let current: DbStatus = { mode: "fallback", reason: "not-configured" };

export function setDbStatus(status: DbStatus): void {
  current = status;
}

export function getDbStatus(): DbStatus {
  return current;
}
