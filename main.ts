// BTC race bot, 24h cbBTC/USDC replay.
//
// The bot is a mostly-long exposure ladder with a short-term EMA tilt.
// Minute-to-minute BTC moves are close to noise (lag-1 autocorrelation of
// non-overlapping block returns is near zero on the dev window), so timing
// entries and exits has no reliable edge; the only edge that survives is
// the upward drift of simply being long. A full-size round trip, however,
// pays roughly 20 bps in fee, slippage and pool impact, which eats that
// drift. So instead of churning at full size, this bot:
//
//   * puts the whole $1,000 to work on the first tradeable bar;
//   * stays long at all times, varying only how long: full equity while
//     the fast EMA sits above the slow one, 72% while it sits below;
//   * walks between those two exposure levels in minimum-size steps of
//     $100, at most one order per bar, so each adjustment costs about
//     7 bps of $100 (~$0.07) instead of ~20 bps of the whole book.
//
// A momentum flip therefore sheds roughly three $105 sells across three
// bars, and the bot buys back $100 at a time when momentum recovers. It
// never shorts, never uses leverage, and never holds more than 100% of
// equity, which keeps drawdown small. The whole thing is deterministic:
// float64 EMAs computed from closes only, with no clock, no randomness,
// no network access, no file reads and no environment reads.

import { runBars, type BarsState, type OrderInput } from './vendor/makefun-bars.ts';

const ASSET = 'CBBTC';
/** EMA spans, in bars. */
const FAST_SPAN = 5;
const SLOW_SPAN = 15;
/** Target share of equity held in the asset, in percent. */
const TOP_WEIGHT = 100;
const LOW_WEIGHT = 72;
/** One rung of the ladder: buys spend exactly this much; sells are sized
 *  to this value at the latest close, the extra $5 keeping the fill above
 *  the $100 minimum notional after slippage and impact. */
const BUY_RUNG_QUOTE = 100_000_000n; // $100.00 in quote units (USDC, 6 decimals)
const SELL_RUNG_QUOTE = 105_000_000n; // $105.00
/** A rung is taken only once the holding is at least this far from target. */
const RUNG_GAP_QUOTE = 100_000_000n; // $100.00
/** Smallest order the replay accepts, from hello.fees. */
const MIN_ORDER_QUOTE = 100_000_000n; // $100.00
const SLIP_LIMIT_BPS = 10_000;

let fastEma: number | null = null;
let slowEma: number | null = null;
const fastAlpha = 2 / (FAST_SPAN + 1);
const slowAlpha = 2 / (SLOW_SPAN + 1);

/** Raw quantity (at the symbol's qty_scale) worth `valueQuote` at `closeRaw`,
 *  rounded up so the order is worth at least that much. */
function quantityForValue(state: BarsState, valueQuote: bigint, closeRaw: bigint): bigint {
  const asset = state.symbols.get(ASSET)!;
  const top = valueQuote * 10n ** BigInt(asset.qty_scale + asset.price_scale);
  const bottom = closeRaw * 10n ** BigInt(state.hello.capital.quote_scale);
  const qty = (top + bottom - 1n) / bottom;
  return qty < 1n ? 1n : qty;
}

await runBars({
  onBatch(state, batch) {
    const bar = batch.bars.find((entry) => entry.symbol === ASSET);
    if (bar === undefined) return []; // minute with no bar: nothing new, no order
    const closeRaw = BigInt(bar.c);
    const asset = state.symbols.get(ASSET)!;
    const close = Number(closeRaw) / 10 ** asset.price_scale;
    fastEma = fastEma === null ? close : fastAlpha * close + (1 - fastAlpha) * fastEma;
    slowEma = slowEma === null ? close : slowAlpha * close + (1 - slowAlpha) * slowEma;

    if (state.warmingUp) return []; // warm-up bars reject orders, so stay quiet
    const held = state.positions.get(ASSET);
    const heldQty = held?.qty ?? 0n;

    // First tradeable bar: deploy all cash before any EMA history exists.
    if (heldQty === 0n && state.cash >= MIN_ORDER_QUOTE) {
      const wholeBalance = state.cash; // fee comes out of the notional itself
      return [{ side: 'buy', symbol: ASSET, notional_quote_units: wholeBalance, max_slippage_bps: SLIP_LIMIT_BPS }];
    }
    if (heldQty === 0n) return [];
    if (fastEma === null || slowEma === null) return [];

    const equity = state.equity;
    const heldValue = state.value(ASSET, heldQty);
    const weight = fastEma > slowEma ? TOP_WEIGHT : LOW_WEIGHT;
    const targetValue = (equity * BigInt(weight)) / 100n;

    if (heldValue < targetValue - RUNG_GAP_QUOTE) {
      // One rung up: a single $100 buy. It fits inside the weight cap
      // because the gap is at least $100 and the target is at most equity.
      if (state.cash < MIN_ORDER_QUOTE) return [];
      const spend = state.cash < BUY_RUNG_QUOTE ? state.cash : BUY_RUNG_QUOTE;
      if (spend < MIN_ORDER_QUOTE) return [];
      return [{ side: 'buy', symbol: ASSET, notional_quote_units: spend, max_slippage_bps: SLIP_LIMIT_BPS }];
    }
    if (heldValue > targetValue + RUNG_GAP_QUOTE) {
      // One rung down: sell about $105 at the latest close.
      let qty = quantityForValue(state, SELL_RUNG_QUOTE, closeRaw);
      if (state.value(ASSET, qty) < MIN_ORDER_QUOTE) return [];
      if (qty >= heldQty) qty = heldQty; // selling everything always clears the minimum
      const order: OrderInput = { side: 'sell', symbol: ASSET, qty, max_slippage_bps: SLIP_LIMIT_BPS };
      return [order];
    }
    return [];
  },
});
