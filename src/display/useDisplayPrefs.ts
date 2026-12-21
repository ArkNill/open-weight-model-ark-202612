import { useCallback, useEffect, useState } from "react";
import { DEFAULT_DISPLAY_PREFS, isDefaultDisplayPrefs, type DisplayPrefs } from "@core/displayPrefs";
import { applyDisplayPrefsToDocument, loadDisplayPrefs, resetDisplayPrefsStorage, saveDisplayPrefs } from "./storage";

export function useDisplayPrefs() {
  const [initial] = useState(() => loadDisplayPrefs());
  const [prefs, setPrefs] = useState<DisplayPrefs>(initial.prefs);
  const [storageBlocked, setStorageBlocked] = useState<boolean>(!initial.storageAvailable);

  useEffect(() => {
    applyDisplayPrefsToDocument(prefs);
  }, [prefs]);

  const updatePrefs = useCallback((patch: Partial<Omit<DisplayPrefs, "v">>) => {
    setPrefs((prev) => {
      const next: DisplayPrefs = { ...prev, ...patch, v: 1 };
      applyDisplayPrefsToDocument(next);
      const ok = saveDisplayPrefs(next);
      if (!ok) setStorageBlocked(true);
      return next;
    });
  }, []);

  const resetPrefs = useCallback(() => {
    const next: DisplayPrefs = { ...DEFAULT_DISPLAY_PREFS };
    setPrefs(next);
    applyDisplayPrefsToDocument(next);
    const ok = resetDisplayPrefsStorage();
    if (!ok) setStorageBlocked(true);
  }, []);

  return {
    prefs,
    isDefault: isDefaultDisplayPrefs(prefs),
    storageBlocked,
    updatePrefs,
    resetPrefs,
  };
}
