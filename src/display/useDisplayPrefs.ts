import { useCallback, useEffect, useMemo, useState } from "react";
import {
  DEFAULT_STORED_DISPLAY_PREFS,
  STORAGE_DISPLAY_PREFS,
  isDefaultStoredDisplayPrefs,
  normalizeStoredDisplayPrefs,
  resolveEffectiveDisplayPrefs,
  type DisplayWidth,
  type DisplayWidthChoice,
  type StoredDisplayPrefs,
} from "@core/displayPrefs";
import {
  applyStoredDisplayPrefsToDocument,
  loadStoredDisplayPrefs,
  resetDisplayPrefsStorage,
  saveStoredDisplayPrefs,
} from "./storage";

export interface DisplayPrefsSnapshot {
  stored: StoredDisplayPrefs;
  hasSavedPrefs: boolean;
}

export type DisplayPrefsPatch = Partial<Omit<StoredDisplayPrefs, "v" | "width">> & {
  width?: DisplayWidthChoice;
};

export function useDisplayPrefs(opts?: { defaultWidth?: DisplayWidth }) {
  const appDefaultWidth: DisplayWidth = opts?.defaultWidth ?? "focused";
  const [initial] = useState(() => loadStoredDisplayPrefs());
  const [storedPrefs, setStoredPrefs] = useState<StoredDisplayPrefs>(initial.prefs);
  const [hasSavedPrefs, setHasSavedPrefs] = useState<boolean>(initial.hasSavedPrefs);
  const [storageBlocked, setStorageBlocked] = useState<boolean>(!initial.storageAvailable);

  const prefs = useMemo(
    () => resolveEffectiveDisplayPrefs(storedPrefs, appDefaultWidth),
    [storedPrefs, appDefaultWidth],
  );

  useEffect(() => {
    applyStoredDisplayPrefsToDocument(storedPrefs, appDefaultWidth);
  }, [storedPrefs, appDefaultWidth]);

  // Sync cross-tab storage updates and bfcache pageshow without writing back (no write loop)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncFromStorage = () => {
      const loaded = loadStoredDisplayPrefs();
      if (!loaded.storageAvailable) return;
      setStoredPrefs(loaded.prefs);
      setHasSavedPrefs(loaded.hasSavedPrefs);
      applyStoredDisplayPrefsToDocument(loaded.prefs, appDefaultWidth);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === STORAGE_DISPLAY_PREFS) {
        syncFromStorage();
      }
    };
    const onPageShow = () => {
      syncFromStorage();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [appDefaultWidth]);

  const updatePrefs = useCallback(
    (patch: DisplayPrefsPatch) => {
      setStoredPrefs((prev) => {
        const merged: StoredDisplayPrefs = {
          v: 1,
          size: patch.size ?? prev.size,
          density: patch.density ?? prev.density,
          font: patch.font ?? prev.font,
          monoFont: patch.monoFont ?? prev.monoFont,
        };
        if (patch.width === "inherit") {
          // Omit width so each app uses its own default width
        } else if (patch.width !== undefined) {
          merged.width = patch.width;
        } else if (prev.width !== undefined) {
          merged.width = prev.width;
        }
        const next = normalizeStoredDisplayPrefs(merged);
        applyStoredDisplayPrefsToDocument(next, appDefaultWidth);
        if (isDefaultStoredDisplayPrefs(next)) {
          const ok = resetDisplayPrefsStorage();
          if (!ok) setStorageBlocked(true);
          else setHasSavedPrefs(false);
        } else {
          const ok = saveStoredDisplayPrefs(next);
          if (!ok) setStorageBlocked(true);
          else setHasSavedPrefs(true);
        }
        return next;
      });
    },
    [appDefaultWidth],
  );

  const restoreSnapshot = useCallback(
    (snapshot: DisplayPrefsSnapshot) => {
      const next = normalizeStoredDisplayPrefs(snapshot.stored);
      setStoredPrefs(next);
      applyStoredDisplayPrefsToDocument(next, appDefaultWidth);
      if (!snapshot.hasSavedPrefs) {
        const ok = resetDisplayPrefsStorage();
        if (!ok) setStorageBlocked(true);
        setHasSavedPrefs(false);
      } else {
        const ok = saveStoredDisplayPrefs(next);
        if (!ok) setStorageBlocked(true);
        setHasSavedPrefs(true);
      }
    },
    [appDefaultWidth],
  );

  const resetPrefs = useCallback(() => {
    const next: StoredDisplayPrefs = { ...DEFAULT_STORED_DISPLAY_PREFS };
    setStoredPrefs(next);
    applyStoredDisplayPrefsToDocument(next, appDefaultWidth);
    const ok = resetDisplayPrefsStorage();
    if (!ok) setStorageBlocked(true);
    setHasSavedPrefs(false);
  }, [appDefaultWidth]);

  const isDefault = isDefaultStoredDisplayPrefs(storedPrefs) && !hasSavedPrefs;
  const widthChoice: DisplayWidthChoice = storedPrefs.width ?? "inherit";

  return {
    prefs,
    storedPrefs,
    widthChoice,
    appDefaultWidth,
    hasSavedPrefs,
    isDefault,
    storageBlocked,
    updatePrefs,
    restoreSnapshot,
    resetPrefs,
  };
}
