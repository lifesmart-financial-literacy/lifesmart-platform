# LifeSmart design and motion

This is the canonical design and motion guide for every LifeSmart app. Agent
rules in each repo (`.cursor/rules/lifesmart-ui.mdc`, and `AGENTS.md` /
`CLAUDE.md` / `CONTRIBUTING.md` where those files exist) point here. If a
repo rule and this guide disagree, treat this guide as the source of truth
and open a docs PR.

The reference feel is the accounts site at
[accounts.lifesmartfinance.com](https://accounts.lifesmartfinance.com):
clear hierarchy, LifeSmart colour and type, buttery motion, and a layout
that works on a phone in light and dark mode.

## Principles

1. **One visual language.** Colour, type, radius, shadow, duration and
   easing come from [`@lifesmart-financial-literacy/tokens`](../../packages/tokens).
   Do not invent a one-off hex, duration or curve.
2. **Components first, effects second.** Start with a component library,
   then add motion and effects. Do not hand-roll a button, dialog, input
   or card when the library has one.
3. **Motion is a feature, not decoration.** Every animation has a job:
   orientation (page and route transitions), feedback (press, hover,
   focus), or progress (skeletons). If it does not help, cut it.
4. **Everyone can use it.** Respect `prefers-reduced-motion`, keep focus
   visible, and keep text contrast at WCAG AA. Animation must never be
   the only way to understand a change.
5. **Stay at 60fps.** Animate `transform` and `opacity` only. Do not
   animate `width`, `height`, `top`, `left`, `margin` or `box-shadow`
   blurs. Entrances travel **16px or less**.

## Tokens

Install or vendor `@lifesmart-financial-literacy/tokens`. See the
[package README](../../packages/tokens/README.md) and
[shared packages](../infrastructure/shared-packages.md).

| Need                         | Token                                                                                                                                          |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Colour, type, radius, shadow | `tokens.color`, `font`, `text`, `radius`, `shadow` - CSS `--ls-*`                                                                              |
| Durations                    | `fast` 180ms, `base` 420ms, `slow` 720ms. Classroom-only extras: `reveal` 650ms, `leaderboard` 1800ms                                          |
| Easings                      | `out-soft`, `out-quick`, `in-out-soft`, `spring` (CSS cubic-bezier)                                                                            |
| Springs (Motion / motion-v)  | `spring.snappy`, `spring.soft`, `spring.gentle`                                                                                                |
| CSS motion utilities         | `@lifesmart-financial-literacy/tokens/motion.css` (`.ls-page-enter`, `.ls-interactive`, `.ls-card-interactive`, `.ls-skeleton`, `.ls-fade-in`) |

`tokens.css` already zeroes every `--ls-duration-*` under
`prefers-reduced-motion: reduce`. Prefer those variables over hardcoded
milliseconds so reduced motion is free.

Do not add a fourth general-purpose duration. `reveal` and `leaderboard`
stay in the classroom / game layer (Buzzer). `soft` is the default spring
(copied from Marketing-Site). `snappy` is for buttons and small controls;
`gentle` is for large panels.

## Component libraries

Pick the stack that matches the app, then stay in it.

### React (Buzzer web, budget-tool, Home, Marketing-Site, Net Worth Tool, spzero, calculator, Life Balance)

- **Base:** [shadcn/ui](https://ui.shadcn.com) (copy the primitives into the
  app, styled with LifeSmart tokens). If the app already has an equivalent
  kit (Buzzer's `@/ui/*`, Marketing's own components), reuse that kit and
  follow shadcn patterns when adding a new primitive. Do not install a
  second, parallel button/card system.
- **Animation:** [Motion](https://motion.dev) (`motion/react`). Marketing
  and the shared helpers import `m` under `LazyMotion` where the bundle
  is tight; otherwise `motion` is fine.
- **Effects:** [Magic UI](https://magicui.design), [Animate UI](https://animate-ui.com),
  [React Bits](https://reactbits.dev) for signature moments (a hero, a
  featured card, a success state). One or two per page, not on every row.
- **Shared helpers:** [`@lifesmart-financial-literacy/motion-react`](../../packages/motion-react)
  for `usePrefersReducedMotion`, `Reveal`, `Stagger`, `PageTransition`,
  `Pressable`, `Skeleton`, and the standard variants. Vendor or install
  it the same way as tokens when the registry is unavailable.

### Vue (Financial Quiz)

- **Base:** [shadcn-vue](https://www.shadcn-vue.com).
- **Animation:** [Motion for Vue](https://motion.dev/docs/vue) (`motion-v`).
- **Effects:** [Inspira UI](https://inspira-ui.com) (Vue-friendly
  equivalents of Magic UI / React Bits).
- Use the same duration, easing and spring tokens. Port the helper
  ideas (`Reveal`, `Stagger`, `PageTransition`, `Skeleton`) rather than
  depending on the React package.

### Server-rendered HTML (accounts.lifesmartfinance.com)

The accounts app is a Hono Worker that serves plain HTML and a small
external script. **Do not turn it into a React or Vue SPA** just to use
shadcn. Apply this guide with LifeSmart tokens, `motion.css` utilities
(or the same rules inlined), CSS page enters, button and card
micro-interactions, skeletons, and `prefers-reduced-motion`. Keep the
CSP (`script-src 'self'`) intact.

## Motion rules

These apply in every framework.

- **Three durations, three curves** for everyday UI: `fast` + `out-quick`
  (hover, press, focus, small state flips), `base` + `out-soft`
  (entrances, page transitions), `slow` + `out-soft` (large reveals).
  Springs replace a duration/easing pair when the motion should settle
  with a physical feel (`snappy` / `soft` / `gentle`).
- **Page and route transitions** on every screen. Fade and a short
  translate (≤16px). Honour reduced motion by fading only, or by
  skipping the animation.
- **Micro-interactions** on buttons and cards: hover lifts 2–4px,
  active scales to about `0.98`, focus is a visible ring (never
  `outline: none` without a replacement). Disabled controls do not
  lift or scale.
- **Skeletons, not spinners**, for content that will occupy a known
  layout. Use `Skeleton` / `.ls-skeleton` in the shape of the result.
  A compact `role="status"` message is fine for an indeterminate wait
  that has no layout yet.
- **Stagger** lists and card grids (default 70ms between children).
  Cap the stagger so a long list does not take seconds to appear.
- **No looped animation above the fold** except a deliberate, documented
  exception (for example Marketing's marquee).
- **Reduced motion:** detect `prefers-reduced-motion: reduce`. Collapse
  motion to an instant opacity change, or to no animation. Never persist
  a transform that reduced-motion users cannot reset. Test this on every
  visual change, not just once.

CSS cheatsheet:

```css
@import "@lifesmart-financial-literacy/tokens/tokens.css";
@import "@lifesmart-financial-literacy/tokens/motion.css";

.card {
  border-radius: var(--ls-radius-card);
}
```

```html
<main class="ls-page-enter">...</main>
<button class="ls-interactive">Save</button>
<article class="ls-card-interactive">...</article>
<div class="ls-skeleton" style="height:1rem" aria-hidden="true"></div>
```

React cheatsheet:

```ts
import { motion } from "motion/react";
import {
  PageTransition,
  Pressable,
  Reveal,
  Skeleton,
  Stagger,
  transition,
  usePrefersReducedMotion,
} from "@lifesmart-financial-literacy/motion-react";
```

## Accessibility

- Visible `:focus-visible` on every interactive control. Contrast for
  text and focus rings meets WCAG AA against the background it sits on.
- Motion is never the only indicator of state (also use text, colour
  that is not the only cue, or `aria-live` where a status changes).
- Skeletons and loading regions expose `aria-busy` / `role="status"`
  as appropriate, and the finished content is in the tab order.
- Hit targets are at least 40px (48px on primary actions and forms).

## Words

Write for a teacher in a hurry, on a phone, who has never seen the app.

- Say what a thing does, in everyday words. If a colleague outside the tech team would ask what a
  word means, change it.
- UK spelling. Short sentences. Talk to the reader as "you", and to LifeSmart as "we".
- Never use an em dash. Use a comma, a colon or two sentences.
- **An error says what happened and what to do next.** "That link is too old. Ask for a new one."
- **An empty list says what will appear there, and offers the first step** when there is one.
- A button says what it does: "Send invitation", not "Submit". The message after it matches:
  "Invitation sent."

| Say                                 | Not                             |
| ----------------------------------- | ------------------------------- |
| sign in, sign out                   | log in, login, log out          |
| invitation (the thing), invite (do) | an invite                       |
| organisation; school when it is one | tenant, customer, org           |
| two-step sign-in                    | 2FA, MFA                        |
| signed in, signed out, device       | session                         |
| exception                           | override, grant, denial         |
| level, role, permission             | access level key, entitlement   |
| cancel (an invitation), turn off    | revoke, invalidate, deprovision |

Pages that ask an IT team to copy something from another service use that service's own words, such
as "Client ID", so the two can be matched. `test/wording.test.ts` in `apps/accounts` checks the
pages customers see.

## Adding this to an app

1. Vendor or install tokens (and `motion.css` if the app is not on the
   React helpers).
2. Add the agent rule file `.cursor/rules/lifesmart-ui.mdc` (already
   present in suite repos) and keep it pointed at this guide.
3. Adopt the component library for the app's framework, themed with
   LifeSmart tokens. Existing primitives stay; new ones follow this
   standard.
4. Put `PageTransition` (or `.ls-page-enter`) on routes, `Pressable` or
   `.ls-interactive` on buttons, and skeletons on known-layout waits.
5. Check the page with the system "reduce motion" setting on, and with
   the animation inspector: no layout-property animations, no jank.

## Pilot surfaces

The first places this standard is applied to internal / staff-facing
UI, rather than a full rewrite of every app:

- Accounts site (`apps/accounts` in this repo)
- Buzzer `/staff`
- Budget Tool

Further apps should be upgraded in this order (rough size in the PR
that lands the first pilots).
