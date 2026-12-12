import { paymentService } from './payment.service.js';

/**
 * Background sweeper: expires stale open payment orders so the
 * "one open order per student" partial unique index is never blocked by
 * abandoned checkouts. Lazy expiry also runs on poll/cancel/create, this job
 * is the safety net for idle orders.
 */

const DEFAULT_INTERVAL_MS = 5 * 60 * 1000;

function parseIntervalEnv(raw: string | undefined, fallbackMs: number): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : fallbackMs;
}

const INTERVAL_MS = parseIntervalEnv(process.env.PAYMENT_SWEEP_INTERVAL_MS, DEFAULT_INTERVAL_MS);
let timer: NodeJS.Timeout | null = null;

export function startPaymentOrderSweeper(): void {
  if (timer) return;
  timer = setInterval(() => {
    paymentService
      .expireStaleOrders()
      .then((count) => {
        if (count > 0) console.log(`[payments] expired ${count} stale order(s)`);
      })
      .catch((err) => {
        console.warn(`[payments] expiry sweep failed: ${err?.message || err}`);
      });
  }, INTERVAL_MS);
  timer.unref?.();
}

export function stopPaymentOrderSweeper(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}
