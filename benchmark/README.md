# Revision benchmark (2026-12-30)

**21 pairs, 3 laws, 21 correct, 0 incorrect, 0 uncertain.** The XML path found one changed article (Act on the Protection of Personal Information, Article 2), and LawPin found the same one. **20/21 (95.2%)** of the decided pairs had a different law revision ID but unchanged article text. **0 false negatives** in this sample. The sample is not a claim about all laws or about legal compliance.

The [fixed selection protocol](PROTOCOL.md) was written before collection. `recorded.json` identifies the exact revisions, gives recorded per-provision JSON, and includes the article XML extracted from each recorded full revision. `results.json` contains the exact comparison output. On Node.js LTS and Python 3, from the repository root:

```sh
python3 benchmark/compare.py benchmark/recorded.json .probe/benchmark-replay.json
```

Create `.probe/` first if it does not exist (`mkdir -p .probe`). The comparator is offline and returns nonzero on any disagreement or uncertainty. To fetch the same immutable revision IDs again, use the paced collector first (network and optional local cache):

```sh
python3 benchmark/collect.py --revisions benchmark/recorded.json --output .probe/benchmark-fresh.json
python3 benchmark/compare.py .probe/benchmark-fresh.json .probe/benchmark-fresh-result.json
```

Sources: `https://laws.e-gov.go.jp/api/2`, recorded 2026-12-30 at 10:42 UTC. 出典：e-Gov法令検索（デジタル庁）; XML article selections and results processed by LawPin. No legal advice or claim of compliance.
