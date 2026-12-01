[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/jas1229/musegame-btc-24h/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/jas1229/musegame-btc-24h/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

# BTC scalp race — momentum-tilted exposure ladder (24h, main.ts)

Long-only cbBTC/USDC bot for the make.fun bounty
`btc-race-24h-20261201-1800` (1-minute bars, 1-bar fill latency, $1,000 paper
start, 4 bps fee + 2 bps slippage + pool price impact). Same bot as the
`btc-race-4h-20261201-1000` entry (repo `musegame-btc`); the strategy and
parameters are unchanged, and it was re-graded on this race's own 24-hour
dev window before submitting.

## Strategy

1-minute BTC returns are ~unpredictable: on the 1,440-bar dev window the
non-overlapping 5/15/30/60-minute block returns have lag-1 autocorrelation
≈ 0.05–0.11 and next-block means ≈ unconditional means. Short-horizon timing
therefore has no edge, and the only durable edge is the drift from being
long (this dev window: +2.87% first close to last close). Frequent full-size
round trips lose ~20 bps each to fees/slippage/impact, so this bot does the
opposite of churning at full size:

- **Invests the full $1,000 on the first tradeable bar** and stays mostly long.
- **Tilts exposure with short-term momentum**: 100% of equity when EMA(5) is
  above EMA(15), 72% when below.
- **Moves in $100 steps** (the minimum notional), at most one order per bar:
  buys spend exactly $100; sells are sized to $105 at the latest close (a
  buffer so the fill stays above the $100 minimum). A step costs ~7 bps of
  $100 (~$0.07) instead of ~20 bps of a full-size round trip.
- A momentum flip therefore trims ~3 × $105 over 3 bars and re-adds $100 at
  a time when momentum turns back up. Exposure never exceeds 100%, never
  short, never leveraged — max drawdown on this dev window was 1.96%
  (limit 25%).

Deterministic: float64 EMAs on closes only. No clock, no randomness, no
network, no files, no environment reads. Two runs on the same data give the
same orders (kit grader confirms `reproduced: true`).

## Files

- `main.ts` — the bot (Node 22, erasable TypeScript, standard library only).
- `vendor/makefun-bars.ts` — byte-identical copy of the kit's
  `sdk/makefun-bars.ts` protocol shim.
- `LICENSE` — MIT.

## Local dev-grade results (kit grader, exact)

Command: `node cli/makefun.mjs grade-local --kit <kit> --bot <this dir>
--driver process` (dev window: 1,440 bars, 24 h, ending at the opening).

| Parameter set | Net PnL | Trades | Max DD | Fees | PnL at 2× fees |
|---|---|---|---|---|---|
| **EMA5/15, lo 72%, $100/$105 steps (chosen)** | **+$7.155** | **161** | **1.961%** | **$7.284** | **−$0.155** |

The parameters were chosen on the 4-hour race's dev window (lo 72% sat in
the middle of the frontier there: +$13.18, 152 trades, still +$4.11 with
every fee doubled) and were NOT re-tuned on this window, to avoid
overfitting it. The chosen set passes this race's dev gate (PnL > $0) and
the guardrails (≥20 trades, DD ≤25%).

Other families tried in a local simulator on the 4-hour window (replicates
the harness fill model; verified against the grader):

- Full-size momentum scalping (EMA cross, TP 40–90 bp / SL 25–40 bp,
  40–60% size, 12–20 bar holds): **−$23 to −$31**, 64–92 trades. The
  1-bar fill latency plus ~20 bp round-trip cost beats the signal.
- Stricter entries (15-min return >15–25 bp, TP 100–250 bp, SL 40–100 bp,
  holds to 120 bars): **−$15 to −$26** — still negative; the window's
  drift is only +0.2 bp/min against 7.5 bp/min noise.
- Exposure ladder with hysteresis (switch targets only outside ±3–6 bp
  EMA spread): dev PnL up to +$16.67, but only 6–8 trades in the quietest
  4-hour block — too close to the race's 20-trade minimum. Rejected.
- Ladder lo 50–60%: more trades (250–480) but dev PnL falls to −$26…+$4.

## What the race window will decide

The dev window only gates entry; the prize is decided by the unseen
24-hour race window. This bot's expected race PnL is ≈ 87% average
exposure × that window's BTC drift − ~$7 of fees per 24 h. It wins if
BTC drifts up or flat in those 24 hours and loses if BTC falls hard —
the same as any long-only bot, with less cost drag than a frequent
full-size scalper.

## Submission

Repo: `jas1229/musegame-btc-24h` (public, created after the competition
opened Dec 1, 2026 18:00 UTC). Submit before Tue Dec 2, 2026 12:00 PM CST
/ 18:00 UTC. Transcripts: the same agent sessions that built the bot for
the 4-hour race (`transcripts2.tar.gz` from `btc-race-4h-20261201-1000`),
reused — the bot source is byte-identical, only this README changed.
