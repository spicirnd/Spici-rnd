/**
 * Centralized India-Market Plans, Monthly Quotas, Refund Policy & BharatPe Merchant UPI Config
 * Never hardcode prices or UPI details across UI/routes — always import from this module.
 */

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

const PLANS = [
  {
    id: 'free',
    name: 'Free',
    badge: '',
    priceInr: 0,
    billingLabel: '₹0 / month',
    effectiveMonthlyInr: 0,
    durationDays: 30,
    description: 'Explore Spirituality & Science every day',
    benefits: [
      'Standard Spici AI chats',
      'Today-Only Live Feed & Q&A',
      '@spici comment replies',
      'Basic Voice Mode'
    ],
    quotas: {
      dailyMessages: 15,
      dailyFileUploads: 2,
      maxFileSizeMb: 5,
      dailyVoiceMins: 5,
      monthlyVoiceMins: 30,
      rateLimitPerMin: 6,
      textRequestsPerMonth: 450,
      voiceMinutesPerMonth: 30,
      documentUploadsPerMonth: 60
    }
  },
  {
    id: 'plus',
    name: 'Plus',
    badge: 'POPULAR',
    priceInr: 99,
    billingLabel: '₹99 / month',
    effectiveMonthlyInr: 99,
    durationDays: 30,
    description: 'More access to Spici AI & Voice',
    benefits: [
      'Everything in Free',
      'Unlimited everyday chats*',
      'Full Dual-Analysis (Ancient Library + Science)',
      'Multilingual Voice Mode (Telugu, Hindi, English+)',
      'AI image generation',
      'Faster responses'
    ],
    quotas: {
      dailyMessages: 100,
      dailyFileUploads: 12,
      maxFileSizeMb: 15,
      monthlyVoiceMins: 120,
      textRequestsPerMonth: 3000,
      voiceMinutesPerMonth: 120,
      documentUploadsPerMonth: 360
    }
  },
  {
    id: 'pro',
    name: 'Pro',
    badge: '',
    priceInr: 299,
    billingLabel: '₹299 / month',
    effectiveMonthlyInr: 299,
    durationDays: 30,
    description: 'Maximum intelligence & priority access',
    benefits: [
      'Everything in Plus',
      'Maximum chat & Voice Mode limits',
      'Deeper Personal Intelligence memory',
      'Priority routing to top models',
      'Early access to new features',
      'Pro profile badge'
    ],
    quotas: {
      dailyMessages: 300,
      dailyFileUploads: 50,
      maxFileSizeMb: 50,
      monthlyVoiceMins: 300,
      textRequestsPerMonth: 9000,
      voiceMinutesPerMonth: 300,
      documentUploadsPerMonth: 1500
    }
  },
  {
    id: 'business',
    name: 'Business',
    badge: '',
    priceInr: 499,
    billingLabel: '₹499 / user / month',
    effectiveMonthlyInr: 499,
    durationDays: 30,
    description: 'For teams, colleges & research groups',
    benefits: [
      'Everything in Pro',
      'Higher team usage limits',
      'Verified Organization badge on Feed & Q&A',
      'Priority support & custom onboarding'
    ],
    quotas: {
      dailyMessages: 500,
      dailyFileUploads: 100,
      maxFileSizeMb: 50,
      monthlyVoiceMins: 600,
      textRequestsPerMonth: 15000,
      voiceMinutesPerMonth: 600,
      documentUploadsPerMonth: 3000
    }
  }
];

const PLAN_MAP = new Map(PLANS.map((p) => [p.id, p]));

const REFUND_POLICY = {
  title: 'Spici R&D Zero-Fee UPI Billing & Refund Policy',
  summary: 'Payments via BharatPe UPI incur ₹0 gateway fees. Plans activate after 12-digit UTR verification. Duplicate or erroneous UPI transfers are eligible for a full manual UPI refund within 5-7 business days upon verification.',
  points: [
    'All plan prices are in INR (₹) with zero hidden gateway surcharges.',
    'Paid plans activate only after admin verification of your 12-digit UTR.',
    'Duplicate payments or unactivated orders are refunded 100% via UPI within 5-7 business days.',
    'Cancelling a plan stops future renewal; active remaining days stay usable unless you choose immediate downgrade to Free.'
  ]
};

const LEGACY_PLAN_ALIASES = {
  starter: 'plus',
  annual_intro: 'plus',
  business_pilot: 'business'
};

function getPlanById(planId) {
  const raw = String(planId || 'free').trim().toLowerCase();
  const key = LEGACY_PLAN_ALIASES[raw] || raw;
  return PLAN_MAP.get(key) || PLAN_MAP.get('free');
}

function listPublicPlans() {
  return PLANS.map((p) => ({ ...p, quotas: { ...p.quotas } }));
}

function getAdminEmails() {
  return String(process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

function isFounderUser(user) {
  if (!user) return false;
  const uname = String(user.username || '').trim().toLowerCase();
  const email = String(user.email || '').trim().toLowerCase();
  const role = String(user.role || '').trim().toLowerCase();
  return uname === 'spici_founder' || email === 'spicirnd@gmail.com' || role === 'admin';
}

function isAdminUser(user) {
  if (!user) return false;
  if (isFounderUser(user)) return true;
  const adminEmails = getAdminEmails();
  const userEmail = String(user.email || '').trim().toLowerCase();
  if (adminEmails.length > 0) {
    return Boolean(userEmail && adminEmails.includes(userEmail));
  }
  return ['admin', 'founder'].includes(user.role) || user.uuid === 'shiva_spici';
}

module.exports = {
  PLANS,
  REFUND_POLICY,
  getMerchantConfig,
  buildUpiIntentUrl,
  getPlanById,
  listPublicPlans,
  getAdminEmails,
  isFounderUser,
  isAdminUser
};
