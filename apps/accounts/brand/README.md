LifeSmart brand assets for the accounts app.

Copied from the official LifeSmart mark in Buzzer (`apps/web/public/brand`):
favicon 16/32 PNG, apple-touch-icon, icon-192/512. There is deliberately no SVG
favicon: the old one was a placeholder, not the LifeSmart mark.

Generated here (same mark, cream background, LifeSmart type):

- icon-64.png (beside the name on every page)
- favicon.ico (16 and 32)
- icon-192-maskable.png and icon-512-maskable.png (safe-zone padded, cream)
- og-image.png (1200×630 Open Graph / Twitter card)

Regenerate with `python apps/accounts/scripts/generate-brand.py` after installing
Pillow, fonttools and brotli, then the official Buzzer source must be available.
