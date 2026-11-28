import {
  brandColors,
  choiceColors,
  classroomColors,
  duration,
  ease,
  fonts,
  neutralColors,
  radius,
  shadow,
  text,
} from "./tokens.js";

function prefixed<T extends Record<string, string>>(prefix: string, o: T): Record<string, string> {
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [`${prefix}${k}`, v]));
}

const stack = (s: string): string[] => s.split(/,\s*/).map((f) => f.replace(/^'|'$/g, ""));

/**
 * Tailwind CSS v3 preset for the apps still on v3 (Buzzer web, Home, calculator):
 * `presets: [lifesmartTailwind3Preset]` in tailwind.config. Everything is under
 * `theme.extend` and classroom colours are namespaced, so adding it changes nothing until
 * a class uses it.
 */
export interface Tailwind3Preset {
  theme: {
    extend: {
      colors: Record<string, string>;
      fontFamily: Record<string, string[]>;
      fontSize: Record<string, [string, Record<string, string>]>;
      borderRadius: Record<string, string>;
      transitionTimingFunction: Record<string, string>;
      transitionDuration: Record<string, string>;
      boxShadow: Record<string, string>;
    };
  };
}

export const lifesmartTailwind3Preset: Tailwind3Preset = {
  theme: {
    extend: {
      colors: {
        ...brandColors,
        ...neutralColors,
        ...prefixed("classroom-", classroomColors),
        ...prefixed("choice-", choiceColors),
      },
      fontFamily: {
        display: stack(fonts.display),
        ui: stack(fonts.ui),
        classroom: stack(fonts.classroom),
        brand: stack(fonts.sans),
      },
      fontSize: Object.fromEntries(
        Object.entries(text).map(([k, t]): [string, [string, Record<string, string>]] => [
          k,
          [
            t.size,
            {
              ...("lineHeight" in t ? { lineHeight: t.lineHeight } : {}),
              ...("letterSpacing" in t ? { letterSpacing: t.letterSpacing } : {}),
              ...("fontWeight" in t ? { fontWeight: t.fontWeight } : {}),
            },
          ],
        ]),
      ),
      borderRadius: { ...radius },
      transitionTimingFunction: { ...ease },
      transitionDuration: { reveal: duration.reveal, leaderboard: duration.leaderboard },
      boxShadow: { ...shadow },
    },
  },
};
