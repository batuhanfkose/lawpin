# AI collaboration

## Phase 1 — 2026-12-30

- **Claude Code (Claude Pro):** Received the complete development specification, with a Phase 1-only work order. Implemented the strict TypeScript CLI and comparison pipeline, e-Gov client and schema checks, scanner, deterministic lock, terminal report, and synthetic tests. The wrapper timed out after writing the files; it did not provide a completion verdict. Hermes verified the files and ran the checks independently.
- **GitHub Copilot:** One bounded task on a separate `feat/overtime-example` worktree. Created the fictional overtime source, YAML configuration and example README. No shell, network tools or publishing. Hermes reviewed the staged files, clarified the README build instructions, ran the built CLI on the example and integrated only the three example files. Extra paid usage was disabled before the task.
- **Hermes:** Validated the full document and Phase 0 evidence; wrote and ran a failing subprocess test before implementation; reviewed both agents' changes. Added failing regressions and corrected an ambiguous `UNCHANGED` after a future-source failure, an `UPCOMING` inferred without a current baseline, and malformed article data treated as a change. Ran the local test, typecheck, build, dependency audit and live e-Gov CLI checks. No external publication in this phase.

## Phases 2–4 — 2026-12-30

- **Claude Code (Claude Pro):** Implemented safe initialization, CLI options, structured results and renderer/coverage tests. The wrapper timed out again after writing the changes; Hermes kept the work and validated it, rather than retrying the model call. In a separate completed call, Claude built the shared-core GitHub Action, summary, restricted write mode, pagination and issue deduplication tests.
- **GitHub Copilot:** Wrote seven reporter checks on a separate worktree. Four checks failed because the Markdown renderer linked a URL without independently checking its origin. Hermes restricted links to official e-Gov article URLs and re-ran the unchanged Copilot assertions. Three other tests passed from the outset. Two bounded Copilot tasks in total, including the Phase 1 example.
- **Hermes:** Carried out the data benchmark and upcoming sample capture, authored the demo and GitHub workflows, added recorded-response and issue regressions, integrated both agents' files, and re-ran quality gates. The demo uses system fonts; Japanese font display on devices with matching fonts is an open manual check, not a dependency or release gate.
