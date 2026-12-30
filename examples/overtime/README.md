# Overtime Payroll Example

This example is a small, fictional payroll calculation. It demonstrates a
source annotation, not a statement of legal compliance or a legal rate.

Build from the repository root, then switch to the example:

```sh
npm ci
npm run build
cd examples/overtime
node ../../dist/cli.cjs scan
node ../../dist/cli.cjs pin
node ../../dist/cli.cjs check
```

- `scan` finds source annotations under `src/**/*.ts` and reports the configured
  law and article reference.
- `pin` resolves the reference and writes `lawpin.lock.json`. The lock records
  the source, law and article identity used for the annotation.
- `check` compares the current source text with the recorded lock and reports
  whether the pin is unchanged or needs review.

The example annotation is:

```text
// @law labor-standards#Article_37
```

The `labor-standards` source maps to e-Gov law ID `322AC0000000049`. The lock
is a review artifact for source tracking; it is not legal advice or a legal
compliance result.
