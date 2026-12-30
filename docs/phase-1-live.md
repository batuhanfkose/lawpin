# Phase 1 — live vertical-slice evidence

Run on 2026-12-30 at 19:31 JST with Node.js v26.15.1. Built with `npm run build`. The example configuration and source were copied to a fresh, ignored workspace with no pre-existing lock. The bundled CLI was run there against the real, unauthenticated e-Gov API v2. Both `pin` and `check` used the default live fetch implementation.

```text
$ lawpin scan
src/overtime.ts:8 labor-standards#Article_37
exit=0

$ lawpin pin
pinned labor-standards#Article_37 at 322AC0000000049_20260717_508AC0000000060
exit=0

$ lawpin check
UNCHANGED labor-standards#Article_37
  at src/overtime.ts:8
  same revision, same text
  reviewed: 322AC0000000049_20260717_508AC0000000060 (on 2026-12-30)
  current: 322AC0000000049_20260717_508AC0000000060 (enforcement: 2026-07-17)
  source: https://laws.e-gov.go.jp/api/2/law_data/322AC0000000049_20260717_508AC0000000060?elm=MainProvision-Article_37&response_format=json&json_format=light

LawPin only reports that a text differs. It does not interpret law or give legal advice.
出典：e-Gov法令検索（デジタル庁）; text processed by LawPin.
exit=0
```

A separate live probe fetched Article 37 for the revision in force and the nearest unenforced revision, `322AC0000000049_20270401_508AC0000000060` (2027-04-01). The API returned HTTP 200 for both and their article JSON payloads were structurally identical. This is a sample, not the historical benchmark; it is not evidence that the whole law was unchanged.

## Offline regression checks

`npm test` passed **52 tests**: one subprocess scan test and 51 Vitest tests. Synthetic e-Gov payloads include a real text difference as a test condition, with changes to the old and new lines and `src/overtime.ts:2` in the output (`CHANGED`, exit 1), and different revision IDs with identical article text (`UNCHANGED`, exit 0). Confirmed future differences appear as `UPCOMING`; identical future text does not. HTTP 503 or malformed data produces `UNKNOWN`, exit 3. Missing articles, retries, timeouts and path checks are also covered. These payloads are synthetic and are not claims about Japanese law.

Strict TypeScript and the bundle build passed. Full-coverage gating, wider history benchmark, Action, Pages, and release are outside this phase.

出典：e-Gov法令検索（デジタル庁）, https://laws.e-gov.go.jp/ — processed by LawPin. No legal advice or claim of compliance.
