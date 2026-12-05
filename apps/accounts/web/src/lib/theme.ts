export type ThemeMode = "system" | "light" | "dark";

/** Default is system: no attribute, so the page follows the device. */
export function applyTheme(mode: ThemeMode = "system") {
  const root = document.documentElement;
  if (mode === "system") {
    delete root.dataset.theme;
    return;
  }
  root.dataset.theme = mode;
}

export function themeMode(value: string | null | undefined): ThemeMode {
  if (value === "light" || value === "dark" || value === "system") return value;
  return "system";
}
