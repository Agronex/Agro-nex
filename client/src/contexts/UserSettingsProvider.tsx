import { ReactNode, useEffect, useRef, useState } from "react";
import { applySettingsToDocument, loadUserSettings, readCachedSettings, saveUserSettings } from "../services/userSettingsService";
import { DEFAULT_USER_SETTINGS, UserSettings } from "../types";
import { UserSettingsContext, UserSettingsContextValue } from "./UserSettingsContext";
import LoadingSpinner from "../components/LoadingSpinner";

// Remounted per UID so a previous account's settings and component state cannot carry over.
export function UserSettingsProvider({ uid, children }: { uid: string; children: ReactNode }) {
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [chatSession, setChatSession] = useState(0);
  const latest = useRef(DEFAULT_USER_SETTINGS);
  const confirmed = useRef<UserSettings | null>(null);

  useEffect(() => {
    let cancelled = false;
    const cached = readCachedSettings(uid);
    if (cached) applySettingsToDocument(cached);
    loadUserSettings(uid).then(loaded => {
      if (!cancelled) confirmed.current = loaded;
      return loaded;
    }).catch(() => {
      const fallback = cached ?? DEFAULT_USER_SETTINGS;
      return { ...fallback, privacy: { ...fallback.privacy, saveChatHistory: false } };
    }).then(loaded => {
      if (cancelled) return;
      latest.current = loaded;
      setSettings(loaded);
    });
    return () => {
      cancelled = true;
      applySettingsToDocument(DEFAULT_USER_SETTINGS);
    };
  }, [uid]);

  useEffect(() => {
    if (settings) applySettingsToDocument(settings);
  }, [settings]);

  const updateSettings: UserSettingsContextValue["updateSettings"] = async updater => {
    if (!confirmed.current) throw new Error("Reload settings before saving.");
    const next = updater(latest.current);
    latest.current = next;
    setSettings(next);
    try {
      confirmed.current = await saveUserSettings(uid, next);
    } catch (error) {
      if (latest.current === next) {
        latest.current = confirmed.current;
        setSettings(confirmed.current);
      }
      throw error;
    }
  };

  const resetSettings = async () => {
    setChatSession(n => n + 1);
    await updateSettings(current => ({ ...DEFAULT_USER_SETTINGS, privacy: current.privacy }));
  };

  if (!settings) return <LoadingSpinner size="lg" />;
  return <UserSettingsContext.Provider value={{ settings, settingsAvailable: confirmed.current !== null, chatSession, updateSettings, resetSettings }}>
    {!confirmed.current && <p role="alert" className="bg-yellow-50 p-3 text-yellow-900">
      Could not load settings. Chat history and preference changes are disabled until you reload.
    </p>}
    {children}
  </UserSettingsContext.Provider>;
}
