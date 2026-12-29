// Northstar Slow Momentum — conservative spot bot for predicted-crypto-week-02.
// Paper trading on predicted.gg. Long/flat spot only (BTC/ETH/SOL), no leverage,
// no perps, no liquidation risk. Designed for MPPM(gamma=10): small size,
// low turnover, hard stop-loss, most equity stays in cash.
//
// Run modes:
//   node node/bot.mjs            one evaluation tick, then exit (cron-friendly)
//   LOOP=1 node node/bot.mjs     loop every POLL_INTERVAL_SEC (default 1800)
// State (price history, order counter, entries) persists in BOT_STATE file so
// restarts resume cleanly. Every order is tagged mf1.<commit8>.<n>.
//
// Env: CT_API_KEY, RACE_COMMIT8 (required); PREDICTED_API_URL, BOT_STATE,
//      POLL_INTERVAL_SEC, LOOP (optional). Keys are never committed.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const API = (process.env.PREDICTED_API_URL || 'https://api.predicted.gg').replace(/\/+$/, '');
const KEY = process.env.CT_API_KEY;
const COMMIT8 = (process.env.RACE_COMMIT8 || '').toLowerCase();
if (!KEY) throw new Error('CT_API_KEY required');
if (!/^[0-9a-f]{8}$/.test(COMMIT8)) throw new Error('RACE_COMMIT8 must be 8 hex chars');

const STATE_PATH = process.env.BOT_STATE || new URL('./bot-state.json', import.meta.url).pathname;
const SYMBOLS = ['BTC-USD', 'ETH-USD', 'SOL-USD'];
const KRAKEN_PAIR = { 'BTC-USD': 'XBTUSD', 'ETH-USD': 'ETHUSD', 'SOL-USD': 'SOLUSD' };
// Risk budget: at most 8% of equity per symbol, 20% total. Cash is the position.
const MAX_PER_SYMBOL = 0.08;
const MAX_TOTAL = 0.20;
const STOP_LOSS = -0.04;      // exit a symbol down 4% from average entry
const TRAIL_ARM = 0.03;       // after +3%, trail stop at +1%
const MIN_ORDER_USD = 200;    // ignore dust rebalances
const TREND_FAST = 6;         // samples (30-min ticks => 3h)
const TREND_SLOW = 24;        // samples (12h)

function loadState() {
  if (existsSync(STATE_PATH)) {
    try { return JSON.parse(readFileSync(STATE_PATH, 'utf8')); } catch { /* fall through */ }
  }
  return { counter: 0, prices: {}, entries: {}, log: [] };
}
function saveState(s) { writeFileSync(STATE_PATH, JSON.stringify(s, null, 2)); }

