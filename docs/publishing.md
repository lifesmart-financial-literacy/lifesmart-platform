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

## Releasing

`.github/workflows/release.yml` publishes automatically: on every push to `main` that
touches `packages/`, it runs `npm run check` and then publishes each package whose
`package.json` version is not on GitHub Packages yet, using the workflow's `GITHUB_TOKEN`
(`packages: write`). It can also be run by hand from the Actions tab.

1. Merge PRs with changesets.
2. `npm run version-packages` on a branch, open a PR, merge it. The release workflow then
   publishes the bumped packages.

Packages published this way are linked to this repo. To let another repo's Actions install
them, open each package on GitHub -> Package settings -> Manage Actions access -> Add
repository (read).
