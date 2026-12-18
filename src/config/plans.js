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
    badge: 'Free Tier',
    priceInr: 0,
    annualPriceInr: 0,
    billingLabel: '₹0 / month',
    annualBillingLabel: '₹0 / year',
    effectiveMonthlyInr: 0,
    durationDays: 30,
    description: 'Explore Today\'s Live Feed, fast AI messages, and Voice Mode.',
    benefits: [
      '25 AI messages / day (Fast model)',
      '2 document or image uploads / day (up to 5MB)',
      '5 mins / day Voice Mode (30 mins / month)',
      'Today\'s Live Feed & Q&A'
    ],
    quotas: {
      dailyMessages: 25,
      dailyFileUploads: 2,
      maxFileSizeMb: 5,
      dailyVoiceMins: 5,
      monthlyVoiceMins: 30,
      rateLimitPerMin: 6,
      textRequestsPerMonth: 750,
      voiceMinutesPerMonth: 30,
      documentUploadsPerMonth: 60
    }
  },
  {
    id: 'plus',
    name: 'Plus',
    badge: 'Most Popular',
    priceInr: 199,
    annualPriceInr: 1999,
    billingLabel: '₹199 / month',
    annualBillingLabel: '₹1,999 / year',
    annualSaveBadge: '2 months free',
    effectiveMonthlyInr: 199,
    durationDays: 30,
    description: 'Daily Smart Dual-Analysis, PDF & image uploads, and 2 hours of Voice Mode.',
    benefits: [
      '200 messages / day + 40 Smart Dual-Analysis / day',
      '12 PDF & image uploads / day (up to 15MB)',
      '120 mins / month Voice Mode (Telugu, Hindi, English & Indian languages)',
      'Saved Chat History, Voice Transcript PDF & Ad-free'
    ],
    quotas: {
      dailyMessages: 200,
      dailySmartMessages: 40,
      dailyFileUploads: 12,
      maxFileSizeMb: 15,
      monthlyVoiceMins: 120,
      textRequestsPerMonth: 6000,
      voiceMinutesPerMonth: 120,
      documentUploadsPerMonth: 360
    }
  },
  {
    id: 'pro',
    name: 'Pro',
    badge: 'Best Value',
    priceInr: 499,
    annualPriceInr: 4999,
    billingLabel: '₹499 / month',
    annualBillingLabel: '₹4,999 / year',
    annualSaveBadge: '2 months free',
    effectiveMonthlyInr: 499,
    durationDays: 30,
    description: 'High-speed priority & smart models, large uploads, and 5 hours of Voice Mode.',
    benefits: [
      '500+ priority messages / day (Smart & Dual-Analysis)',
      '50 large PDF & media uploads / day (up to 50MB)',
      '300 mins / month Real-Time Voice Mode',
      'Early access to new features & Founding Pro badge'
    ],
    quotas: {
      dailyMessages: 500,
      dailyFileUploads: 50,
      maxFileSizeMb: 50,
      monthlyVoiceMins: 300,
      textRequestsPerMonth: 15000,
      voiceMinutesPerMonth: 300,
      documentUploadsPerMonth: 1500
    }
  },
  {
    id: 'weekly',
    name: 'Student Weekly Pass',
    badge: '7-Day Pass',
    priceInr: 49,
    annualPriceInr: 49,
    billingLabel: '₹49 / 7 days',
    annualBillingLabel: '₹49 / 7 days',
    effectiveMonthlyInr: 49,
    durationDays: 7,
    description: 'Same Plus benefits valid for 7 days—great for exams/projects via instant BharatPe UPI QR.',
    benefits: [
      '200 messages / day + 40 Smart Dual-Analysis / day',
      '12 PDF & image uploads / day (up to 15MB)',
      '120 mins Voice Mode (valid 7 days)',
      'Saved Chat History, Voice Transcript PDF & Ad-free'
    ],
    quotas: {
      dailyMessages: 200,
      dailySmartMessages: 40,
      dailyFileUploads: 12,
      maxFileSizeMb: 15,
      monthlyVoiceMins: 120,
      textRequestsPerMonth: 1400,
      voiceMinutesPerMonth: 120,
      documentUploadsPerMonth: 84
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
  business_pilot: 'pro'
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
