# Hallmark redesign, 2026-11-12

The existing violet brand, logo, Inter typeface and every word of app copy remain. The overview now presents company knowledge as editable rows rather than six tall pastel tiles. Shared tokens provide readable type, stronger secondary-text and focus colours, restrained surfaces, consistent spacing and controls. Narrow screens stack the knowledge rows and show navigation, account, Connections and backup actions without hiding them.

Prepared from GitHub main f666f09aa15a4067cac09eb1984a8c890f7e2e3a in an isolated source directory. All 53 original files were verified against GitHub blob hashes before changes. The index markup is identical except for its three stylesheet cache tags. All JavaScript, database files, forms, handlers, navigation destinations and brand SVG are unchanged.

Presentation files changed: dist/style.css, dist/auth.css, dist/library.css and dist/index.html. Added dist/tokens.css, dist/base.css, dist/hallmark.css and dist/ledger.css. The two original CSS entry points import the new presentation sheets; all nested imports have versioned cache tags. No route, component or application file was deleted.

Validation:

- npm.cmd test: 121 passed, zero failed or skipped.
- node verify.cjs: passed company isolation, persistence, draft context, backup validation and escaping.
- git diff --check: passed.
- Exact index comparison after normalizing only stylesheet versions: passed.
- All original JavaScript hashes: unchanged.
- Hallmark static scan across all eight HTML/CSS files: 1 FAIL, 0 REFLEX, 0 WARN. The remaining gate 67 finding is the original WORKSPACE label, retained verbatim at the user's request. This is an explicit user-copy constraint, not a claimed Hallmark pass. The F4 warning was reviewed and dismissed: neutral buttons and selected navigation/tab states are not additional primary actions.
- Hallmark kept check retained 8/8 script hooks. Its static record does not inspect runtime-generated forms; the exact markup and JavaScript comparison plus the regression suite provide the preservation checks.

Verification limits: Hallmark rendering did not run because puppeteer-core is unavailable. The existing installed-Chrome screenshot check did not complete and was stopped. No desktop/mobile screenshot, overflow, real-browser keyboard, or authenticated cloud flow is claimed verified. In-thread finish review outcome: recapture; desktop and mobile screenshots are still required before final visual sign-off.

Publication was attempted through the Sites source helper, but its Git remote could not connect from this environment. This change is prepared as a draft GitHub pull request; it has not replaced live Site version 17. No backend function, database migration, account data or sharing setting was changed.
