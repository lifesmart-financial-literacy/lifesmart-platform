# Changesets

Every PR that changes a published package adds a changeset:

```sh
npm run changeset
```

Pick the package(s), the bump (patch / minor / major) and write one line a consumer would
care about. `npm run version-packages` turns pending changesets into version bumps and
CHANGELOG entries. Publishing to GitHub Packages is a separate, manual step for now (see
`docs/publishing.md`).
