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
    billingLabel: '₹0',
    annualBillingLabel: '₹0',
    effectiveMonthlyInr: 0,
    durationDays: 30,
    description: 'Explore Today\'s Live Feed, @spici AI chats, and standard Voice Mode.',
    benefits: [
      'Today\'s Live Feed & Q&A',
      '15 @spici AI text chats / day',
      '3 Dual-Analysis deep reports / day',
      '10 mins / day standard Voice Mode'
    ],
    quotas: {
      dailyTextChats: 15,
      dailyDualAnalysis: 3,
      dailyStandardVoiceMins: 10,
      monthlyLiveVoiceMins: 0,
      monthlyImages: 0,
      textRequestsPerMonth: 450,
      voiceMinutesPerMonth: 10,
      documentUploadsPerMonth: 5
    }
  },
  {
    id: 'plus',
    name: 'Spici Plus',
    badge: 'Most Popular',
    priceInr: 99,
    annualPriceInr: 899,
    billingLabel: '₹99 / month',
    annualBillingLabel: '₹899 / year',
    annualSaveBadge: 'Save 24%',
    effectiveMonthlyInr: 99,
    durationDays: 30,
    description: 'Daily @spici AI chats, Dual-Analysis reports, Live Voice & AI images.',
    benefits: [
      '150 @spici AI chats / day',
      '20 Dual-Analysis reports / day',
      '60 mins / month Real-Time Live Voice (Telugu, Hindi, English & Indian languages) + unlimited standard voice',
      '15 AI images / month',
      'Saved Voice Transcripts & PDF export',
      'Spici Plus badge'
    ],
    quotas: {
      dailyTextChats: 150,
      dailyDualAnalysis: 20,
      dailyStandardVoiceMins: -1,
      monthlyLiveVoiceMins: 60,
      monthlyImages: 15,
      textRequestsPerMonth: 4500,
      voiceMinutesPerMonth: 60,
      documentUploadsPerMonth: 30
    }
  },
  {
    id: 'pro',
    name: 'Spici Pro',
    badge: 'Best Value',
    priceInr: 249,
    annualPriceInr: 2199,
    billingLabel: '₹249 / month',
    annualBillingLabel: '₹2,199 / year',
    annualSaveBadge: 'Save 26%',
    effectiveMonthlyInr: 249,
    durationDays: 30,
    description: 'Unlimited fair-use @spici AI chats & Dual-Analysis with priority Live Voice.',
    benefits: [
      'Unlimited fair-use @spici AI chats & Dual-Analysis',
      '200 mins / month Real-Time Live Voice (priority speed)',
      '60 AI images / month',
      'Full SPICI_Library verse & citation explorer'
    ],
    quotas: {
      dailyTextChats: -1,
      dailyDualAnalysis: -1,
      dailyStandardVoiceMins: -1,
      monthlyLiveVoiceMins: 200,
      monthlyImages: 60,
      textRequestsPerMonth: -1,
      voiceMinutesPerMonth: 200,
      documentUploadsPerMonth: -1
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
