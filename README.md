# Rubik's Cube Solver — 6 December 2026

[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/GGOY123/rubiks-cube-solver-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/GGOY123/rubiks-cube-solver-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

Entry for the make.fun bounty
[rubiks-cube-solver-01-run-20261206](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206):
a program that solves 10 scrambled 3x3x3 cubes as shortly as it can in the
half-turn metric.

## What it does

`main.ts` (Node 22, no dependencies) is a two-phase (Kociemba) solver written
from first principles. It builds its move and pruning tables at run time from
the six basic face turns, secures a first solution at minimal phase-1 depth,
then enumerates phase-1 solutions level by level, finishing every G1 state
with an optimal phase-2 search. The search runs in six directions (the UD,
FB and RL two-phase subgroups, each on the cube and its inverse, via
whole-cube conjugation) under a deterministic node budget, so two runs write
identical bytes.

## Run it

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=<input-dir> MAKEFUN_OUTPUT_DIR=out node main.ts
```

## License

MIT — see `LICENSE`.
