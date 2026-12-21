/**
 * Centralized India-Market Plans, Entitlements Engine, Routing & BharatPe Merchant UPI Config.
 * Single source of truth backed by src/config/plans.config.json.
 */
const config = require('./plans.config.json');

const LEGACY_PLAN_ALIASES = {
  starter: 'plus',
  annual_intro: 'plus',
  business_pilot: 'business'
};

const REFUND_POLICY = {
  title: 'Spici R&D Zero-Fee UPI Billing & Refund Policy',
  summary: 'Payments via BharatPe UPI incur ₹0 gateway fees with no surprise auto-debits. Plans activate after 12-digit UTR verification. Duplicate or erroneous UPI transfers are eligible for a full manual UPI refund within 5-7 business days upon verification.',
  points: [
    'All plan prices are in INR (₹) with zero hidden gateway surcharges and no surprise auto-debits.',
    'Paid plans and booster packs activate after admin verification of your 12-digit UTR.',
    'Duplicate payments or unactivated orders are refunded 100% via UPI within 5-7 business days.',
    'Cancelling a plan stops future renewal; active remaining days stay usable unless you choose immediate downgrade to Free.'
  ]
};

function getMerchantConfig() {
  return {
    upiId: String(process.env.MERCHANT_UPI_ID || 'BHARATPE.8A0U1D1A6E80181@fbpe').trim(),
    merchantName: String(process.env.MERCHANT_NAME || 'VANAM SHIVA KUMAR').trim(),
    qrImageUrl: String(process.env.MERCHANT_QR_IMAGE_URL || '/assets/bharatpe-qr.png').trim()
  };
}

