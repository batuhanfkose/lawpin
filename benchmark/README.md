# Revision benchmark v2 (2026-12-30)

The [preregistered protocol](PROTOCOL-v2.md) was committed before collection. Five laws produced 50 real article/revision pairs. The independent XML comparison agreed with LawPin on all 50.

| XML stratum | Pairs | Correct | Incorrect | Uncertain |
| ----------- | ----: | ------: | --------: | --------: |
| Changed     |    16 |      16 |         0 |         0 |
| Unchanged   |    34 |      34 |         0 |         0 |
| Total       |    50 |      50 |         0 |         0 |

False negatives: 0; false positives: 0 **in this sample**. Coverage target: five laws met, 60 pairs and 20 changed pairs not met. Three full Income Tax Act revision XML requests exceeded the existing response-size cap; that law yielded no pairs. No other law was substituted and no synthetic data filled the gap. See the recorded collection errors and exact revisions in [recorded-v2.json](recorded-v2.json) and [results-v2.json](results-v2.json).

This deliberately stratified sample is not an estimate of population accuracy or a legal compliance guarantee. Both comparison paths use the same official provider.

## Offline replay

On Node.js and Python 3, after `npm ci`:

```sh
mkdir -p .probe
python3 benchmark/compare_v2.py benchmark/recorded-v2.json .probe/replay-v2.json
cmp benchmark/results-v2.json .probe/replay-v2.json
```

To collect a fresh sample under the fixed v2 protocol (network and cache):

```sh
python3 benchmark/collect_v2.py --output .probe/fresh-v2.json
python3 benchmark/compare_v2.py .probe/fresh-v2.json .probe/fresh-result-v2.json
```

The original v1 [protocol](PROTOCOL.md), [recording](recorded.json), and [results](results.json) remain available: 21 pairs across three laws (1 changed, 20 unchanged), all matching. Replay with `python3 benchmark/compare.py benchmark/recorded.json .probe/replay-v1.json`.

Sources: https://laws.e-gov.go.jp/api/2, recorded 2026-12-30. 出典：e-Gov法令検索（デジタル庁）; XML article selections and results processed by LawPin.
