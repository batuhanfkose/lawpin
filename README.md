# LawPin

Pin a Japanese statute article to source code. When the article text changes, LawPin shows the diff and the exact code lines a human should review. A new law revision alone is not an alert.

[日本語](README.ja.md) · [Interactive demo](https://batuhanfkose.github.io/lawpin/) · [Benchmark](benchmark/README.md) · [Architecture](docs/architecture.md) · [Usage examples](docs/examples.md)

**Not legal advice.** LawPin does not interpret statutes or decide whether software complies with the law.

## Try it

Requires Git, npm and Node.js 24 or 26 LTS. No npm publication, API key or account is required to use the CLI.

```sh
git clone https://github.com/batuhanfkose/lawpin.git
cd lawpin
npm ci
npm run build
cd examples/overtime
node ../../dist/cli.cjs scan
node ../../dist/cli.cjs pin
node ../../dist/cli.cjs check
```

The example contains `// @law labor-standards#Article_37`. `scan` works offline and prints `src/overtime.ts:8`. `pin` records the reviewed revision, canonical text and SHA-256 summary in `lawpin.lock.json`. Commit the lock only after human review. After a later change, `check` describes what to review. It does not update the lock automatically.

| Command     | Behavior                                                                                    |
| ----------- | ------------------------------------------------------------------------------------------- |
| `init`      | Creates `lawpin.yaml` without overwriting an existing file.                                 |
| `scan`      | Finds source annotations without using the network.                                         |
| `pin [ref]` | Records the currently enforced text of all or one annotated provision.                      |
| `check`     | Reports current and upcoming changes; `--format json` or `--format markdown` are available. |

`0` means clean (upcoming changes warn by default), `1` means review needed, `2` means usage/configuration error, and `3` means an API problem. Add `--fail-on-upcoming` to fail on a verified upcoming change. `UNKNOWN` never means unchanged.

## GitHub Action

```yaml
permissions:
  contents: read
jobs:
  lawpin:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6
        with:
          persist-credentials: false
      - uses: batuhanfkose/lawpin@v0.1.1
        with:
          path: .
```

The step writes a GitHub job summary. `create-issue` defaults to `false`. To opt in on `push`, `schedule`, or `workflow_dispatch`, set `permissions.issues: write`, pass `github-token: ${{ github.token }}`, and set `create-issue: 'true'`. Serialize issue-writing jobs with a shared concurrency group; GitHub does not provide an atomic list-and-create operation. The Action searches open and closed issues for a content-based change marker, independent of the revision ID; legacy issues are matched when their evidence identifies the same change. Only confirmed article/law changes create issues; setup and API failures remain in the job report. Do not grant the write token to untrusted PRs.

The hosted smoke tests invoked the Action from a checkout (`uses: ./`). We verified that the `v0.1.1` tag contains the same Action bundle, but did not run the tagged `uses: batuhanfkose/lawpin@v0.1.1` example directly in a workflow.

## Known Limitations

- **Deduplication tracks transitions, not occurrences.** `A → B` and `C → B` are different. If the exact same `A → B` transition happens again later, an existing open or closed issue can suppress it. Older issues without enough evidence to identify both sides may instead produce one extra notification when upgrading.
- **Issue creation is not atomic.** Two runs can both see no matching issue and both create one, particularly before the first issue is visible in the list. Use the same concurrency group for all issue-writing workflows in the repository. This reduces overlap but does not make GitHub's list and create calls atomic.

## Evidence and limits

On 2026-12-30, the [v2 benchmark](benchmark/README.md) matched independent XML comparisons for all 50 recorded pairs across five laws: 16/16 changed and 34/34 unchanged, with zero disagreements or uncertain results in this sample. The preregistered 60-pair / 20-changed target was not met: three Income Tax Act XML requests exceeded the size cap. These stratified results are not a population accuracy estimate. The demo replays captured responses, not live API data.

- Main provisions only: `Article_32_2` and `Article_37-Paragraph_1` are supported; supplementary provisions, annexes, notices, circulars and some regulatory rates are out of scope or may not be present in the API.
- Coverage and past versions depend on e-Gov. Unexpected or inaccessible data is reported as `UNKNOWN`. XML and JSON checks use the same provider; the benchmark does not establish legal correctness.
- [laws-jp](https://github.com/naotantan/laws-jp) can look up individual articles and detect law-revision changes; [egov-law-sync](https://github.com/okamyuji/egov-law-sync) synchronizes full revisions. LawPin focuses on per-article locking from annotations and affected code locations.
- Beyond v0.1: more provision types, other jurisdictions, an editor extension or an npm package may be considered. AI summaries, legal interpretation, auto-editing, accounts, databases, hosted servers and payments are not included.

See the [AI collaboration log](docs/ai-collaboration.md), [contribution guide](CONTRIBUTING.md) and [security policy](SECURITY.md). Code: MIT. **出典：e-Gov法令検索（デジタル庁）**, [e-Gov](https://laws.e-gov.go.jp/) ([terms](https://laws.e-gov.go.jp/terms/)). Records and display text are processed by LawPin; they are not a government publication.
