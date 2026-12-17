# Three-house AI follow-up — paused by manager

Paused at 2026-11-16 16:56 UTC, on the manager's room message #18: stop and save a checkpoint. Do not resume until requested. This is a checkpoint, **not an accepted gameplay fix or completed review**.

## Workspace and process state

- Work only in `/home/purelogics-3621/games/dune/.claude/worktrees/ai-closeout`, branch `fix/ai-closeout`.
- Task base: `17fcd9d3b000ea271d55afc9ddb7b839f9f01852` (Claude's accepted four-house V2).
- HEAD: `ae0c86c9c1e717321515fb1a3a3235df475149f5`, the tested passive-player measurement harness commit.
- Uncommitted: `scripts/measure-ai.mjs`, `src/sim/ai.js`, `tests/ai-ffa.test.mjs`, `tests/ai-measure.test.mjs`, and this checkpoint. The AI file contains **experimental Rule 3**, not approved shipping code. Preserve it; do not merge it merely because focused tests pass.
- No main-checkout changes, push, merge, PR, branch switch or other-worktree changes.
- Rule 3 matrix session 11006 was interrupted on request (exit 130). Guard session 22968 had already completed (exit 0). Passive session 5558 completed (exit 0). A process check found no remaining `node` measurement/test processes. No server was started.

## Task and acceptance gates

Add a reproducible passive-player suite; remove three-house opening pile-ons without losing V2 pacing. Nine three-house matrix games must have no shared opening target. All 48 passive cases (3/4 houses, normal/hard, seeds 1–12, size 64) must have complete rival openings and at most one opening on the player. Four-house results must retain 0/21 pile-ons and at least 9/12 default seeds surviving 12 minutes. The same frozen matrix must retain at least 24/40 completed games in 20–40 minutes. Two-house/campaign/allied hashes, soak tests and full tests must hold. No wave sizes/timers/costs/health tuning. Rough task budget: 90 minutes; about 21 minutes elapsed before this pause.

## Completed evidence

Harness commit `ae0c86c` adds `--suite=passive`, 48 fixed cases, player-without-brain setup, first wave per computer, completeness and player-pressure telemetry. It was RED before implementation, then 5 focused tests passed; full tests were 1687 pass, 1 skip. An uncommitted refinement extracts `openingSummary()` to test repeated-wave dedup directly, rather than assuming a particular simulated game survives long enough for second waves. Its output was compared against 96 saved passive records without a difference.

Current focused tests: **18/18 pass**, in `3house-rule3-focused.log`. The new reinforcement-response test failed before Rule 3 (`3house-response-red.log`) and passed afterward. Full tests on Rule 2: **1691 pass, 1 skip**, including both soak files (`3house-rule2-full.log`). Rule 3 has **not** had a full-suite or independent final review.

### Measured rules and pacing

| Rule | Complete matrix games | Three-house opening pile-ons | <20m | 20–40m | Completed >40m | Censored at 60m |
|---|---:|---:|---:|---:|---:|---:|
| Base V2 | 40 | 8/9 | 2 | 24 | 5 | 9 |
| Rule 1: uncontested incoming attacker, then free front, then incoming/all; all waves in 3/4 houses | 40 | 1/9 | 2 | 21 | 7 | 10 |
| Rule 2: three-house opening prefers free non-attacker, then free; later three-house choices stay original; four-house V2 unchanged | 40 | 0/9 | 3 | 19 | 7 | 11 |
| Rule 3: Rule 2 opening; later three-house waves use V2 retaliation/free-front priorities | **36/40, interrupted** | **0/8 observed** | 2 | 19 | 8 | 7 |

None is accepted. Rule 1 also retains a reciprocal-pair opening collision. Rule 2 fails pacing. Rule 3 cannot reach the 24/40 pacing gate even if all four remaining games finish inside the window (maximum 23/40); do not label its partial matrix a full run.

- Passive suite: baseline has player pile-ons in 7/12 three-house normal and 7/12 three-house hard seeds, zero in either four-house group. Rules 1, 2 and 3 each have **0/48 player pile-ons**, all openings complete, no player brain. This is targeting evidence, not human-player survival evidence.
- Rule 2 preserves all 21 four-house and all 10 two-house matrix state hashes and minute checkpoints. Four-house defaults remain 9/12 surviving 12 minutes.
- Rule 3's completed rows preserve all 18 observed four-house and all 10 two-house state hashes/checkpoints; all 12 defaults completed, retaining 9/12 survival. Its remaining four-house cases are not yet measured.
- Rule 2 and Rule 3 each preserve all **7 guard fixtures / 135 minute checkpoints**, final hashes, settings, ends, winners and elimination maps: two-house seeds 1/7/13, Atreides 3, Harkonnen 6, Ordos 9, allied game.
- No invariant failures were recorded in completed matrices. This does not prove every unit is stall-free; no browser or human-play testing occurred.

## Receipts and identity

Raw evidence root: `/tmp/dune-closeout/reports/` (temporary, keep until final portable receipts are written):

- Baselines: `variant2-matrix.jsonl`, `baseline-guards.jsonl`, `3house-before-passive.jsonl`.
- Candidates: `3house-rule{1,2,3}-matrix.jsonl`, `3house-rule{1,2,3}-passive.jsonl`, matching `.log` files; Rule 2/3 `-guards.jsonl` and logs.
- Exact source alternatives: `3house-rule1.patch`, `3house-rule2.patch`, `3house-rule3.patch`, against `17fcd9d` (AI only).
- Comparison script: `3house-check.mjs`; paused readback: `3house-comparison-at-pause.log`.
- Work ledger: `ai-3house-progress.md`; paused handoff: `ai-3house.md`.

Current uncommitted SHA-256 identities:

```text
97fee67c5a5a195a71e45b7de16a0d07cd6e3795f8aac9a6a6bb4003d475281d  src/sim/ai.js
c8b4359a75da0a8a47f071c49cfb858d2068a554b10a9d101531b4ba71d0cf63  scripts/measure-ai.mjs
d7e2992079d5712db45cbaacde3db4bc3fcd16d2dfac8ca8134fe46825f6c9dc  tests/ai-ffa.test.mjs
581aba9a0e3fcbf909baaa6617235ff67d89d9ab428b5cca85163efa477599f6  tests/ai-measure.test.mjs
```

## Next steps only after resume

1. Read this checkpoint and verify worktree/HEAD/source identities. No completed run needs repeating merely to recover context.
2. Either finish documenting Rule 3's rejected trade-off or measure another justified targeting-only candidate within the remaining budget. Do not silently lower gates. The paused matrix lacks `matrix-128-3-hard`, `matrix-128-4-easy`, `matrix-128-4-normal`, `matrix-128-4-hard`; a supplementary `--only=` run should use a NEW receipt file, not overwrite the 36 results.
3. If no candidate meets all gates, restore the active gameplay source to **17fcd9d V2**, not pre-V2 master, and archive failed regression variants/patches. Retain the useful passive harness. Do not restore during the pause.
4. Update the existing research document's Decision section accurately, add portable receipts, run appropriate final/full/soak verification, obtain independent final review, then commit tested steps. No push or merge. Report back to Claude with `/tmp/dune-closeout/reports/ai-3house.md`.

Execution constraints: `/usr/bin/git -C <worktree>` and one git command per call; no fetch/pull/switch. At most eight nice-10 simulation processes; do not edit simulation code while measurement children are alive. A volume agent's last answer accidentally read old `variant1/2/3-matrix` files instead of `3house-rule1/2` files: ignore that answer for this follow-up; the local comparison script uses the correct receipts.
