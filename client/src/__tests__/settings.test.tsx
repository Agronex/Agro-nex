import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import Settings from "../components/Settings";
import { UserSettingsProvider } from "../contexts/UserSettingsProvider";
import { useUserSettings } from "../contexts/UserSettingsContext";
import { loadUserSettings, saveUserSettings } from "../services/userSettingsService";
import { DEFAULT_USER_SETTINGS } from "../types";

vi.mock("../firebase", () => ({ auth: {}, db: {} }));
vi.mock("../services/userSettingsService", () => ({
  applySettingsToDocument: vi.fn(),
  loadUserSettings: vi.fn(),
  readCachedSettings: () => DEFAULT_USER_SETTINGS,
  saveUserSettings: vi.fn(),
}));

function HistoryState() {
  return <span>{useUserSettings().settings.privacy.saveChatHistory ? "Recording" : "Private"}</span>;
}

it("keeps chat private and prevents incomplete exports or deletion when settings cannot load", async () => {
  vi.mocked(loadUserSettings).mockRejectedValueOnce(new Error("Offline"));
  render(<UserSettingsProvider uid="first"><HistoryState /><Settings /></UserSettingsProvider>);
  expect(await screen.findByText("Private")).toBeVisible();
  expect(screen.queryByRole("button", { name: /Clear chats|Export profile/ })).toBeNull();
  expect(screen.getByRole("button", { name: "Logout" })).toBeEnabled();
});

it("restores the last confirmed privacy choice after a rejected save", async () => {
  vi.mocked(loadUserSettings).mockResolvedValueOnce({
    ...DEFAULT_USER_SETTINGS,
    privacy: { ...DEFAULT_USER_SETTINGS.privacy, saveChatHistory: false },
  });
  vi.mocked(saveUserSettings).mockRejectedValueOnce(new Error("Denied"));
  render(<UserSettingsProvider uid="second"><Settings /></UserSettingsProvider>);
  const history = await screen.findByRole("checkbox", { name: /Save chat history/ });
  fireEvent.click(history);
  expect(await screen.findByText("Save failed. Try again.")).toBeInTheDocument();
  expect(history).not.toBeChecked();
});
