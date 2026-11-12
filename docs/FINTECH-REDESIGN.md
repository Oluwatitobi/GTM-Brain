# GTM Brain presentation redesign, 2026-11-12

## Direction

Hallmark app-screen redesign informed by the product clarity and financial-service presentation of https://stripe.com/, https://flutterwave.com/ng and https://www.getcleva.com/. These are qualitative references, not claims of matching their proprietary brand colours or fonts. GTM Brain retains its existing logo, blue action colour and DM Sans. Navy navigation, warm neutral supporting surfaces and a more deliberate type hierarchy establish its own system. No third-party logos, testimonials or financial claims were copied.

The overview places editable company knowledge in the main working column, with activity and the existing outreach next step in a supporting rail. The company summary and connected-context diagram share a single summary surface. Counts remain derived from real workspace data. Category rows remain the same edit controls. Mobile collapses the overview to one column and retains account, Connections, company, navigation and backup controls.

Sign-in gains a non-interactive, aria-hidden brand panel using the existing logo and product copy. The original account gate, forms, errors and controls remain. The extra panel is omitted on narrow screens, where the original sign-in content stays visible. The static Workspace label uses sentence case, and redundant visual page labels are suppressed. No route, form or interactive control was deleted.

## Preservation

Source: GitHub main f730da35dce676fbf3b7adad7e4d4db1986ce7c2. All 59 source files were verified by Git blob hash before editing in an isolated directory. Changed files are dist/tokens.css, dist/hallmark.css, dist/ledger.css, dist/auth.css, dist/index.html and the two existing CSS import entry points. The HTML differs only by the decorative sign-in panel, Workspace label casing and versioned stylesheet references. Exact comparison after removing these presentation-only differences passed.

Every JavaScript, backend, migration, Supabase configuration, package and Vercel configuration file remains byte-for-byte unchanged. Existing selector IDs, form attributes, navigation destinations, script order and handlers are preserved. No account data or database setting was touched.

## Validation

- Existing regression suite: 121 passed, zero failed or skipped.
- node verify.cjs: passed company isolation, persistence, backup validation, contextual drafts and HTML escaping.
- git diff --check: passed.
- Hallmark static and kept scans: 0 FAIL, 0 REFLEX, 0 WARN; all 8 script hooks retained. Finish warnings about consistent container recipes and selected navigation surfaces were assessed and recorded in CSS.
- Exact markup comparison and original-file hashes confirm preservation of the application's code and wiring.

Visual verification remains incomplete. Hallmark's rendering dependency puppeteer-core is unavailable. Native computer use could not connect; installed Chrome's headless process failed with Windows encryption/GPU process errors. The in-thread finish review therefore requests desktop and mobile recaptures rather than claiming visual sign-off. A Vercel preview is intended for review before merging this change into main.
