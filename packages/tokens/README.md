# @lifesmart-financial-literacy/tokens

LifeSmart design tokens (colour, type, radius, motion, shadow) in four shapes:

| Entry point                                       | For                                                                      |
| ------------------------------------------------- | ------------------------------------------------------------------------ |
| `@lifesmart-financial-literacy/tokens/tokens.css` | Any app: plain CSS custom properties, all `--ls-*`                       |
| `@lifesmart-financial-literacy/tokens/theme.css`  | Tailwind CSS **v4** preset (`@theme` block)                              |
| `@lifesmart-financial-literacy/tokens/motion.css` | Page-enter, interactive, card and skeleton utilities                     |
| `@lifesmart-financial-literacy/tokens/tailwind3`  | Tailwind CSS **v3** preset object                                        |
| `@lifesmart-financial-literacy/tokens`            | The same values as typed JS (`tokens`, `brandColors`, `rgbChannels` ...) |

The source of truth is `src/tokens.ts`; the CSS files are generated into `dist/` by
`npm run build`.

## Use

**Tailwind v4** (Marketing-Site, NA, networth, spzero):

```css
@import "tailwindcss";
@import "@lifesmart-financial-literacy/tokens/theme.css";
```

Gives `bg-ink`, `text-green`, `border-line`, `rounded-card`, `font-display`, `text-hero`,
`ease-out-soft`, `shadow-lift`, plus namespaced classroom colours `bg-classroom-primary`,
`bg-choice-a` ... Brand names are the same as Marketing-Site's, so Marketing can replace its
"Brand core / Neutrals / Type / Radii / Motion / Shadows" block with this import. Note that,
as in Marketing today, `--color-green-600` / `-400` / `-200` and `--color-teal-*` replace
Tailwind's default shades of the same name.

**Tailwind v3** (Buzzer web, Home, calculator):

```ts
import { lifesmartTailwind3Preset } from "@lifesmart-financial-literacy/tokens/tailwind3";
export default { presets: [lifesmartTailwind3Preset] /* ... */ };
```

Everything is under `theme.extend`, classroom colours are prefixed, and brand families that share a name with a Tailwind default palette (`blue`, `green`, `teal`, `violet`, `cyan`, `pink`) are exposed as `ls-blue`, `ls-green-600` ... so `bg-blue-500` keeps working. Adding the preset changes nothing visually until a class uses it (Buzzer's own `primary`, `accent`, `fg` ...
keep working).

**Plain CSS** (Lifebalance, anything else):

```css
@import "@lifesmart-financial-literacy/tokens/tokens.css";
.card {
  border-radius: var(--ls-radius-card);
  color: var(--ls-color-ink);
}
```

`tokens.css` also has `--ls-classroom-*-rgb` channel variables for Buzzer-style
`rgb(var(--x) / <alpha-value>)`, a `[data-ls-theme="classroom-night"]` palette, spring
physics variables (`--ls-spring-soft-stiffness` …), motion numbers, and zeroes
every `--ls-duration-*` under `prefers-reduced-motion: reduce`.

`motion.css` adds `.ls-page-enter`, `.ls-fade-in`, `.ls-interactive`,
`.ls-card-interactive` and `.ls-skeleton`, all of which stop under reduced motion.
The suite design and motion standard is in [docs/design](../../docs/design/README.md).

Fonts are referenced by family name only; each app keeps loading its own font files.

## Sources

Values are copied from existing apps, not invented (`src/tokens.test.ts` pins them):

| Tokens                                                                                      | Source                                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Brand colours, neutrals                                                                     | Marketing-Site `src/app/globals.css`, `@theme` "Brand core" and "Neutrals" (plus `cream`, `sand`, `pink`, readable variants, `success`, `error` from the "Palette recovered from Ali's October redesign" section) |
| Type: `display` / `sans` / `ui` families, `hero` / `display` / `title` / `lead` / `eyebrow` | Marketing-Site `globals.css` "Type" and `src/app/fonts.css` (Boldonse, Hanken Grotesk, Schibsted Grotesk)                                                                                                         |
| Radius `card` / `panel` / `pill`                                                            | Marketing-Site `globals.css` "Radii"                                                                                                                                                                              |
| Ease `out-soft` / `out-quick` / `in-out-soft`, duration `fast` / `base` / `slow`            | Marketing-Site `globals.css` "Motion"                                                                                                                                                                             |
| Ease `spring`, duration `reveal` / `leaderboard`                                            | Buzzer `apps/web/tailwind.config.ts` (`out-expo` there is the same curve as `out-quick`)                                                                                                                          |
| Shadows `card` / `lift` / `panel` / `offset` / `header`                                     | Marketing-Site `globals.css` "Shadows" (var references inlined)                                                                                                                                                   |
| Shadow `classroom-card`                                                                     | Buzzer `apps/web/src/index.css` `[data-theme="lifesmart"]`                                                                                                                                                        |
| Classroom colours, night variant                                                            | Buzzer `apps/web/src/index.css` `[data-theme="lifesmart"]` and `[data-theme="lifesmart-night"]` (RGB channels converted to hex)                                                                                   |
| MCQ choice tiles A-D                                                                        | Buzzer `apps/web/src/index.css` `--choice-*`                                                                                                                                                                      |
| Classroom font (Outfit)                                                                     | Buzzer `apps/web/tailwind.config.ts` / `index.css`                                                                                                                                                                |

Deliberately left out: Marketing's one-off `--color-v12-*` / `--color-demo-*` page colours,
Buzzer's alternative non-LifeSmart themes, and Buzzer's 150/250/400ms fast/base/slow
(they differ from Marketing's 180/420/720ms; aligning them is a visual change for later).

Tests also check WCAG contrast for the main text/background pairs and compile `theme.css`
with Tailwind v4 to make sure the utilities exist.

## Vendoring (private package, public repos)

The package is private on GitHub Packages, so public repos such as Marketing-Site cannot install it.
Copy the built files into the app instead (same approach as `packages/analytics`):

```sh
npm run build -w @lifesmart-financial-literacy/tokens
node packages/tokens/scripts/vendor.mjs ../Marketing-Site/src/app --theme          # lifesmart-theme.css
node packages/tokens/scripts/vendor.mjs ../Lifebalance/src --vars                  # lifesmart-tokens.css
node packages/tokens/scripts/vendor.mjs ../lifesmart-calculator/src/lib/lifesmart-tokens --tailwind3
# add --check to any of these to fail when the copy is stale
```

Tailwind v3 apps that vendor the preset should exclude the vendored folder from `content`, otherwise
Tailwind scans words such as `shadow` in the generated files and emits extra utilities.