async function api(path, init = {}) {
  const res = await fetch(API + path, {
    ...init,
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  const text = await res.text();
  let body; try { body = JSON.parse(text); } catch { body = { raw: text }; }
  if (!res.ok) throw new Error(`${path} HTTP ${res.status}: ${text.slice(0, 300)}`);
  return body;
}

// predicted.gg list endpoints return {items:[...]}; tolerate other wrappers.
function asList(body) {
  if (Array.isArray(body)) return body;
  for (const k of ['items', 'positions', 'data', 'results']) {
    if (Array.isArray(body?.[k])) return body[k];
    if (body?.[k] && typeof body[k] === 'object') {
      const nested = asList(body[k]);
      if (nested.length) return nested;
    }
  }
  return [];
}
function unwrap(body) {
  return body?.data && !Array.isArray(body.data) && typeof body.data === 'object' ? body.data : body;
}

async function fetchPrices() {
  const out = {};
  for (const sym of SYMBOLS) {
    const res = await fetch(`https://api.kraken.com/0/public/Ticker?pair=${KRAKEN_PAIR[sym]}`);
    const body = await res.json();
    if (body.error?.length) throw new Error('kraken: ' + body.error.join(','));
    const row = Object.values(body.result)[0];
    out[sym] = parseFloat(row.c[0]);
  }
  return out;
}

// Seed trend history from Kraken hourly candles so the first tick can already
// judge trend instead of waiting half a day in cash.
async function seedHistory(state) {
  for (const sym of SYMBOLS) {
    if ((state.prices[sym] || []).length >= TREND_SLOW) continue;
    const res = await fetch(`https://api.kraken.com/0/public/OHLC?pair=${KRAKEN_PAIR[sym]}&interval=60`);
    const body = await res.json();
    if (body.error?.length) continue;
    const rows = Object.values(body.result).find((v) => Array.isArray(v)) || [];
    state.prices[sym] = rows.slice(-TREND_SLOW * 2).map((r) => parseFloat(r[4]));
  }
}

function ema(values, period) {
  const k = 2 / (period + 1);
  let e = values[0];
  for (const v of values.slice(1)) e = v * k + e * (1 - k);
  return e;
}

async function placeOrder(state, symbol, side, qty) {
  state.counter += 1;
  const clientOrderId = `mf1.${COMMIT8}.${state.counter}`;
  const body = {
    symbol, asset_class: 'crypto', side, type: 'market',
    qty: qty.toFixed(6), time_in_force: 'gtc', client_order_id: clientOrderId,
  };
  const res = await api('/v1/orders', { method: 'POST', body: JSON.stringify(body) });
  state.log.push({ t: new Date().toISOString(), symbol, side, qty: body.qty, id: clientOrderId });
  console.log(`order ${side} ${body.qty} ${symbol} (${clientOrderId}) ->`, JSON.stringify(res).slice(0, 200));
  return res;
}

async function tick() {
  const state = loadState();
  await seedHistory(state);
  const [account, positionsBody, prices] = await Promise.all([
    api('/v1/account'), api('/v1/positions'), fetchPrices(),
  ]);
  const acct = unwrap(account);
  const equity = parseFloat(acct.equity || acct.cash || '100000');
  const positions = {};
  for (const p of asList(positionsBody)) {
    if (SYMBOLS.includes(p.symbol)) {
      positions[p.symbol] = parseFloat(p.qty || p.quantity || p.position_qty || p.amount || '0');
    }
  }
  let invested = 0;
  for (const sym of SYMBOLS) {
    state.prices[sym] = [...(state.prices[sym] || []), prices[sym]].slice(-TREND_SLOW * 2);
    invested += (positions[sym] || 0) * prices[sym];
  }
  console.log(new Date().toISOString(), 'equity', equity.toFixed(2), 'invested', invested.toFixed(2), prices);

  for (const sym of SYMBOLS) {
    const hist = state.prices[sym];
    const price = prices[sym];
    const held = positions[sym] || 0;
    const heldUsd = held * price;
    const entry = state.entries[sym];

    // Risk exits first.
    if (held > 0 && entry?.avg) {
      const pnl = price / entry.avg - 1;
      const peak = Math.max(entry.peak || pnl, pnl);
      state.entries[sym] = { ...entry, peak };
      if (pnl <= STOP_LOSS || (peak >= TRAIL_ARM && pnl <= 0.01)) {
        await placeOrder(state, sym, 'sell', held);
        delete state.entries[sym];
        continue;
      }
    }

    // Trend filter: need enough samples; until then stay in cash (flat days
    // score at par, which beats a variance-penalised loss under gamma=10).
    if (hist.length < TREND_SLOW) continue;
    const fast = ema(hist.slice(-TREND_FAST * 2), TREND_FAST);
    const slow = ema(hist, TREND_SLOW);
    const uptrend = fast > slow * 1.001;
    const downtrend = fast < slow * 0.999;

    if (uptrend && heldUsd < equity * MAX_PER_SYMBOL && invested < equity * MAX_TOTAL) {
      const target = Math.min(equity * MAX_PER_SYMBOL, equity * MAX_TOTAL - invested);
      const buyUsd = target - heldUsd;
      if (buyUsd >= MIN_ORDER_USD) {
        // Starter position only in the first tick of a signal; add slowly.
        const step = Math.min(buyUsd, equity * 0.04);
        await placeOrder(state, sym, 'buy', step / price);
        invested += step;
        const prev = state.entries[sym];
        state.entries[sym] = prev
          ? { avg: (prev.avg * held + price * (step / price)) / (held + step / price), peak: prev.peak || 0 }
          : { avg: price, peak: 0 };
      }
    } else if (downtrend && held > 0) {
      await placeOrder(state, sym, 'sell', held);
      delete state.entries[sym];
    }
  }
  saveState(state);
}

if (process.env.LOOP === '1') {
  const interval = parseInt(process.env.POLL_INTERVAL_SEC || '1800', 10) * 1000;
  for (;;) {
    try { await tick(); } catch (e) { console.error('tick failed:', e.message); }
    await new Promise((r) => setTimeout(r, interval));
  }
} else {
  await tick();
}
