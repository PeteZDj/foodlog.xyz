/**
 * Foodlog billing - prepaid photo-scan passes, paid by M-Pesa, card, Google Play Billing, or Google Pay.
 *
 * WHY PASSES AND NOT A SUBSCRIPTION
 *
 * The obvious design is "cheap KSh per month, auto-renewing". Paystack cannot
 * do that here: recurring billing works on cards only, and M-Pesa - which is
 * how this market actually pays - has no auto-debit. A subscription would
 * silently renew for the small minority on cards and quietly lapse for
 * everyone else.
 *
 * So a pass is a fixed number of scans valid for a fixed window, bought the
 * same way people already buy airtime and data bundles. It reads as "KSh 150 a
 * month" to the user, but nothing has to auto-debit for it to work, and the
 * scan cap keeps the Gemini bill bounded per shilling collected.
 */

import crypto from 'crypto';
import paystack from '../_lib/paystack/index.mjs';
import { AD_REWARD_DAILY_CAP, SCANS_PER_AD } from './ad-rewards.js';
import affiliate from '../_lib/affiliate/index.mjs';

export const ANDROID_PACKAGE_NAME = 'xyz.foodlog.app';

/**
 * The catalogue. Scan counts are what bound the AI cost: a scan runs roughly
 * KSh 0.15 of Gemini, so the month pass costs about KSh 45 to serve against
 * KSh 150 collected. Change prices here - nothing is hardcoded client side.
 */
export const PLANS = [
  {
    id: 'day',
    sku_id: 'foodlog_pass_day',
    name: 'Day pass',
    prices: { KES: 20, USD: 1 },
    scans: 15,
    days: 1,
    tagline: 'For a day of tracking',
  },
  {
    id: 'month',
    sku_id: 'foodlog_pass_month',
    name: 'Month pass',
    prices: { KES: 150, USD: 3 },
    scans: 300,
    days: 30,
    tagline: 'About 10 meals a day, all month',
    recommended: true,
  },
  {
    id: 'season',
    sku_id: 'foodlog_pass_season',
    name: '3-month pass',
    prices: { KES: 249, USD: 6 },
    scans: 600,
    days: 90,
    tagline: 'Cheapest per scan, and lasts 3 months',
  },
];

/**
 * Foodlog is a Kenyan product first: local buyers see shillings, which is the
 * only price that reads as real to them. Everyone else is charged in USD.
 *
 * The country comes from Cloudflare's CF-IPCountry header, which sits in front
 * of every site here. If it is missing (direct origin hit, or Cloudflare not
 * resolving a country) we fall back to KES - the home market is the safer
 * default, and a Kenyan charged in USD is a worse failure than the reverse.
 */
export const HOME_COUNTRY = 'KE';
async function initializeMpesa(email, price, reference, baseUrl) {
  const response = await fetch('https://api.paystack.co/transaction/initialize', {
    method:'POST',signal:AbortSignal.timeout(20000),
    headers:{Authorization:'Bearer '+process.env.PAYSTACK_SECRET_KEY,'Content-Type':'application/json'},
    body:JSON.stringify({email,amount:paystack.toSubunits(price),currency:'KES',channels:['mobile_money'],reference,callback_url:baseUrl+'/api/billing/return'})
  });
  const result=await response.json();
  if(!response.ok || !result.status || !result.data?.authorization_url) throw new Error(result.message || 'M-Pesa initialization failed');
  return result.data;
}
export const HOME_CURRENCY = 'KES';
export const AWAY_CURRENCY = 'USD';

export function currencyForRequest(req) {
  const country = String(req?.headers?.['cf-ipcountry'] || '').toUpperCase();
  if (!country || country === 'XX' || country === HOME_COUNTRY) return HOME_CURRENCY;
  return AWAY_CURRENCY;
}

export function priceFor(plan, currency) {
  return plan.prices[currency] ?? plan.prices[HOME_CURRENCY];
}

/** Kept for callers that still expect a single default. */
export const CURRENCY = HOME_CURRENCY;

/** Scans a brand new account gets free, so the product can be tried at all. */
export const FREE_SCANS_ON_SIGNUP = 5;

export function findPlan(idOrSku) {
  const key = String(idOrSku || '').trim();
  return PLANS.find((p) => p.id === key || p.sku_id === key) || null;
}

