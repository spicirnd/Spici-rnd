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
    billingLabel: '₹0 / month',
    effectiveMonthlyInr: 0,
    durationDays: 30,
    description: 'Explore Spici AI, Today-Only Feed, and core Knowledge Vault.',
    quotas: {
      textRequestsPerMonth: 40,
      voiceMinutesPerMonth: 5,
      documentUploadsPerMonth: 3
    }
  },
  {
    id: 'starter',
    name: 'Starter',
    badge: 'Popular',
    priceInr: 49,
    billingLabel: '₹49 / month',
    effectiveMonthlyInr: 49,
    durationDays: 30,
    description: 'Daily reflections, voice sessions, and private document Q&A.',
    quotas: {
      textRequestsPerMonth: 300,
      voiceMinutesPerMonth: 30,
      documentUploadsPerMonth: 15
    }
  },
  {
    id: 'pro',
    name: 'Pro',
    badge: 'Best Value',
    priceInr: 149,
    billingLabel: '₹149 / month',
    effectiveMonthlyInr: 149,
    durationDays: 30,
    description: 'Deep Ancient + Modern Science evidence comparisons & multi-doc RAG.',
    quotas: {
      textRequestsPerMonth: 1200,
      voiceMinutesPerMonth: 120,
      documentUploadsPerMonth: 60
    }
  },
  {
    id: 'annual_intro',
    name: 'Annual Intro',
    badge: 'Save 44%',
    priceInr: 999,
    billingLabel: '₹999 / year (~₹83/mo)',
    effectiveMonthlyInr: 83,
    durationDays: 365,
    description: 'Full-year research & contemplative intelligence access.',
    quotas: {
      textRequestsPerMonth: 1500,
      voiceMinutesPerMonth: 150,
      documentUploadsPerMonth: 75
    }
  },
  {
    id: 'business_pilot',
    name: 'Business Founding Pilot',
    badge: 'Founding Pilot',
    priceInr: 1499,
    billingLabel: '₹1,499 / 30 days',
    effectiveMonthlyInr: 1499,
    durationDays: 30,
    description: 'High-volume team & R&D workspace pilot with priority verification.',
    quotas: {
      textRequestsPerMonth: 5000,
      voiceMinutesPerMonth: 300,
      documentUploadsPerMonth: 250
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

function getPlanById(planId) {
  const key = String(planId || 'free').trim().toLowerCase();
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

function isAdminUser(user) {
  if (!user) return false;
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
  isAdminUser
};
