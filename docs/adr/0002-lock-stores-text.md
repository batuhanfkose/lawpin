# ADR 0002 — Store the reviewed text in the lockfile

Status: Accepted for the vertical slice, 2026-12-30.

## Decision

`lawpin.lock.json` stores the canonical text of each pinned provision next to its SHA-256 hash. `check` builds the old side of a diff from that text.

The alternative was to store only the hash and fetch the old revision again when a diff is needed. That costs an extra request, depends on e-Gov keeping the old revision, and could show text that differs from what was reviewed if e-Gov corrects a revision in place. The cost of storing text is a larger lockfile.

## Details

- Canonical text is one line per text value: `<structural path>: <text>`. Only ASCII whitespace is normalized. Digits, punctuation, full-width characters and ideographic spaces are kept.
- `check` always fetches the text in force, even when the revision ID is unchanged, so in-place corrections are found.
- When reading the lockfile, the hash is recomputed. A mismatch is a configuration error (exit 2), never a new baseline.
- Upcoming text is compared with the text in force. If no text is in force, it is compared with the reviewed text.
- `reviewed_at` is the date in Japan on which that revision was approved. Pinning again without a change leaves the entry as it is.
- The lockfile contains processed e-Gov data, so it carries a source note.