export async function initBillingDb(q) {
  await q("ALTER TABLE users ADD COLUMN IF NOT EXISTS lifetime_premium BOOLEAN NOT NULL DEFAULT false");
  await q(`CREATE TABLE IF NOT EXISTS foodlog_photos (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day DATE NOT NULL, image TEXT NOT NULL, result JSONB, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(user_id,day,id))`);
  await q(`ALTER TABLE foodlog_photos
    ADD COLUMN IF NOT EXISTS taken_local TIMESTAMP,
    ADD COLUMN IF NOT EXISTS utc_offset TEXT,
    ADD COLUMN IF NOT EXISTS meal_tag TEXT,
    ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS import_key TEXT`);
  await q("CREATE UNIQUE INDEX IF NOT EXISTS foodlog_photos_import ON foodlog_photos(user_id,import_key)");
  await q("CREATE INDEX IF NOT EXISTS foodlog_photos_owner_day ON foodlog_photos(user_id,day)");
  await q(`ALTER TABLE users ADD COLUMN IF NOT EXISTS scan_credits INT NOT NULL DEFAULT ${FREE_SCANS_ON_SIGNUP}`);
  await q(`ALTER TABLE users ADD COLUMN IF NOT EXISTS credits_expire_at TIMESTAMPTZ`);

  await q(`
    CREATE TABLE IF NOT EXISTS foodlog_payments (
      id           TEXT PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
      user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reference    TEXT UNIQUE NOT NULL,
      plan_id      TEXT NOT NULL,
      amount       NUMERIC(12,2) NOT NULL,
      currency     TEXT NOT NULL DEFAULT 'KES',
      scans        INT NOT NULL,
      days         INT NOT NULL,
      status       TEXT NOT NULL DEFAULT 'pending',
      created_at   TIMESTAMPTZ DEFAULT NOW(),
      completed_at TIMESTAMPTZ
    )
  `);

  await q(`
    CREATE TABLE IF NOT EXISTS foodlog_credit_events (
      id          BIGSERIAL PRIMARY KEY,
      user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      delta       INT NOT NULL,
      reason      TEXT NOT NULL,
      payment_id  TEXT REFERENCES foodlog_payments(id),
      balance_after INT NOT NULL,
      created_at  TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  await q(`CREATE INDEX IF NOT EXISTS ix_foodlog_payments_user ON foodlog_payments(user_id)`);
  await q(`CREATE INDEX IF NOT EXISTS ix_foodlog_credit_events_user ON foodlog_credit_events(user_id)`);
}

/** Credits a user can actually spend right now - expired passes do not count. */
export function usableCredits(user) {
  if (!user) return 0;
  if (user.lifetime_premium) return -1;
  const credits = Number(user.scan_credits ?? 0);
  if (credits <= 0) return 0;

  if (user.credits_expire_at && new Date(user.credits_expire_at) < new Date()) return 0;

  return credits;
}

/**
 * Spend one scan credit, atomically.
 *
 * The balance check lives in the UPDATE's WHERE clause rather than in a prior
 * SELECT, so two scans fired at once cannot both spend the last credit.
 * Returns the new balance, or null if there was nothing to spend.
 */
export async function spendScanCredit(q, userId) {
  if ((await q("SELECT lifetime_premium FROM users WHERE id=$1",[userId])).rows[0]?.lifetime_premium) return -1;
  const { rows } = await q(
    `UPDATE users
        SET scan_credits = scan_credits - 1
      WHERE id = $1
        AND scan_credits > 0
        AND (credits_expire_at IS NULL OR credits_expire_at > NOW())
      RETURNING scan_credits`,
    [userId]
  );

  if (!rows.length) return null;

  const balance = rows[0].scan_credits;
  await q(
    `INSERT INTO foodlog_credit_events (user_id, delta, reason, balance_after)
     VALUES ($1, -1, 'scan', $2)`,
    [userId, balance]
  );

  return balance;
}

/**
 * Mark a payment paid and add its scans - exactly once.
 *
 * Paystack reports success twice (webhook plus the browser redirect) and they
 * usually land in the same second, so the claim is a conditional UPDATE, not a
 * read followed by a write. Whoever's UPDATE matches a row does the crediting;
 * the loser sees no rows and stops.
 */
export async function creditPayment(q, payment) {
  const {rows}=await q(`WITH claimed AS (
    UPDATE foodlog_payments SET status='completed',completed_at=now()
    WHERE id=$1 AND status<>'completed' RETURNING *
  ), credited AS (
    UPDATE users u SET scan_credits=u.scan_credits+c.scans,credits_expire_at=now()+c.days*interval '1 day'
    FROM claimed c WHERE u.id=c.user_id RETURNING u.id,u.scan_credits
  ), ledger AS (
    INSERT INTO foodlog_credit_events(user_id,delta,reason,payment_id,balance_after)
    SELECT c.user_id,c.scans,'pass:'||c.plan_id,c.id,u.scan_credits FROM claimed c JOIN credited u ON u.id=c.user_id
  ) SELECT c.*,u.scan_credits AS balance FROM claimed c JOIN credited u ON u.id=c.user_id`,[payment.id]);
  if(!rows.length)return {credited:false};
  const row=rows[0],balance=row.balance;

  // Credit whoever referred this customer. Keyed on the payment reference, so
  // the webhook and the browser redirect cannot pay the referrer twice.
  try {
    await affiliate.recordCommission(q, {
      site: 'foodlog',
      userId: row.user_id,
      paymentRef: row.reference,
      amount: Number(row.amount),
      currency: row.currency,
    });
  } catch (err) {
    // Never let a commission problem stop the buyer getting their scans.
    console.error('[affiliate] could not record commission for', row.reference, err.message);
  }

  return { credited: true, balance, payment: row };
}

/**
 * Mount the billing routes.
 *
 * `deps` supplies the pieces that belong to the host app: `q` (query),
 * `wrap` (async error handler), `getSessionUser`, and `baseUrl`.
 */
export function mountBilling(app, { q, wrap, getSessionUser, baseUrl }) {
  const enabled = () => paystack.paystackEnabled(process.env, console);

  // What a pass costs. The client renders straight from this - prices must
  // never be duplicated in the frontend or the two drift apart and people get
  // charged something other than what they agreed to.
  app.get('/api/billing/plans', (req, res) => {
    const currency = currencyForRequest(req);
    res.json({
      currency,
      free_scans: FREE_SCANS_ON_SIGNUP,
      ad_daily_cap: AD_REWARD_DAILY_CAP,
      scans_per_ad: SCANS_PER_AD,
      payments_available: enabled(),
      google_play_available: false,
      google_pay_available: false,
      test_mode: enabled() ? !paystack.isLiveMode(process.env) : null,
      plans: PLANS.map((p) => ({
        id: p.id,
        sku_id: p.sku_id,
        name: p.name,
        price: priceFor(p, currency),
        prices: p.prices,
        scans: p.scans,
        days: p.days,
        tagline: p.tagline,
        recommended: !!p.recommended,
        price_per_scan: Math.round((priceFor(p, currency) / p.scans) * 100) / 100,
      })),
    });
  });

  app.get('/api/billing/play-catalog', (_req, res) => res.json({ packageName: ANDROID_PACKAGE_NAME, available: false, products: [] }));

  // Only the hosted checkout verifies payment with a payment provider.
  app.post(['/api/billing/play-purchase', '/api/billing/google-pay', '/api/billing/apple-iap', '/api/billing/apple-pay'], (_req, res) => {
    res.status(503).json({ error: 'In-app payment verification is unavailable. Use FoodLog web checkout.' });
  });

  app.get('/api/billing/me', wrap(async (req, res) => {
    const user = await getSessionUser(req);
    if (!user) return res.status(401).json({ error: 'unauthorized' });

    const { rows } = await q(
      `SELECT plan_id, amount, currency, scans, status, reference, created_at, completed_at
         FROM foodlog_payments WHERE user_id = $1
        ORDER BY created_at DESC LIMIT 20`,
      [user.id]
    );

    res.json({
      scans_left: usableCredits(user),
      lifetime_premium: user.lifetime_premium,
      expires_at: user.lifetime_premium ? null : user.credits_expire_at,
      currency: currencyForRequest(req),
      payments: rows,
    });
  }));

  /** Start a checkout for a pass. Returns the Paystack URL to send them to. */
  app.post('/api/billing/checkout', wrap(async (req, res) => {
    const user = await getSessionUser(req);
    if (!user) return res.status(401).json({ error: 'unauthorized' });

    if (!enabled()) {
      return res.status(503).json({ error: 'Payments are not available right now.' });
    }

    const plan = findPlan(req.body?.plan_id);
    if (!plan) {
      return res.status(400).json({ error: `Unknown plan. Choose one of: ${PLANS.map((p) => p.id).join(', ')}.` });
    }

    if (!user.email) {
      return res.status(400).json({ error: 'Add an email address to your account before buying a pass.' });
    }

    const mpesa = req.body?.method === "mpesa";
    const currency = mpesa ? "KES" : currencyForRequest(req);
    const price = priceFor(plan, currency);
    const reference = paystack.newReference('fl');

    // Record the intent before leaving for Paystack, so a webhook arriving for
    // someone who never came back still has a row to match.
    const { rows } = await q(
      `INSERT INTO foodlog_payments (user_id, reference, plan_id, amount, currency, scans, days)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [user.id, reference, plan.id, price, currency, plan.scans, plan.days]
    );
    const payment = rows[0];

    try {
      const data = mpesa ? await initializeMpesa(user.email,price,reference,baseUrl) : await paystack.initializeTransaction({
        email: user.email,
        amount: price,
        currency,
        reference,
        callbackUrl: `${baseUrl}/api/billing/return`,
        metadata: { user_id: user.id, payment_id: payment.id, plan: plan.id },
      });

      res.json({
        reference,
        authorization_url: data.authorization_url,
        amount: price,
        currency,
        scans: plan.scans,
      });
    } catch (err) {
      await q(`UPDATE foodlog_payments SET status = 'failed' WHERE id = $1 AND status <> 'completed'`, [payment.id]);
      console.error('[billing] paystack initialize failed', err.message);
      res.status(502).json({ error: `Could not start the payment: ${err.message}` });
    }
  }));

  app.get('/api/billing/return',wrap(async(req,res)=>{
    res.set('Cache-Control','no-store');
    const reference=String(req.query.reference||'');
    if(!/^[a-zA-Z0-9_.-]{6,160}$/.test(reference))return res.status(400).send('Invalid payment reference.');
    const payment=(await q('SELECT * FROM foodlog_payments WHERE reference=$1',[reference])).rows[0];
    if(!payment)return res.sendStatus(404);
    if(payment.status!=='completed'){
      const data=await paystack.verifyTransaction(reference);
      if(data.reference!==reference || data.currency!==payment.currency || !paystack.isPaidInFull(data,Number(payment.amount)))
        return res.send('Payment is awaiting confirmation. Return to FoodLog after completing the M-Pesa prompt.');
      await creditPayment(q,payment);
    }
    res.send('Payment confirmed. Open FoodLog and choose Scan all unscanned photos to review your saved meals.');
  }));
  /** Confirm a payment when the browser returns from Paystack. */
  app.get('/api/billing/verify/:reference', wrap(async (req, res) => {
    const user = await getSessionUser(req);
    if (!user) return res.status(401).json({ error: 'unauthorized' });

    const { rows } = await q(
      `SELECT * FROM foodlog_payments WHERE reference = $1 AND user_id = $2`,
      [req.params.reference, user.id]
    );
    const payment = rows[0];
    if (!payment) return res.status(404).json({ error: 'Payment not found.' });

    if (payment.status === 'completed') {
      const fresh = await getSessionUser(req);
      return res.json({
        status: 'success',
        already_processed: true,
        scans_added: payment.scans,
        scans_left: usableCredits(fresh),
      });
    }

    let data;
    try {
      data = await paystack.verifyTransaction(payment.reference);
    } catch (err) {
      return res.status(502).json({ error: `Could not confirm the payment: ${err.message}` });
    }

    // Never trust the redirect - only Paystack's own verdict, and only if the
    // amount matches what we recorded when the payment was created.
    if (data.currency !== payment.currency || !paystack.isPaidInFull(data, Number(payment.amount))) {
      await q(`UPDATE foodlog_payments SET status = 'failed' WHERE id = $1 AND status <> 'completed'`, [payment.id]);
      return res.status(400).json({
        error: data?.gateway_response || 'The payment was not completed.',
      });
    }

    const result = await creditPayment(q, payment);
    res.json({
      status: 'success',
      already_processed: !result.credited,
      scans_added: payment.scans,
      scans_left: result.balance ?? usableCredits(await getSessionUser(req)),
    });
  }));

  /**
   * Paystack webhook - the authoritative completion signal, and what makes the
   * purchase survive a buyer who pays and closes the tab.
   */
  app.post('/api/billing/webhook', wrap(async (req, res) => {
    if (!enabled()) return res.status(503).json({ error: 'not configured' });

    const raw = req.rawBody;
    if (!raw) {
      console.error('[billing] webhook raw body missing - check the express.json verify hook');
      return res.status(400).json({ error: 'bad request' });
    }

    if (!paystack.verifyWebhookSignature(raw, req.headers['x-paystack-signature'], process.env)) {
      console.warn('[billing] rejected a webhook with an invalid signature');
      return res.status(401).json({ error: 'invalid signature' });
    }

    const event = req.body || {};
    const reference = event?.data?.reference;

    if (event.event === 'charge.success' && reference) {
      const { rows } = await q(`SELECT * FROM foodlog_payments WHERE reference = $1`, [reference]);
      const payment = rows[0];

      if (!payment) {
        console.warn('[billing] webhook for unknown reference', reference);
      } else if (event.data.currency !== payment.currency || !paystack.isPaidInFull(event.data, Number(payment.amount))) {
        console.error('[billing] webhook amount mismatch on', reference, '- not crediting');
      } else {
        await creditPayment(q, payment);
      }
    }

    // Always 200 on a validly signed event, or Paystack retries it forever.
    res.json({ status: 'success' });
  }));
}
