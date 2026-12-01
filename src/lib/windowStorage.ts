import { parseDayWindow, type DayWindow } from "./volumeWindow";

export const WINDOW_STORAGE_KEY = "sn-analytics.volume-window";

type Store = Pick<Storage, "getItem" | "setItem">;

function browserStore(): Store | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null; // storage blocked (private mode, disabled cookies)
  }
}

/** The window this browser last applied, or null if none or it is invalid. */
export function readStoredWindow(store: Store | null = browserStore()): DayWindow | null {
  try {
    const raw = store?.getItem(WINDOW_STORAGE_KEY);
    return raw ? parseDayWindow(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function writeStoredWindow(window: DayWindow, store: Store | null = browserStore()): void {
  try {
    store?.setItem(WINDOW_STORAGE_KEY, JSON.stringify(window));
  } catch {
    // quota or blocked storage: the window is just not remembered
  }
}
