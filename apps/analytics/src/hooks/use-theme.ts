import { useEffect, useState } from "react";

import { currentTheme, subscribeTheme, type Theme } from "@/lib/theme";

/** The light or dark look currently applied to the page. */
export function useTheme(): Theme {
  const [theme, setTheme] = useState<Theme>(currentTheme);
  useEffect(() => subscribeTheme(setTheme), []);
  return theme;
}
