# ADR 0001 — Pin article text, not law revisions

Status: Accepted for the vertical slice. Evidence collected on 2026-12-30 (JST).

## Decision

Keep **LawPin** as the name. The target GitHub repository and the npm registry entry returned HTTP 404. Similar GitHub names exist; this is an operational name check, not a trademark clearance. No repository or npm package was created.

Use a TypeScript CLI and a reviewable lockfile to bind a source annotation to a specific main-provision article (or paragraph). Compare article text across revisions, not revision IDs alone. Treat failures as unknown. Report a future revision as affecting the pinned article only if its text was fetched and differs. Use recorded e-Gov data for the Pages demo even when live CORS is available. Link to the exact source and label processed data; don't imply government endorsement or provide legal advice.

## Evidence

- Git 2.43.0, Node.js 26.15.1 LTS, npm 12.2.2, and GitHub CLI authentication were checked. Auth status does not establish permission to create a repository or configure its settings. The existing managed Copilot CLI reports 1.0.129. Its account quota query returned a 99.6% chat allowance remaining with overage disabled and zero overage used. No model or paid service was called.
- `node .probe/egov.mjs` lists revisions and fetches `MainProvision-Article_37` for the currently enforced `322AC0000000049_20260717_508AC0000000060` and the unenforced `322AC0000000049_20270401_508AC0000000060` (2027-04-01). All three requests passed the status and CORS assertions; returned article payloads were structurally identical. This is one sample, not the benchmark or a guarantee about all future revisions.
- Chromium successfully fetched that future article cross-origin from a loopback test page: HTTP 200, Fetch response type `cors`. No live demo was published.
- `laws-jp` is the closest reusable CLI: it can fetch individual articles, and its amendment watchlist compares law-level revision IDs. PR #168 is closer to LawPin's article granularity but is wired to one application's data and CI. Keep the scope narrow: no generic statute search, history mirror or AI analysis; focus on the source annotation, per-article lock and file:line review output. The search was not exhaustive.

## Sources

- [Official e-Gov API v2 specification](https://laws.e-gov.go.jp/api/2/swagger-ui/lawapi-v2.yaml)
- [Official e-Gov terms: PDL 1.0, attribution and labeling of processed content](https://laws.e-gov.go.jp/terms/)
- [laws-jp](https://github.com/naotantan/laws-jp)
- [egov-law-sync](https://github.com/okamyuji/egov-law-sync)
- [law-amendment-tracker](https://github.com/takker-hero-se/law-amendment-tracker)
- [houritsu](https://github.com/Kohei-Wada/houritsu)
- [japan-law-ide](https://github.com/nktkt/japan-law-ide)
- [Project-specific e-Gov monitoring, PR #168](https://github.com/pirosiki4dev/japan-tax-and-public-burden/pull/168)
