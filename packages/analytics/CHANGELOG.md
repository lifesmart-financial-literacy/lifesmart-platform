# @lifesmart-financial-literacy/analytics

## 0.1.2

### Patch Changes

- Grant analytics storage before the tag configures for an opted-in visitor. Without it the tag's automatic page_view went out as a consent-denied, cookieless ping (`gcs=G100`), so the entry page of each visit was not attributed. Found in staging smoke tests. Apps should re-vendor.

## 0.1.1

### Patch Changes

- Fix a privacy leak found in staging smoke tests: the Google tag sends its own automatic `page_view` on load with the real URL (`send_page_view: false` does not stop it), so a query string such as `?token=...` could reach Google. The redacted location and the standing `app` / `audience` params are now `set` before the tag loads, and our own initial `page_view` is no longer sent on top of the automatic one (it double counted). Apps that vendored 0.1.0 should re-vendor.

## 0.1.0

### Minor Changes

- Initial release: typed event catalogue, consent gate and banner, GA4 Consent Mode v2 (basic), Cloudflare Web Analytics beacon, URL redaction, and a vendoring script. No-op when no ID is set.
