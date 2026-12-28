# November closeout reconciled with dev

The original checkpoint is in `0a8efba` on PR #27. Its base was `141d9c5`. The table records how each change fits the newer game.

| Source commit | Disposition |
| --- | --- |
| `7100088` | PR #31 included the Mission 3 economy regression for all three houses. |
| `75d3f09` | PR #31 included the campaign picture worker, fallback, cancellation and tests. The profiler also closes its browser on a connection error. |
| `1c4055d` | The north-west light already came from `ab63320`. Both original shadow checks pass with that setting. PR #31 kept the newer lighting and resolution adjustments. |
| `9173aba` | PR #31 releases temporary environment geometry and material on success and failure. |
| `5d0a3e8` | The measurement harness and tests return here. It defaults to one job and reports no elimination when the time limit expires before one occurs. |
| `64b93fa` | The [historical comparison](../../research/ai-closeout-2026-11-16.md) retains the measurements and all sixteen data and patch files. |
| `44a4113` | Variant 2 applies only to independent four-house skirmishes. The silo calculation still uses `storageCapacity` from `ab63320`. |
| `0a8efba` | This note replaces the old workstation instructions and records the integration decisions. |

## Integration checks

PR #31 merged as `4249ac8` on top of `b8bd3b4`. Its tested tree was identical to `c2df4b1`. The two new four-house assertions failed on `4249ac8` and passed with Variant 2.

In the 21 four-house cases from the fixed matrix, all four computers chose distinct opponents for their opening. Ten of the twelve default games still had all four houses in play after twelve minutes. The other nine four-house cases ran for nine minutes each. These checks measure openings and early eliminations. The 40-game pacing table remains the November experiment.

The seven guard cases and `matrix-64-3-normal` matched `4249ac8` at all 48 one-minute checkpoints over six game minutes each. They cover two-house games, a three-house game, allied computers and three campaign missions.

## Scope

The graphics preset stays at Medium. This integration leaves pacing settings, audio and the existing campaign rules alone. The three-house experiment was outside PR #27 and did not meet its recorded pacing requirement. The game retains its prior three-house behavior. The separate menu memory and worst-tick observations from November were outside that PR too. The original checkpoint retains the historical details.
