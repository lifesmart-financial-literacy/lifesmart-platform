# Publishing packages

Packages publish to **GitHub Packages** (npm registry `https://npm.pkg.github.com`).

GitHub Packages requires the npm scope to equal the owning org, so packages are named
`@lifesmart-financial-literacy/<name>`. Apps that prefer the short `@lifesmart/<name>`
import path can alias it:

```jsonc
// package.json
"dependencies": {
  "@lifesmart/money-core": "npm:@lifesmart-financial-literacy/money-core@^0.1.0"
}
```

```ini
# .npmrc in the consuming repo
@lifesmart-financial-literacy:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
```

In GitHub Actions, `ci-node.yml` with `github-packages: true` sets that up using the job's
`GITHUB_TOKEN`; each package's settings must grant the consuming repo read access
(Package settings -> Manage Actions access).

## Releasing (manual for now)

1. Merge PRs with changesets.
2. `npm run version-packages` on a branch, open a PR, merge it.
3. From an up-to-date `main`: `npm run build` then
   `npm publish --workspace packages/<name>` with a token that has `write:packages`.

Automating step 2-3 with `changesets/action` is a follow-up once the first consumer exists.
