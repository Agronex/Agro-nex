import { createContext, useContext } from "react";
import type { UserSettings } from "../types";

export interface UserSettingsContextValue {
  settings: UserSettings;
  settingsAvailable: boolean;
  chatSession: number;
  updateSettings: (updater: (current: UserSettings) => UserSettings) => Promise<void>;
  resetSettings: () => Promise<void>;
}

export const UserSettingsContext = createContext<UserSettingsContextValue | undefined>(undefined);

export function useUserSettings() {
  const context = useContext(UserSettingsContext);
  if (!context) throw new Error("useUserSettings must be used within UserSettingsProvider");
  return context;
}
