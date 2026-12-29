// Northstar Slow Momentum — entrypoint for the predicted-crypto-week-02 sandbox run.
// The live bot (node/bot.mjs) trades on our own machine; this program only has to
// hand the bind-by-receipt file to the grader, so it validates PREDICTED.json
// before copying it into the output directory and fails loudly if it is malformed.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const repoDir = process.env.MAKEFUN_BOT_DIR ?? '/bot';
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const receiptPath = join(repoDir, 'PREDICTED.json');

let raw: string;
try {
  raw = readFileSync(receiptPath, 'utf8');
} catch {
  console.error(`Northstar entrypoint: cannot read ${receiptPath}`);
  process.exit(1);
}

let receipt: Record<string, unknown>;
try {
  receipt = JSON.parse(raw) as Record<string, unknown>;
} catch {
  console.error('Northstar entrypoint: PREDICTED.json is not valid JSON');
  process.exit(1);
}

const requiredFields = ['handle', 'order', 'receipt'];
const missing = requiredFields.filter((field) => !(field in receipt));
if (missing.length > 0) {
  console.error(`Northstar entrypoint: PREDICTED.json lacks fields: ${missing.join(', ')}`);
  process.exit(1);
}

const order = receipt.order as Record<string, unknown>;
const signedReceipt = receipt.receipt as Record<string, unknown>;
if (order.agent_id !== signedReceipt.agent_id || order.id !== signedReceipt.order_id) {
  console.error('Northstar entrypoint: order and receipt disagree on agent or order id');
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'PREDICTED.json'), raw.endsWith('\n') ? raw : `${raw}\n`);
console.log(
  `Northstar entrypoint: bound agent ${String(receipt.handle)} ` +
    `via order ${String(order.client_order_id)}`,
);
