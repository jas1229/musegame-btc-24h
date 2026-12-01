// BTC scalp-race bot: momentum-tilted exposure ladder, long only.
//
// Idea (see README.md): 1-minute BTC returns are ~unpredictable (non-overlapping
// block-return autocorrelation ~0.05), so short-horizon timing has no edge and the
// only durable edge is the drift from being long. Frequent full-size round trips
// lose ~20 bps each to fees/slippage/impact, so this bot instead:
//
//   - invests the full $1,000 on the first bar and stays mostly long;
//   - tilts exposure with short-term momentum: 100% of equity when EMA(5) is above
//     EMA(15), 72% when it is below;
//   - moves between those targets in $100 steps (the minimum notional), at most one
//     order per bar, so each step costs only ~7 bps of $100 (~$0.07) instead of
//     ~20 bps of a full-size round trip. The steps are the trades the race counts.
//
// Exits are therefore gradual, never all-or-nothing: a momentum flip trims ~3 x $105
// over 3 bars, and the bot re-adds $100 at a time when momentum turns back up.
// Maximum drawdown stays small because exposure never exceeds 100% and never
// goes short or leveraged. Everything is deterministic: float64 EMAs on closes
// only, no clock, no randomness, no network, no files.

import { runBars, type BarsState, type OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
/** Fast/slow EMA spans (bars). */
const EMA_FAST = 5;
const EMA_SLOW = 15;
/** Exposure targets, in percent of equity. */
const HI_PCT = 100;
const LO_PCT = 72;
/** One ladder step: buys spend exactly this; sells are sized to this value at the close. */
const BUY_STEP_QUOTE = 100_000_000n; // $100.00 in quote units (USDC, 6 decimals)
const SELL_STEP_QUOTE = 105_000_000n; // $105.00: buffer so the fill stays >= $100 min notional
/** A step is taken only when the position is at least this far from its target. */
const STEP_GAP_QUOTE = 100_000_000n; // $100.00
const MIN_NOTIONAL_QUOTE = 100_000_000n; // $100.00, from hello.fees
const MAX_SLIPPAGE_BPS = 10_000;

let emaFast: number | null = null;
let emaSlow: number | null = null;
const alphaFast = 2 / (EMA_FAST + 1);
const alphaSlow = 2 / (EMA_SLOW + 1);

/** Quantity (raw units at the symbol's qty_scale) worth `valueQuote` at `closeRaw`. */
function qtyForValue(state: BarsState, valueQuote: bigint, closeRaw: bigint): bigint {
  const sym = state.symbols.get(SYMBOL)!;
  const num = valueQuote * 10n ** BigInt(sym.qty_scale + sym.price_scale);
  const den = closeRaw * 10n ** BigInt(state.hello.capital.quote_scale);
  const q = (num + den - 1n) / den; // ceil, so the value is at least valueQuote
  return q < 1n ? 1n : q;
}

await runBars({
  onBatch(state, batch) {
    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar === undefined) return []; // gap minute: no new information, no order
    const closeRaw = BigInt(bar.c);
    const sym = state.symbols.get(SYMBOL)!;
    const close = Number(closeRaw) / 10 ** sym.price_scale;
    emaFast = emaFast === null ? close : alphaFast * close + (1 - alphaFast) * emaFast;
    emaSlow = emaSlow === null ? close : alphaSlow * close + (1 - alphaSlow) * emaSlow;

    if (state.warmingUp) return []; // warm-up bars: orders would be rejected
    const held = state.positions.get(SYMBOL);
    const heldQty = held?.qty ?? 0n;

    // First tradeable bar: invest everything, before any EMA history exists.
    if (heldQty === 0n && state.cash >= MIN_NOTIONAL_QUOTE) {
      const amount = state.cash; // whole cash balance, fee included in the notional
      return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: amount, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }
    if (heldQty === 0n) return [];
    if (emaFast === null || emaSlow === null) return [];

    const equity = state.equity;
    const posValue = state.value(SYMBOL, heldQty);
    const targetPct = emaFast > emaSlow ? HI_PCT : LO_PCT;
    const target = (equity * BigInt(targetPct)) / 100n;

    if (posValue < target - STEP_GAP_QUOTE) {
      // Step up toward the target: one $100 buy (fits inside the weight cap
      // because the gap is at least $100 and the target is at most equity).
      if (state.cash < MIN_NOTIONAL_QUOTE) return [];
      const amount = state.cash < BUY_STEP_QUOTE ? state.cash : BUY_STEP_QUOTE;
      if (amount < MIN_NOTIONAL_QUOTE) return [];
      return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: amount, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }
    if (posValue > target + STEP_GAP_QUOTE) {
      // Step down toward the target: sell ~$105 at the latest close.
      let qty = qtyForValue(state, SELL_STEP_QUOTE, closeRaw);
      if (state.value(SYMBOL, qty) < MIN_NOTIONAL_QUOTE) return [];
      if (qty >= heldQty) qty = heldQty; // emptying the position always clears min notional
      const order: OrderInput = { side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS };
      return [order];
    }
    return [];
  },
});