function buildUpiIntentUrl({ amountInr, orderId, note = '' }) {
  const { upiId, merchantName } = getMerchantConfig();
  const amount = Number(amountInr || 0).toFixed(2);
  const tr = String(orderId || `SPICI${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 35);
  const tn = String(note || `Spici AI Plan ${tr}`).slice(0, 60);
  const params = new URLSearchParams({
    pa: upiId,
    pn: merchantName,
    tr,
    tn,
    am: amount,
    cu: 'INR'
  });
  return `upi://pay?${params.toString()}`;
}

function normalizePlanId(planId) {
  const raw = String(planId || 'free').trim().toLowerCase();
  const aliased = LEGACY_PLAN_ALIASES[raw] || raw;
  return config.plans[aliased] ? aliased : 'free';
}

function getOwnerOverrideEmails() {
  const envEmail = String(process.env.OWNER_UNLIMITED_EMAIL || '').trim().toLowerCase();
  const list = Array.isArray(config.ownerOverride?.emails)
    ? config.ownerOverride.emails.map((e) => String(e || '').trim().toLowerCase()).filter(Boolean)
    : [];
  if (envEmail && !list.includes(envEmail)) list.unshift(envEmail);
  return list;
}

function isOwnerUser(user) {
  if (!user) return false;
  const email = String(user.email || '').trim().toLowerCase();
  const ownerEmails = getOwnerOverrideEmails();
  if (email && ownerEmails.includes(email)) return true;
  return Boolean(user.is_unlimited || user.isUnlimited);
}

function getPlanPriceInr(planId, billingCycle = 'monthly') {
  const id = normalizePlanId(planId);
  const plan = config.plans[id];
  if (!plan) return 0;
  const cycle = String(billingCycle || 'monthly').trim().toLowerCase();
  if (cycle === 'annual' && plan.annualPricePerSeatInr !== null && plan.annualPricePerSeatInr !== undefined) {
    return Number(plan.annualPricePerSeatInr);
  }
  if (config.billing?.useLaunchPricing && plan.launchPriceInr !== null && plan.launchPriceInr !== undefined) {
    return Number(plan.launchPriceInr);
  }
  return Number(plan.priceInr || 0);
}

function getExpectedPaymentAmountInr({ planId, packId = null, seats = 1, billingCycle = 'monthly' } = {}) {
  if (packId) {
    const pack = config.addOnPacks[String(packId).trim()];
    return pack ? Number(pack.priceInr || 0) : 0;
  }
  const id = normalizePlanId(planId);
  const plan = config.plans[id];
  if (!plan || Number(plan.priceInr || 0) <= 0) return 0;
  const minSeats = Math.max(1, Number(plan.minSeats || 1));
  const effectiveSeats = Math.max(minSeats, Number(seats || 1));
  const perSeatInr = getPlanPriceInr(id, billingCycle);
  const cycle = String(billingCycle || 'monthly').trim().toLowerCase();
  const months = cycle === 'annual' && plan.annualPricePerSeatInr !== null && plan.annualPricePerSeatInr !== undefined ? 12 : 1;
  return perSeatInr * effectiveSeats * months;
}

function buildCumulativeFeatures(targetPlanId) {
  const targetIdx = config.planOrder.indexOf(normalizePlanId(targetPlanId));
  const featureSet = new Set();
  for (let i = 0; i <= (targetIdx >= 0 ? targetIdx : 0); i++) {
    const pid = config.planOrder[i];
    const p = config.plans[pid];
    if (p && Array.isArray(p.features)) {
      for (const f of p.features) featureSet.add(f);
    }
  }
  const features = {};
  for (const pid of config.planOrder) {
    const p = config.plans[pid];
    if (p && Array.isArray(p.features)) {
      for (const f of p.features) {
        features[f] = featureSet.has(f);
      }
    }
  }
  return features;
}

function parseExpiryMs(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  const num = Number(val);
  if (Number.isFinite(num) && num > 0) return num;
  const parsed = Date.parse(String(val));
  return Number.isFinite(parsed) ? parsed : null;
}

function getEffectiveEntitlements(user, activeAddOns = []) {
  const now = Date.now();
  const unlimited = isOwnerUser(user);

  let rawPlan = normalizePlanId(user?.plan || user?.plan_id || user?.planId || 'free');
  const planStatus = String(user?.plan_status || user?.planStatus || 'active').trim().toLowerCase();
  const expiryMs = parseExpiryMs(user?.plan_expires_at ?? user?.planExpiresAt ?? user?.expires_at ?? user?.expiresAt);

  if (!unlimited) {
    if (planStatus === 'expired' || planStatus === 'revoked') {
      rawPlan = 'free';
    } else if (rawPlan !== 'free' && expiryMs !== null && expiryMs <= now) {
      rawPlan = 'free';
    }
  } else {
    rawPlan = normalizePlanId(config.ownerOverride?.plan || 'business');
  }

  const planDef = config.plans[rawPlan] || config.plans.free;
  const features = buildCumulativeFeatures(rawPlan);

  const validAddOns = Array.isArray(activeAddOns)
    ? activeAddOns.filter((a) => {
        if (!a) return false;
        const exp = parseExpiryMs(a.expires_at ?? a.expiresAt);
        return exp === null || exp > now;
      })
    : [];

  let addOnImages = 0;
  let addOnVoiceMinutes = 0;
  for (const a of validAddOns) {
    addOnImages += Math.max(0, Number(a.remaining_images ?? a.remainingImages ?? 0));
    addOnVoiceMinutes += Math.max(0, Number(a.remaining_voice_minutes ?? a.remainingVoiceMinutes ?? 0));
  }

  let limits;
  if (unlimited) {
    limits = {
      chatsPer5Hours: null,
      chatsPerDay: null,
      dualAnalysisPerDay: null,
      voiceMinutesPerDay: null,
      imagesPerMonth: null,
      spiciCommentRepliesPerDay: null,
      maxContextTokens: null,
      teamSeats: null
    };
  } else {
    const baseLimits = planDef.limits || {};
    const seats = Math.max(
      Number(baseLimits.teamSeats || 1),
      Number(user?.team_seats ?? user?.teamSeats ?? 1)
    );
    limits = {
      chatsPer5Hours: baseLimits.chatsPer5Hours ?? null,
      chatsPerDay: baseLimits.chatsPerDay ?? null,
      dualAnalysisPerDay: baseLimits.dualAnalysisPerDay ?? null,
      voiceMinutesPerDay: baseLimits.voiceMinutesPerDay ?? null,
      imagesPerMonth: baseLimits.imagesPerMonth ?? 0,
      spiciCommentRepliesPerDay: baseLimits.spiciCommentRepliesPerDay ?? null,
      maxContextTokens: baseLimits.maxContextTokens ?? 4096,
      teamSeats: rawPlan === 'business' ? Math.max(planDef.minSeats || 3, seats) : 1
    };
  }

  const isVerifiedOrg = Boolean(
    unlimited ||
    user?.is_verified_org ||
    user?.isVerifiedOrg ||
    rawPlan === 'business'
  );

  const badge = unlimited
    ? {
        show: true,
        verifiedOrg: true,
        label: config.ownerOverride?.badgeLabel || 'Verified Org · Unlimited'
      }
    : isVerifiedOrg && rawPlan !== 'business'
    ? {
        show: true,
        verifiedOrg: true,
        label: 'Verified Org'
      }
    : { ...(planDef.badge || { show: false, label: '' }) };

  const agentBadgeLabel = unlimited
    ? (user?.agent_badge_label || config.ownerOverride?.agentBadgeLabel || 'Verified Org · Unlimited')
    : badge.show
    ? (user?.agent_badge_label || badge.label)
    : '';

  const agentBadge = {
    show: Boolean(unlimited || badge.show),
    verifiedOrg: isVerifiedOrg,
    isUnlimited: unlimited,
    plan: rawPlan,
    label: agentBadgeLabel
  };

  return {
    version: config.version,
    plan: rawPlan,
    planName: unlimited ? `${planDef.name} · Unlimited` : planDef.name,
    status: unlimited ? 'active' : (rawPlan === 'free' ? 'active' : planStatus),
    isUnlimited: unlimited,
    isVerifiedOrg,
    expiresAt: unlimited ? null : (rawPlan === 'free' ? null : expiryMs),
    routingLane: unlimited ? (config.ownerOverride?.routingLane || 'owner_unlimited') : planDef.routingLane,
    fallbackLaneAfterCap: unlimited ? (config.ownerOverride?.routingLane || 'owner_unlimited') : planDef.fallbackLaneAfterCap,
    allowFallbackChatAfterCap: Boolean(unlimited || planDef.allowFallbackChatAfterCap),
    feedArchiveDays: unlimited ? null : planDef.feedArchiveDays,
    memoryRetentionDays: unlimited ? null : planDef.memoryRetentionDays,
    voiceLanguages: config.mediaRouting?.voiceStt?.[rawPlan] || ['en'],
    features,
    limits,
    addOns: {
      imagesRemaining: addOnImages,
      voiceMinutesRemaining: addOnVoiceMinutes,
      activeCount: validAddOns.length
    },
    badge,
    agentBadge
  };
}

function checkQuota(entitlements, capability, usage = {}) {
  if (!entitlements || entitlements.isUnlimited) {
    return { allowed: true, unlimited: true, useFallbackLane: false, consumeAddon: null };
  }

  const limits = entitlements.limits || {};
  const addOns = entitlements.addOns || { imagesRemaining: 0, voiceMinutesRemaining: 0 };

  if (capability === 'chat') {
    const used5h = Number(usage.chats5h || 0);
    const usedDay = Number(usage.chatsDay || 0);
    const cap5h = limits.chatsPer5Hours;
    const capDay = limits.chatsPerDay;
    const hit5h = cap5h !== null && used5h >= cap5h;
    const hitDay = capDay !== null && usedDay >= capDay;

    if (hit5h || hitDay) {
      if (entitlements.allowFallbackChatAfterCap) {
        return {
          allowed: true,
          useFallbackLane: true,
          reason: hit5h ? 'CHATS_5H_CAP_FALLBACK' : 'CHATS_DAY_CAP_FALLBACK',
          used: hit5h ? used5h : usedDay,
          limit: hit5h ? cap5h : capDay,
          consumeAddon: null
        };
      }
      return {
        allowed: false,
        reason: 'CHAT_QUOTA_EXCEEDED',
        used: hit5h ? used5h : usedDay,
        limit: hit5h ? cap5h : capDay,
        consumeAddon: null
      };
    }
    return { allowed: true, useFallbackLane: false, consumeAddon: null };
  }

  if (capability === 'dual_analysis') {
    const used = Number(usage.dualAnalysisDay || 0);
    const cap = limits.dualAnalysisPerDay;
    if (cap !== null && used >= cap) {
      return { allowed: false, reason: 'DUAL_ANALYSIS_QUOTA_EXCEEDED', used, limit: cap, consumeAddon: null };
    }
    return { allowed: true, useFallbackLane: false, consumeAddon: null };
  }

  if (capability === 'spici_reply') {
    const used = Number(usage.spiciRepliesDay || 0);
    const cap = limits.spiciCommentRepliesPerDay;
    if (cap !== null && used >= cap) {
      return { allowed: false, reason: 'SPICI_REPLY_QUOTA_EXCEEDED', used, limit: cap, consumeAddon: null };
    }
    return { allowed: true, useFallbackLane: false, consumeAddon: null };
  }

  if (capability === 'voice') {
    const used = Number(usage.voiceMinutesDay || 0);
    const cap = limits.voiceMinutesPerDay;
    if (cap !== null && used >= cap) {
      if (Number(addOns.voiceMinutesRemaining || 0) > 0) {
        return { allowed: true, useFallbackLane: false, consumeAddon: 'voice' };
      }
      return { allowed: false, reason: 'VOICE_QUOTA_EXCEEDED', used, limit: cap, consumeAddon: null };
    }
    return { allowed: true, useFallbackLane: false, consumeAddon: null };
  }

  if (capability === 'image') {
    const used = Number(usage.imagesMonth || 0);
    const cap = limits.imagesPerMonth;
    if (cap !== null && used >= cap) {
      if (Number(addOns.imagesRemaining || 0) > 0) {
        return { allowed: true, useFallbackLane: false, consumeAddon: 'image' };
      }
      return { allowed: false, reason: 'IMAGE_QUOTA_EXCEEDED', used, limit: cap, consumeAddon: null };
    }
    return { allowed: true, useFallbackLane: false, consumeAddon: null };
  }

  return { allowed: true, useFallbackLane: false, consumeAddon: null };
}

function selectRoute(entitlements, { useFallbackLane = false, orgConsentsNonZdr = false } = {}) {
  const laneName = useFallbackLane
    ? (entitlements?.fallbackLaneAfterCap || 'fastest')
    : (entitlements?.routingLane || 'fastest');

  const lane = config.routingLanes[laneName] || config.routingLanes.fastest;
  const filterCandidates = (laneObj) => {
    const list = Array.isArray(laneObj?.candidates) ? laneObj.candidates : [];
    return list.filter((c) => {
      if (c.enabledByEnv && String(process.env[c.enabledByEnv] || '').toLowerCase() !== 'true') {
        return false;
      }
      if (c.provider === 'ollama' && !String(process.env.OLLAMA_BASE_URL || '').trim()) {
        return false;
      }
      if (c.allowOnlyWhenOrgConsents && !orgConsentsNonZdr) {
        return false;
      }
      return true;
    });
  };

  let candidates = filterCandidates(lane);
  let resolvedLaneName = laneName;
  let resolvedLane = lane;
  let zdrBlocked = false;
  let zdrMessage = '';

  if (!candidates.length && lane.zeroDataRetentionRequired) {
    zdrBlocked = true;
    zdrMessage = 'Zero-Data-Retention (ZDR) routing is required for Business, but no ZDR endpoint (ENABLE_BUSINESS_ZDR_API, ENABLE_GEMINI_PAID_TIER, or OLLAMA_BASE_URL) is enabled and org non-ZDR consent is not granted.';
  } else if (!candidates.length && laneName !== 'fastest') {
    const fallbackLane = config.routingLanes.fastest;
    candidates = filterCandidates(fallbackLane);
    resolvedLaneName = 'fastest';
    resolvedLane = fallbackLane;
  }

  return {
    lane: resolvedLaneName,
    priority: resolvedLane.priority || 1,
    maxRetries: resolvedLane.maxRetries ?? 2,
    backoffBaseMs: resolvedLane.backoffBaseMs ?? 400,
    respectRetryAfter: resolvedLane.respectRetryAfter !== false,
    zeroDataRetentionRequired: Boolean(resolvedLane.zeroDataRetentionRequired),
    zdrBlocked,
    zdrMessage,
    candidates
  };
}

function requireFeature(featureKey) {
  return (req, res, next) => {
    const ent = req.entitlements || getEffectiveEntitlements(req.freshUser || req.currentUser, req.activeAddOns);
    if (ent.isUnlimited || (ent.features && ent.features[featureKey])) {
      return next();
    }
    return res.status(403).json({
      success: false,
      error: 'PLAN_UPGRADE_REQUIRED',
      feature: featureKey,
      currentPlan: ent.plan
    });
  };
}

// ── Backward-compatible helpers for existing callers/tests ───────────────────
function buildLegacyQuotas(plan) {
  const l = plan.limits || {};
  return {
    dailyMessages: l.chatsPerDay ?? 1000,
    dailyFileUploads: plan.id === 'free' ? 2 : plan.id === 'plus' ? 12 : plan.id === 'pro' ? 50 : 100,
    maxFileSizeMb: plan.id === 'free' ? 5 : plan.id === 'plus' ? 15 : 50,
    dailyVoiceMins: l.voiceMinutesPerDay ?? 60,
    monthlyVoiceMins: (l.voiceMinutesPerDay ?? 60) * 30,
    rateLimitPerMin: plan.id === 'free' ? 6 : 30,
    textRequestsPerMonth: (l.chatsPerDay ?? 1000) * 30,
    voiceMinutesPerMonth: (l.voiceMinutesPerDay ?? 60) * 30,
    documentUploadsPerMonth: (plan.id === 'free' ? 2 : plan.id === 'plus' ? 12 : plan.id === 'pro' ? 50 : 100) * 30
  };
}

function getPlanById(planId) {
  const id = normalizePlanId(planId);
  const p = config.plans[id];
  const effectivePrice = getPlanPriceInr(id, 'monthly');
  return {
    ...p,
    effectivePriceInr: effectivePrice,
    billingLabel: p.id === 'business'
      ? `₹${effectivePrice} / user / month`
      : `₹${effectivePrice} / month`,
    effectiveMonthlyInr: effectivePrice,
    durationDays: config.billing?.cycleDays || 30,
    quotas: buildLegacyQuotas(p)
  };
}

function listPublicPlans() {
  return config.planOrder.map((id) => getPlanById(id));
}

function listPublicAddOnPacks() {
  return Object.values(config.addOnPacks || {}).map((pack) => ({ ...pack }));
}

function getPublicPlansPayload() {
  return {
    version: config.version,
    currency: config.currency,
    billing: config.billing,
    plans: listPublicPlans(),
    addOnPacks: listPublicAddOnPacks(),
    mediaRouting: config.mediaRouting,
    merchant: getMerchantConfig(),
    refundPolicy: REFUND_POLICY
  };
}

function getAdminEmails() {
  return String(process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

function isFounderUser(user) {
  if (!user) return false;
  const email = String(user.email || '').trim().toLowerCase();
  const role = String(user.role || '').trim().toLowerCase();
  return getOwnerOverrideEmails().includes(email) || role === 'admin' || role === 'founder' || role === 'owner';
}

function isAdminUser(user) {
  if (!user) return false;
  if (isFounderUser(user)) return true;
  const adminEmails = getAdminEmails();
  const userEmail = String(user.email || '').trim().toLowerCase();
  if (adminEmails.length > 0) {
    return Boolean(userEmail && adminEmails.includes(userEmail));
  }
  return ['admin', 'founder', 'owner'].includes(user.role) || user.uuid === 'shiva_spici';
}

module.exports = {
  config,
  PLANS: listPublicPlans(),
  REFUND_POLICY,
  getMerchantConfig,
  buildUpiIntentUrl,
  normalizePlanId,
  getOwnerOverrideEmails,
  isOwnerUser,
  getPlanPriceInr,
  getExpectedPaymentAmountInr,
  getEffectiveEntitlements,
  checkQuota,
  selectRoute,
  requireFeature,
  getPlanById,
  listPublicPlans,
  listPublicAddOnPacks,
  getPublicPlansPayload,
  getAdminEmails,
  isFounderUser,
  isAdminUser
};
