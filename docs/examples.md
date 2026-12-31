# LawPin examples

LawPin links source annotations to Japanese law provisions. These examples use
the repository's fictional overtime-payroll example; it demonstrates the
workflow, not a legal rate or a claim of compliance. The commands below are
instructions, not captured terminal output.

## CLI: scan, review, pin, check

From a fresh clone, build the CLI and enter the example project:

```sh
npm ci
npm run build
cd examples/overtime
```

The project has a `lawpin.yaml` mapping `labor-standards` to an e-Gov law ID
and a source annotation such as
`// @law labor-standards#Article_37`. First locate the annotation:

```sh
node ../../dist/cli.cjs scan
```

`scan` works offline and lists matching source locations and references. Before
pinning, a person must review the applicable provision and confirm that the
annotation points to the intended text. Then record the currently enforced
text:

```sh
node ../../dist/cli.cjs pin
```

`pin` accesses e-Gov and writes `lawpin.lock.json`, including the reviewed
revision and canonical text. Review that file and commit it with the source
annotation. `pin` does not replace a human's legal review.

On later runs, compare the lock with current and published upcoming revisions:

```sh
node ../../dist/cli.cjs check
```

`check` reports statuses, source locations and any text diff to review. It does
not change the lock. After reviewing a change, run `pin` again deliberately and
review and commit the updated lock.

## GitHub Actions

Commit a reviewed `lawpin.lock.json` first. The following workflow checks the
example project on pushes and pull requests. Issue creation is not enabled:

```yaml
name: LawPin
on:
  push:
    branches: [main]
  pull_request:
permissions:
  contents: read
jobs:
  check-law:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6
        with:
          persist-credentials: false
      - uses: batuhanfkose/lawpin@v0.1.1
        with:
          path: examples/overtime
```

The Action adds a report to the job summary. `path` must point to a directory
inside the checked-out workspace containing `lawpin.yaml`; use `.` when the
configuration is at the repository root. In a production workflow, pin third
party Actions to a reviewed full commit SHA. `fail-on-upcoming` defaults to
`false`; set it to `'true'` if a verified upcoming text change should also fail
the job.

## Exit codes

| Code | Meaning                                                                                                                                                                                                                                                                             |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | No review is currently required. A verified upcoming change is a warning by default.                                                                                                                                                                                                |
| `1`  | Review is required: for example, changed, unpinned, missing or repealed text; also returned for an upcoming change with `--fail-on-upcoming` / `fail-on-upcoming: 'true'`. `pin` also returns `1` when it cannot pin a missing or repealed provision; it leaves the lock unchanged. |
| `2`  | Usage or project configuration error, such as invalid arguments or a missing/invalid `lawpin.yaml` or lockfile.                                                                                                                                                                     |
| `3`  | Data source error or `UNKNOWN`: LawPin could not verify the text. This is not a clean result.                                                                                                                                                                                       |

`scan` returns `0` when it completes (including when there are no annotations)
and `2` for a usage or configuration error. `pin` and `check` can also return
`3` when e-Gov data cannot be retrieved or verified. In GitHub Actions, a
nonzero exit code fails the step.

## Scope and limits

- `scan` is local and offline; `pin` and `check` need access to the e-Gov API.
- LawPin supports configured source annotations and the e-Gov provisions it
  can retrieve. Coverage is not universal: supplementary provisions, annexes,
  notices, circulars and some regulatory rates are out of scope or may not be
  available.
- `UNKNOWN` means verification failed, not that the text is unchanged. Check
  the report and source before treating a run as resolved.
- A changed text or source location is evidence to review, not an assessment
  of legal meaning or software compliance. LawPin does not provide legal
  advice, interpret statutes or update the lock automatically.
- Issue creation is an optional write operation and is disabled by default.
  Enabling it requires explicit `issues: write` permission, a token input, and
  a supported `push`, `schedule` or `workflow_dispatch` event. Do not grant
  that write permission to untrusted pull request workflows.
