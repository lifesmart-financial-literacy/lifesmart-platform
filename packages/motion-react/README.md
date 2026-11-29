# @lifesmart-financial-literacy/motion-react

Shared React helpers for LifeSmart motion, built on
[Motion](https://motion.dev) and `@lifesmart-financial-literacy/tokens`.

The rules they encode live in
[docs/design](https://github.com/lifesmart-financial-literacy/lifesmart-platform/blob/main/docs/design/README.md):
three durations, transform/opacity only, entrances of 16px or less, and
`prefers-reduced-motion` collapses to an opacity fade or to nothing.

## Install

The package is private on GitHub Packages. In a private app:

```sh
npm install @lifesmart-financial-literacy/motion-react motion react
```

Public repos should vendor the built `dist/` the same way they vendor tokens
and analytics, or copy the helpers into `src/lib/motion.ts` and keep them in
sync with this package.

Peer dependencies: `motion` >= 11, `react` >= 18.

## Use

```tsx
import {
  PageTransition,
  Pressable,
  Reveal,
  Skeleton,
  Stagger,
  transition,
  usePrefersReducedMotion,
} from "@lifesmart-financial-literacy/motion-react";

export function Screen({ children }: { children: React.ReactNode }) {
  return (
    <PageTransition>
      <Stagger>
        <Reveal>
          <h1>Welcome</h1>
        </Reveal>
        <Pressable type="button">Continue</Pressable>
      </Stagger>
    </PageTransition>
  );
}

export function ListLoading() {
  return <Skeleton style={{ height: 16, width: "40%" }} />;
}
```

`transition.base`, `transition.fast`, `transition.slow` and
`transition.spring` match Marketing-Site's `src/lib/motion.ts`. Springs
`snappy`, `soft` and `gentle` come from the tokens package.

When `prefers-reduced-motion: reduce` is on, the helpers fade only (or
skip motion entirely on press/hover and on the skeleton pulse).
