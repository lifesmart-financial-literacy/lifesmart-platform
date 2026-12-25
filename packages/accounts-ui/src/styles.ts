import {
  brandColors,
  duration,
  ease,
  fonts,
  neutralColors,
  radius,
  shadow,
} from "@lifesmart-financial-literacy/tokens";

const c = { ...brandColors, ...neutralColors };
/** The app's token when it has one, so its theme wins. LifeSmart's own value when it does not. */
const color = (name: keyof typeof c) => `var(--ls-color-${name}, ${c[name]})`;

export const css = `
:host { display: inline-block; color: ${color("ink")}; font: 400 1rem/1.5 var(--ls-font-ui, ${fonts.ui}); text-align: left; }
:host([hidden]), [hidden] { display: none !important; }
* { box-sizing: border-box; }
a, button, summary { font: inherit; color: inherit; -webkit-tap-highlight-color: transparent; }
:focus-visible { outline: 3px solid ${color("violet-readable")}; outline-offset: 2px; }
.button {
  display: inline-flex; align-items: center; justify-content: center; gap: 0.625rem;
  min-height: 48px; padding: 0 1.25rem; border: 1px solid transparent; border-radius: ${radius.pill};
  background: ${color("ink")}; color: ${color("paper")}; font-weight: 700; text-decoration: none; cursor: pointer;
  transition: transform ${duration.fast} ${ease["out-soft"]};
}
.button:active { transform: scale(0.98); }
.button.quiet { background: transparent; color: ${color("ink")}; border-color: ${color("line")}; }
.mark { width: 0.75rem; height: 0.75rem; border-radius: 50%; background: ${color("green")}; }
details { position: relative; }
summary { display: flex; align-items: center; gap: 0.5rem; min-height: 44px; min-width: 44px; justify-content: center; border-radius: ${radius.pill}; cursor: pointer; list-style: none; }
summary::-webkit-details-marker { display: none; }
.face {
  display: grid; place-items: center; flex: none; width: 2.5rem; height: 2.5rem; border-radius: 50%;
  background: ${color("mint-100")}; color: ${color("ink")}; font-weight: 700; object-fit: cover;
}
.panel {
  position: absolute; right: 0; z-index: 50; width: min(18rem, calc(100vw - 2rem)); margin-top: 0.5rem; padding: 0.5rem;
  border: 1px solid ${color("line")}; border-radius: ${radius.card}; background: ${color("paper")}; box-shadow: ${shadow.lift};
  animation: enter ${duration.fast} ${ease["out-soft"]};
}
:host([align="start"]) .panel { right: auto; left: 0; }
.who { padding: 0.5rem 0.75rem; overflow-wrap: anywhere; }
.who strong, .who span { display: block; }
.muted { color: ${color("muted")}; font-size: 0.875rem; }
.group { margin: 0.25rem 0; padding: 0.25rem 0 0; border: 0; border-top: 1px solid ${color("line")}; }
.group > .muted { margin: 0; padding: 0.5rem 0.75rem 0.25rem; }
.item {
  display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; width: 100%; min-height: 44px; padding: 0.25rem 0.75rem;
  border: 0; border-radius: 0.75rem; background: transparent; text-align: left; text-decoration: none; cursor: pointer;
}
.item:hover { background: ${color("sand")}; }
.item[aria-current] { font-weight: 700; }
.item:disabled { opacity: 0.6; cursor: default; }
.problem { margin: 0; padding: 0.5rem 0.75rem; color: ${color("error")}; font-size: 0.875rem; }
.skeleton { width: 2.5rem; height: 2.5rem; border-radius: 50%; background: ${color("sand")}; animation: pulse 1.2s ease-in-out infinite alternate; }
.card {
  max-width: 32rem; margin: 0 auto; padding: 2rem; border: 1px solid ${color("line")}; border-radius: ${radius.panel};
  background: ${color("paper")}; box-shadow: ${shadow.card};
}
.card h1 { margin: 0 0 0.5rem; font-size: 1.5rem; line-height: 1.2; }
.card p { margin: 0 0 1.5rem; color: ${color("muted")}; }
.actions { display: flex; flex-wrap: wrap; gap: 0.75rem; }
:host(lifesmart-no-access) { display: block; }
@keyframes enter { from { opacity: 0; transform: translateY(-4px); } }
@keyframes pulse { to { opacity: 0.45; } }
@media (prefers-reduced-motion: reduce) { *, *::before { animation: none !important; transition: none !important; } }
@media (forced-colors: active) { .button, .face, .mark { border: 1px solid; } }
`;
