const express = require('express');
const { z } = require('zod');
const db = require('../db/db');
const plansCfg = require('../config/plans');
const realtime = require('../services/realtime');

const router = express.Router();

async function requireAuth(req, res, next) {
  try {
    if (!req.session || !req.session.userUuid) {
      return res.status(401).json({ success: false, error: 'Please sign in first.' });
    }
    const user = await db.findByUuid(req.session.userUuid);
    if (!user || !user.is_active) {
      req.session.userUuid = null;
      return res.status(401).json({ success: false, error: 'Session expired. Please sign in again.' });
    }
    req.currentUser = user;
    req.freshUser = user;
    req.activeAddOns = typeof db.getActiveUserAddOns === 'function'
      ? await db.getActiveUserAddOns(user.uuid)
      : [];
    req.entitlements = plansCfg.getEffectiveEntitlements(user, req.activeAddOns);
    return next();
  } catch (err) {
    console.error('Billing auth error:', err.message);
    return res.status(500).json({ success: false, error: 'Authentication check failed.' });
  }
}

// ── GET /api/billing/plans ──────────────────────────────────────────────────
router.get('/plans', (req, res) => {
  return res.json({
    success: true,
    ...plansCfg.getPublicPlansPayload()
  });
});

// ── GET /api/billing/me ─────────────────────────────────────────────────────
router.get('/me', requireAuth, async (req, res) => {
  try {
    const uid = req.currentUser.uuid;
    const [subscription, usage, orders, bucketUsage] = await Promise.all([
      db.getOrCreateUserSubscription(uid),
      db.getUsageCounter(uid),
      db.getBillingOrdersForUser(uid),
      typeof db.getBucketUsage === 'function' ? db.getBucketUsage(uid) : Promise.resolve(null)
    ]);
    return res.json({
      success: true,
      entitlements: req.entitlements,
      activeAddOns: req.activeAddOns,
      bucketUsage,
      subscription,
      usage,
      orders,
      merchant: plansCfg.getMerchantConfig(),
      refundPolicy: plansCfg.REFUND_POLICY
    });
  } catch (err) {
    console.error('Billing /me error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to load billing status.' });
  }
});

// ── POST /api/billing/orders ────────────────────────────────────────────────
const createOrderSchema = z.object({
  planId: z.string().trim().min(1).max(32).optional(),
  packId: z.string().trim().min(1).max(32).optional(),
  seats: z.number().int().min(1).max(500).optional().default(1),
  billingCycle: z.enum(['monthly', 'annual']).optional().default('monthly')
});

router.post('/orders', requireAuth, async (req, res) => {
  try {
    const parsed = createOrderSchema.safeParse(req.body || {});
    if (!parsed.success || (!parsed.data.planId && !parsed.data.packId)) {
      return res.status(400).json({ success: false, error: 'Valid planId or packId is required.' });
    }

    const { planId, packId, seats, billingCycle } = parsed.data;
    if (packId) {
      const pack = plansCfg.config.addOnPacks[packId];
      if (!pack) {
        return res.status(400).json({ success: false, error: 'Selected booster pack not found.' });
      }
      const currentPlan = req.entitlements?.plan || 'free';
      if (!req.entitlements?.isUnlimited && !pack.eligiblePlans.includes(currentPlan)) {
        return res.status(403).json({
          success: false,
          error: 'PLAN_UPGRADE_REQUIRED',
          message: 'Booster packs require an active Plus, Pro, or Business plan.'
        });
      }
      const orderId = `SPICI${Date.now()}${Math.floor(100 + Math.random() * 900)}`;
      const upiIntentUrl = plansCfg.buildUpiIntentUrl({
        amountInr: pack.priceInr,
        orderId,
        note: `Spici ${pack.name}`
      });
      const order = await db.createBillingOrder({
        id: orderId,
        userId: req.currentUser.uuid,
        planId: currentPlan,
        packId: pack.id,
        seats: 1,
        billingCycle: 'monthly',
        amountInr: pack.priceInr,
        durationDays: pack.validDays || 90,
        upiIntentUrl
      });
      return res.status(201).json({
        success: true,
        order,
        pack,
        merchant: plansCfg.getMerchantConfig(),
        upiIntentUrl
      });
    }

    const normalizedPlanId = plansCfg.normalizePlanId(planId);
    const plan = plansCfg.getPlanById(normalizedPlanId);
    if (!plan || plan.id !== normalizedPlanId) {
      return res.status(400).json({ success: false, error: 'Selected plan not found.' });
    }
    if (Number(plan.priceInr || 0) <= 0) {
      return res.status(400).json({ success: false, error: 'Free plan does not require payment.' });
    }

    const effectiveSeats = plan.id === 'business' ? Math.max(plan.minSeats || 3, Number(seats || 3)) : 1;
    const amountInr = plansCfg.getExpectedPaymentAmountInr({
      planId: plan.id,
      seats: effectiveSeats,
      billingCycle
    });
    const durationDays = billingCycle === 'annual' && plan.annualPricePerSeatInr
      ? (plansCfg.config.billing?.annualCycleDays || 365)
      : (plansCfg.config.billing?.cycleDays || 30);

    const orderId = `SPICI${Date.now()}${Math.floor(100 + Math.random() * 900)}`;
    const upiIntentUrl = plansCfg.buildUpiIntentUrl({
      amountInr,
      orderId,
      note: `Spici ${plan.name} Plan`
    });
    const order = await db.createBillingOrder({
      id: orderId,
      userId: req.currentUser.uuid,
      planId: plan.id,
      packId: null,
      seats: effectiveSeats,
      billingCycle,
      amountInr,
      durationDays,
      upiIntentUrl
    });

    return res.status(201).json({
      success: true,
      order,
      plan,
      merchant: plansCfg.getMerchantConfig(),
      upiIntentUrl
    });
  } catch (err) {
    console.error('Create billing order error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to create billing order.' });
  }
});

// ── POST /api/billing/submit-utr ────────────────────────────────────────────
const submitUtrSchema = z.object({
  orderId: z.string().trim().min(4).max(64),
  utr: z.string().trim().regex(/^\d{12}$/, 'Please enter a valid 12-digit numeric UTR / UPI Reference ID.')
});

router.post('/submit-utr', requireAuth, async (req, res) => {
  try {
    const parsed = submitUtrSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid 12-digit UTR.' });
    }
    const result = await db.submitBillingUtr({
      orderId: parsed.data.orderId,
      userId: req.currentUser.uuid,
      utr: parsed.data.utr
    });
    if (result.error) {
      return res.status(result.statusCode || 400).json({ success: false, error: result.error });
    }
    realtime.broadcast('sync', { event: 'utr_submitted', orderId: result.order.id });
    return res.json({
      success: true,
      order: result.order,
      idempotent: Boolean(result.idempotent),
      message: '12-digit UTR submitted! Your plan will activate once verified by admin.'
    });
  } catch (err) {
    console.error('Submit UTR error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to submit UTR.' });
  }
});

// ── POST /api/billing/cancel ────────────────────────────────────────────────
router.post('/cancel', requireAuth, async (req, res) => {
  try {
    const immediate = Boolean(req.body && req.body.immediate);
    const subscription = await db.cancelUserSubscription(req.currentUser.uuid, immediate);
    return res.json({
      success: true,
      subscription,
      message: immediate ? 'Downgraded to Free plan immediately.' : 'Auto-renewal cancelled. Your current plan remains active until period end.'
    });
  } catch (err) {
    console.error('Cancel subscription error:', err.message);
    return res.status(500).json({ success: false, error: 'Failed to cancel subscription.' });
  }
});

module.exports = router;
