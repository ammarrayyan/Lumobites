import { supabaseAdmin } from '@/lib/supabase';
import Stripe from 'stripe';

export type AiFeatureKey =
  | 'ingredient_scanner'
  | 'vision_scanner'
  | 'pet_twin'
  | 'pet_search'
  | 'sitter_search'
  | 'adoption_matcher';

export const SHARED_MONTHLY_GLOBAL_CAP = 100; // USD total per month across all 6 features combined

export const AI_LIMIT_CONFIG: Record<AiFeatureKey, {
  estimatedCostPerCall: number; // in USD (based on claude-sonnet-5-5: $2/MTok in, $10/MTok out)
}> = {
  ingredient_scanner: { estimatedCostPerCall: 0.002 },
  vision_scanner:     { estimatedCostPerCall: 0.007 },
  pet_twin:           { estimatedCostPerCall: 0.007 },
  pet_search:         { estimatedCostPerCall: 0.003 },
  sitter_search:      { estimatedCostPerCall: 0.002 },
  adoption_matcher:   { estimatedCostPerCall: 0.002 },
};

const UNLIMITED_EMAILS = [
  'ammar-rayyan@hotmail.com',
  'premierpetnutritionllc@gmail.com',
];

const stripeSecretKey = process.env.STRIPE_SECRET_KEY;

