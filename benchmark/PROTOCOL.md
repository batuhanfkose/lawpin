# Benchmark selection protocol

Defined before collecting or comparing text. This is a fixed convenience sample, not a population estimate.

- Laws: Labor Standards Act (`322AC0000000049`), Civil Code (`129AC0000000089`), and Act on the Protection of Personal Information (`415AC0000000057`). They cover different domains, and their e-Gov revision lists were reachable in Phase 0.
- Select Article 1 through Article 7 in each `MainProvision`. Do not replace missing or ambiguous observations. This fixes 21 pairs across three laws.
- Per law compare the current enforced revision with the most recent prior enforced revision from the e-Gov revision list. Record both immutable revision IDs and the collection timestamp so a subsequent reproduction uses the same revisions.
- Product path: fetch the same per-provision light JSON used by LawPin, then run `parseArticle`, `canonicalLines` and `evaluate` from the implementation. Reference path: independently obtain each full XML revision and use Python's XML parser to locate the numbered article in `MainProvision` and compare its visible text leaves with only ASCII formatting whitespace normalized. There is no shared JSON presentation logic in the reference path. Both paths use e-Gov, so this checks serialization/implementation consistency, not legal correctness or source independence.
- Record each pair as correct (both agree on change/no change), incorrect (disagree), or uncertain (either path lacks a usable observation). Inspect each disagreement. False negatives are `XML changed / product unchanged`. No-change rate denominator is decided pairs only; report numerator and denominator. For the demo, use stored responses, never synthetic changes; future evidence is collected separately.

Source: e-Gov Law Search, Digital Agency (`https://laws.e-gov.go.jp/`), processed by LawPin.
