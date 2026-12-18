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
    plans: plansCfg.listPublicPlans(),
    merchant: plansCfg.getMerchantConfig(),
    refundPolicy: plansCfg.REFUND_POLICY
  });
});

// ── GET /api/billing/me ─────────────────────────────────────────────────────
router.get('/me', requireAuth, async (req, res) => {
  try {
    const uid = req.currentUser.uuid;
    const [subscription, usage, orders] = await Promise.all([
      db.getOrCreateUserSubscription(uid),
      db.getUsageCounter(uid),
      db.getBillingOrdersForUser(uid)
    ]);
    return res.json({
      success: true,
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
  planId: z.string().trim().min(1).max(32),
  billingCycle: z.enum(['monthly', 'annual']).optional().default('monthly')
});

router.post('/orders', requireAuth, async (req, res) => {
  try {
    const parsed = createOrderSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: 'Valid planId is required.' });
    }
    const plan = plansCfg.getPlanById(parsed.data.planId);
    if (!plan || plan.id !== parsed.data.planId.toLowerCase()) {
      return res.status(400).json({ success: false, error: 'Selected plan not found.' });
    }
    if (plan.priceInr <= 0) {
      return res.status(400).json({ success: false, error: 'Free plan does not require payment.' });
    }

    const orderId = `SPICI${Date.now()}${Math.floor(100 + Math.random() * 900)}`;
    const upiIntentUrl = plansCfg.buildUpiIntentUrl({
      amountInr: plan.priceInr,
      orderId,
      note: `Spici ${plan.name} Plan`
    });
    const order = await db.createBillingOrder({
      id: orderId,
      userId: req.currentUser.uuid,
      planId: plan.id,
      amountInr: plan.priceInr,
      durationDays: plan.durationDays,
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
