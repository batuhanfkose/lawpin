# Demo and Action QA

## Browser QA — 2026-12-30

- Chromium, 1280 × 900: the `UNCHANGED` case loaded; switching to the recorded historical change produced `CHANGED` with 16 changed lines. Keyboard Tab reached a visible focus target, and selecting the reviewed point returned to `UNCHANGED`.
- Chromium, 360 × 920: switching to the recorded future case produced `UPCOMING` with 7 changed lines. Japanese language and dark theme switched correctly, zero horizontal overflow (360 px viewport and document widths), no uncaught application errors, and no external network requests. Desktop and mobile screenshots were captured locally.
- **Pending:** visually check Japanese glyphs on a device with a Japanese system font installed. The Linux browser used here renders missing-glyph boxes in Japanese. The site uses system fonts only; no font download or FontTools dependency is shipped. DOM localization, controls and responsive layout passed separately. This pending visual check is not a release blocker.

## Action QA

The offline regression suite covers two issue-writing runs with the same finding, GitHub pagination and a closed copy. It requires the first call to create once and the second to make no POST request. It also checks summary content, unsafe-event and outside-workspace refusal, and fail-closed behavior on API failures. On December 30, the bundled Action also ran locally against real e-Gov data with a freshly pinned lock: exit `0`, `issues-created=0` (read-only by default), and an `UNCHANGED` step summary. `actionlint` 1.7.12 passed. The separately triggered GitHub workflows `Live e-Gov smoke` and `Issue dedup smoke` are the hosted verification; the local results do not substitute for either. Tested palette pairs reached a minimum contrast ratio of 6.06:1; this is not a full accessibility audit.

## v0.1.1 verification

Five regression tests failed on v0.1.0 and pass with the corrections. The combined Vitest and coverage update was tested together. Dependabot PRs #4 and #5 failed individually; PRs #1–#3 passed their own CI and CodeQL but remain separate from this behavioral patch.

Hosted verification on commit `b7ae93a`:

- [Live e-Gov smoke](https://github.com/batuhanfkose/lawpin/actions/runs/52838981739) passed against real e-Gov Article 37.
- [Issue dedup smoke](https://github.com/batuhanfkose/lawpin/actions/runs/52838987354) passed: the first invocation created one issue, the second created zero, and [the synthetic issue #11](https://github.com/batuhanfkose/lawpin/issues/11) was labeled `test` and closed.
- The [initial issue smoke](https://github.com/batuhanfkose/lawpin/actions/runs/52838305433) created two issues with identical markers. Both synthetic issues were labeled and closed. [PR #10](https://github.com/batuhanfkose/lawpin/pull/10) revalidated issue reads and made the smoke check wait until the first issue was visible before retrying. The passing run above used that fix.
- The [ordered-transition correction](https://github.com/batuhanfkose/lawpin/pull/7) passed CI on Node 24 and 26 and CodeQL. The final local suite passed 155 tests (154 Vitest tests and one CLI scan test), and Chromium showed the moved text once in each of the three recorded rows.

Local v0.1.1: scan → pin → check against real e-Gov Article 37 returned exit 0 on all three commands; source mapping was src/overtime.ts:8. 151 Vitest tests and the scan test passed, with 95.91% line coverage; lint, type checking, CLI and site builds passed. The v2 benchmark replay matched 50/50 XML comparisons; see the benchmark report for the unmet sample-size targets.