async function getStripeSubscriptionStatus(email: string, subId?: string | null): Promise<{ cancelAtPeriodEnd: boolean; endDateStr: string }> {
  if (!stripeSecretKey) return { cancelAtPeriodEnd: false, endDateStr: '' };
  try {
    const stripe = new Stripe(stripeSecretKey);
    let sub: Stripe.Subscription | null = null;

    if (subId) {
      try {
        sub = await stripe.subscriptions.retrieve(subId);
      } catch {}
    }

    if (!sub) {
      const customers = await stripe.customers.list({ email: email.toLowerCase().trim(), limit: 1 });
      if (customers.data && customers.data.length > 0) {
        const subs = await stripe.subscriptions.list({ customer: customers.data[0].id, limit: 5 });
        sub = subs.data.find(s => s.status === 'active' || s.status === 'trialing') || null;
      }
    }

    if (sub && sub.cancel_at_period_end) {
      let rawPeriodEnd: number | undefined = sub.current_period_end;
      if (!rawPeriodEnd && sub.items?.data?.[0]) {
        rawPeriodEnd = (sub.items.data[0] as any).current_period_end;
      }
      let endDateStr = '';
      if (rawPeriodEnd) {
        endDateStr = new Date(rawPeriodEnd * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      }
      return { cancelAtPeriodEnd: true, endDateStr };
    }
  } catch (err) {
    console.error('[getStripeSubscriptionStatus] Error:', err);
  }
  return { cancelAtPeriodEnd: false, endDateStr: '' };
}

export function normalizeEmail(email?: string | null): string {
  if (!email) return '';
  const clean = email.trim().toLowerCase();
  const atIndex = clean.indexOf('@');
  if (atIndex === -1) return clean;
  
  let user = clean.substring(0, atIndex);
  const domain = clean.substring(atIndex + 1);
  
  // Strip +tags (e.g. user+tag@gmail.com -> user@gmail.com)
  const plusIndex = user.indexOf('+');
  if (plusIndex !== -1) {
    user = user.substring(0, plusIndex);
  }
  
  return `${user}@${domain}`;
}

export interface ProStatusDetails {
  isPro: boolean;
  proSource: 'unlimited' | 'partner_vet' | 'partner_daycare' | 'partner_shelter' | 'ai_member' | 'none';
  rawSubscriptionStatus: 'active' | 'trialing' | 'past_due' | 'canceled' | 'none';
  billingHealthLabel: string;
}

export async function getUserProStatusDetails(email?: string | null): Promise<ProStatusDetails> {
  if (!email) return { isPro: false, proSource: 'none', rawSubscriptionStatus: 'none', billingHealthLabel: 'N/A' };
  const cleanEmail = email.trim().toLowerCase();
  const baseEmail = normalizeEmail(email);

  // 1. Unlimited Admin
  if (UNLIMITED_EMAILS.includes(cleanEmail) || UNLIMITED_EMAILS.includes(baseEmail)) {
    return { isPro: true, proSource: 'unlimited', rawSubscriptionStatus: 'active', billingHealthLabel: 'Unlimited Admin' };
  }

  // 1b. Apple Reviewer Account (Standard Pro limits: 5/day + global monthly cap, no admin privileges)
  if (cleanEmail === 'reviewer@lumobites.net') {
    return { isPro: true, proSource: 'ai_member', rawSubscriptionStatus: 'active', billingHealthLabel: 'Active Member ($4.99/mo)' };
  }

  const now = new Date();
  const nowIso = now.toISOString();

  const getTrialDays = (trialEnd?: string | null) => {
    if (!trialEnd) return 0;
    const diff = new Date(trialEnd).getTime() - now.getTime();
    return Math.max(0, Math.floor(diff / (1000 * 60 * 60 * 24)));
  };

  // 2. Partner Subscriptions (Vet Boarding $40/mo, Daycare $30/mo, Shelter $30/mo)
  // Check exact email first, fallback to baseEmail
  let { data: vet } = await supabaseAdmin.from('vet_clinics').select('status, subscription_status, trial_end, stripe_subscription_id').eq('email', cleanEmail);
  if ((!vet || vet.length === 0) && baseEmail !== cleanEmail) {
    const { data: vetFallback } = await supabaseAdmin.from('vet_clinics').select('status, subscription_status, trial_end, stripe_subscription_id').eq('email', baseEmail);
    if (vetFallback && vetFallback.length > 0) vet = vetFallback;
  }
  if (vet && vet.length > 0) {
    const v = vet[0];
    const appStatus = v.status || 'pending';
    const subStatus = v.subscription_status || 'trialing';

    if (subStatus === 'past_due') {
      return { isPro: false, proSource: 'partner_vet', rawSubscriptionStatus: 'past_due', billingHealthLabel: '⚠️ Past Due Vet Partner (Card Declined)' };
    }
    if (subStatus === 'canceled') {
      return { isPro: false, proSource: 'partner_vet', rawSubscriptionStatus: 'canceled', billingHealthLabel: 'Canceled Vet Partner ($40/mo)' };
    }

    if (appStatus === 'approved' || subStatus === 'active' || subStatus === 'trialing') {
      if (subStatus === 'active') {
        const { cancelAtPeriodEnd, endDateStr } = await getStripeSubscriptionStatus(cleanEmail, v.stripe_subscription_id);
        if (cancelAtPeriodEnd) {
          return {
            isPro: true,
            proSource: 'partner_vet',
            rawSubscriptionStatus: 'active',
            billingHealthLabel: endDateStr ? `Canceling Vet Partner (access until ${endDateStr})` : 'Canceling Vet Partner ($40/mo)'
          };
        }
        return { isPro: true, proSource: 'partner_vet', rawSubscriptionStatus: 'active', billingHealthLabel: 'Active Vet Partner ($40/mo)' };
      }
      const days = v.trial_end && v.trial_end > nowIso ? getTrialDays(v.trial_end) : 30;
      return { isPro: true, proSource: 'partner_vet', rawSubscriptionStatus: 'trialing', billingHealthLabel: `Trialing Vet Partner (${days}d left)` };
    }
  }

  let { data: daycare } = await supabaseAdmin.from('pet_daycares').select('status, subscription_status, trial_end, stripe_subscription_id').eq('email', cleanEmail);
  if ((!daycare || daycare.length === 0) && baseEmail !== cleanEmail) {
    const { data: daycareFallback } = await supabaseAdmin.from('pet_daycares').select('status, subscription_status, trial_end, stripe_subscription_id').eq('email', baseEmail);
    if (daycareFallback && daycareFallback.length > 0) daycare = daycareFallback;
  }
  if (daycare && daycare.length > 0) {
    const d = daycare[0];
    const appStatus = d.status || 'pending';
    const subStatus = d.subscription_status || 'trialing';

    if (subStatus === 'past_due') {
      return { isPro: false, proSource: 'partner_daycare', rawSubscriptionStatus: 'past_due', billingHealthLabel: '⚠️ Past Due Daycare Partner (Card Declined)' };
    }
    if (subStatus === 'canceled') {
      return { isPro: false, proSource: 'partner_daycare', rawSubscriptionStatus: 'canceled', billingHealthLabel: 'Canceled Daycare Partner ($30/mo)' };
    }

    if (appStatus === 'approved' || subStatus === 'active' || subStatus === 'trialing') {
      if (subStatus === 'active') {
        const { cancelAtPeriodEnd, endDateStr } = await getStripeSubscriptionStatus(cleanEmail, d.stripe_subscription_id);
        if (cancelAtPeriodEnd) {
          return {
            isPro: true,
            proSource: 'partner_daycare',
            rawSubscriptionStatus: 'active',
            billingHealthLabel: endDateStr ? `Canceling Daycare Partner (access until ${endDateStr})` : 'Canceling Daycare Partner ($30/mo)'
          };
        }
        return { isPro: true, proSource: 'partner_daycare', rawSubscriptionStatus: 'active', billingHealthLabel: 'Active Daycare Partner ($30/mo)' };
      }
      const days = d.trial_end && d.trial_end > nowIso ? getTrialDays(d.trial_end) : 30;
      return { isPro: true, proSource: 'partner_daycare', rawSubscriptionStatus: 'trialing', billingHealthLabel: `Trialing Daycare Partner (${days}d left)` };
    }
  }

  let { data: shelter } = await supabaseAdmin.from('shelters').select('status, subscription_status, trial_end, stripe_subscription_id').eq('email', cleanEmail);
  if ((!shelter || shelter.length === 0) && baseEmail !== cleanEmail) {
    const { data: shelterFallback } = await supabaseAdmin.from('shelters').select('status, subscription_status, trial_end, stripe_subscription_id').eq('email', baseEmail);
    if (shelterFallback && shelterFallback.length > 0) shelter = shelterFallback;
  }
  if (shelter && shelter.length > 0) {
    const s = shelter[0];
    const appStatus = s.status || 'pending';
    const subStatus = s.subscription_status || 'trialing';

    if (subStatus === 'past_due') {
      return { isPro: false, proSource: 'partner_shelter', rawSubscriptionStatus: 'past_due', billingHealthLabel: '⚠️ Past Due Shelter Partner (Card Declined)' };
    }
    if (subStatus === 'canceled') {
      return { isPro: false, proSource: 'partner_shelter', rawSubscriptionStatus: 'canceled', billingHealthLabel: 'Canceled Shelter Partner ($30/mo)' };
    }

    if (appStatus === 'approved' || subStatus === 'active' || subStatus === 'trialing') {
      if (subStatus === 'active') {
        const { cancelAtPeriodEnd, endDateStr } = await getStripeSubscriptionStatus(cleanEmail, s.stripe_subscription_id);
        if (cancelAtPeriodEnd) {
          return {
            isPro: true,
            proSource: 'partner_shelter',
            rawSubscriptionStatus: 'active',
            billingHealthLabel: endDateStr ? `Canceling Shelter Partner (access until ${endDateStr})` : 'Canceling Shelter Partner ($30/mo)'
          };
        }
        return { isPro: true, proSource: 'partner_shelter', rawSubscriptionStatus: 'active', billingHealthLabel: 'Active Shelter Partner ($30/mo)' };
      }
      const days = s.trial_end && s.trial_end > nowIso ? getTrialDays(s.trial_end) : 30;
      return { isPro: true, proSource: 'partner_shelter', rawSubscriptionStatus: 'trialing', billingHealthLabel: `Trialing Shelter Partner (${days}d left)` };
    }
  }

  // 3. Direct AI Membership (emails.is_pro === true AND source in verified Stripe list)
  const PAID_STRIPE_SOURCES = ['stripe_membership', 'stripe', 'stripe-webhook-invoice'];
  let { data: emailData } = await supabaseAdmin.from('emails').select('is_pro, source').eq('email', cleanEmail).maybeSingle();
  if ((!emailData || !emailData.is_pro) && baseEmail !== cleanEmail) {
    const { data: emailFallback } = await supabaseAdmin.from('emails').select('is_pro, source').eq('email', baseEmail).maybeSingle();
    if (emailFallback && emailFallback.is_pro) {
      emailData = emailFallback;
    }
  }
  if (emailData && emailData.is_pro && PAID_STRIPE_SOURCES.includes(emailData.source!)) {
    const { cancelAtPeriodEnd, endDateStr } = await getStripeSubscriptionStatus(cleanEmail);
    if (cancelAtPeriodEnd) {
      return {
        isPro: true,
        proSource: 'ai_member',
        rawSubscriptionStatus: 'active',
        billingHealthLabel: endDateStr ? `Canceling (access until ${endDateStr})` : 'Canceling ($4.99/mo)'
      };
    }
    return { isPro: true, proSource: 'ai_member', rawSubscriptionStatus: 'active', billingHealthLabel: 'Active Member ($4.99/mo)' };
  }

  return { isPro: false, proSource: 'none', rawSubscriptionStatus: 'none', billingHealthLabel: 'N/A' };
}

export async function checkAndTrackAiUsage({
  feature,
  userEmail,
  verifiedEmail,
  request,
}: {
  feature: AiFeatureKey;
  userEmail?: string | null;
  /** Email resolved from a verified session cookie (getVerifiedSessionEmail). Only this
   *  can unlock Pro/unlimited status — userEmail alone is a client-supplied, spoofable claim. */
  verifiedEmail?: string | null;
  request?: Request;
}): Promise<{ allowed: boolean; reason?: string; isUnlimited?: boolean; isPro?: boolean; usageLogId?: string | null }> {
  const normalizedVerifiedEmail = normalizeEmail(verifiedEmail);
  if (!normalizedVerifiedEmail) {
    return {
      allowed: false,
      reason: 'Please sign in to use AI features.',
      isPro: false,
    };
  }

  const proDetails = await getUserProStatusDetails(normalizedVerifiedEmail);

  if (proDetails.proSource === 'unlimited') {
    return { allowed: true, isUnlimited: true, isPro: true };
  }

  const config = AI_LIMIT_CONFIG[feature];
  if (!config) return { allowed: true };

  const userIdentifier = normalizedVerifiedEmail;

  const now = new Date();
  const twentyFourHoursAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();

  let insertedUsageId: string | null = null;

  try {
    if (proDetails.isPro) {
      const { count: userDailyCount, error: userErr } = await supabaseAdmin
        .from('ai_usage_logs')
        .select('*', { count: 'exact', head: true })
        .eq('user_identifier', userIdentifier)
        .gte('created_at', twentyFourHoursAgo);

      if (!userErr && userDailyCount !== null && userDailyCount >= 5) {
        return {
          allowed: false,
          reason: "You've used your 5 Pro AI checks for today. Come back tomorrow for more!",
          isPro: true,
        };
      }
    } else {
      const { count: lifetimeCount, error: lifeErr } = await supabaseAdmin
        .from('ai_usage_logs')
        .select('*', { count: 'exact', head: true })
        .eq('user_identifier', userIdentifier);

      if (!lifeErr && lifetimeCount !== null && lifetimeCount >= 2) {
        return {
          allowed: false,
          reason: "You've used both of your free AI checks. Upgrade to Membership for 5 checks a day!",
          isPro: false,
        };
      }
    }

    const { data: monthLogs, error: globalErr } = await supabaseAdmin
      .from('ai_usage_logs')
      .select('estimated_cost')
      .gte('created_at', startOfMonth);

    if (!globalErr && monthLogs) {
      const totalMonthCost = monthLogs.reduce((sum, log) => sum + (Number(log.estimated_cost) || 0.003), 0);
      if (totalMonthCost >= SHARED_MONTHLY_GLOBAL_CAP) {
        return {
          allowed: false,
          reason: 'This feature is experiencing high demand right now. Please check back soon.',
        };
      }
    }

    const { data: insertedRow, error: insertErr } = await supabaseAdmin
      .from('ai_usage_logs')
      .insert({
        feature,
        user_identifier: userIdentifier,
        estimated_cost: config.estimatedCostPerCall,
        created_at: now.toISOString(),
      })
      .select('id')
      .single();
    if (insertErr) {
      console.error('[AI Limiter] Failed to record usage log:', insertErr);
    } else {
      insertedUsageId = insertedRow?.id ?? null;
    }
  } catch (err) {
    console.error(`[AI Limiter] Error checking usage for ${feature}:`, err);
  }

  return { allowed: true, isPro: proDetails.isPro, usageLogId: insertedUsageId };
}

/**
 * Refunds an ai_usage_logs entry when the upstream AI model call fails or errors,
 * so failed requests do not count against the user's AI allowance.
 */
export async function refundAiUsage(usageLogId?: string | null): Promise<void> {
  if (!usageLogId) return;
  try {
    const { error } = await supabaseAdmin
      .from('ai_usage_logs')
      .delete()
      .eq('id', usageLogId);
    if (error) {
      console.error('[AI Limiter] Failed to refund usage log:', error);
    }
  } catch (err) {
    console.error('[AI Limiter] Exception refunding usage log:', err);
  }
}
