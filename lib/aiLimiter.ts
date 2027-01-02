import { supabaseAdmin } from '@/lib/supabase';
import Stripe from 'stripe';
import {
  checkAndRecordOtpRateLimit,
  rollbackRateLimitAttempt,
} from '@/lib/rateLimit';

export type AiFeatureKey =
  | 'ingredient_scanner'
  | 'vision_scanner'
  | 'pet_twin'
  | 'pet_search'
  | 'sitter_search'
  | 'adoption_matcher'
  | 'map_ai_search'
  | 'event_search';

export const SHARED_MONTHLY_GLOBAL_CAP = 100; // USD total per month across all features combined
export const MAP_AI_SEARCH_FREE_DAILY_LIMIT = 5;
export const MAP_AI_SEARCH_FREE_IP_DAILY_LIMIT = 20;
export const MAP_AI_SEARCH_PRO_DAILY_LIMIT = 15;
export const MAP_AI_SEARCH_FREE_LIMIT_MESSAGE =
  "You've used your 5 free AI map searches for today. Try again tomorrow or upgrade to Membership!";

export const AI_LIMIT_CONFIG: Record<AiFeatureKey, {
  estimatedCostPerCall: number; // in USD (based on claude-sonnet-5-5: $2/MTok in, $10/MTok out)
}> = {
  ingredient_scanner: { estimatedCostPerCall: 0.002 },
  vision_scanner:     { estimatedCostPerCall: 0.007 },
  pet_twin:           { estimatedCostPerCall: 0.007 },
  pet_search:         { estimatedCostPerCall: 0.003 },
  sitter_search:      { estimatedCostPerCall: 0.002 },
  adoption_matcher:   { estimatedCostPerCall: 0.002 },
  map_ai_search:      { estimatedCostPerCall: 0.005 },
  // Web search + reading results; about 10 cents per city refresh (estimate, measure after the Louisville test).
  event_search:       { estimatedCostPerCall: 0.1 },
};

export const EVENT_SEARCH_FREE_DAILY_LIMIT = 5;
export const EVENT_SEARCH_PRO_DAILY_LIMIT = 15;
/** Events get their own monthly budget so city searches can never use up the scanner/AI budget. */
export const EVENT_SEARCH_MONTHLY_CAP = 30; // USD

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
        rawPeriodEnd = (sub.items.data[0] as { current_period_end?: number }).current_period_end;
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

export interface AiLimiterDeps {
  db?: typeof supabaseAdmin;
  getProStatus?: (email?: string | null) => Promise<ProStatusDetails>;
  checkIpRateLimit?: typeof checkAndRecordOtpRateLimit;
  rollbackIpRateLimit?: typeof rollbackRateLimitAttempt;
}

const MAP_IP_ROLLBACK_CONTEXT = new Map<
  string,
  { request: Request; rollbackFn: typeof rollbackRateLimitAttempt }
>();

export async function checkAndTrackAiUsage({
  feature,
  verifiedEmail,
  request,
  deps,
}: {
  feature: AiFeatureKey;
  userEmail?: string | null;
  /** Email resolved from a verified session cookie (getVerifiedSessionEmail). Only this
   *  can unlock Pro/unlimited status — userEmail alone is a client-supplied, spoofable claim. */
  verifiedEmail?: string | null;
  request?: Request;
  deps?: AiLimiterDeps;
}): Promise<{
  allowed: boolean;
  reason?: string;
  isUnlimited?: boolean;
  isPro?: boolean;
  used?: number;
  limit?: number;
  usageLogId?: string | null;
}> {
  const db = deps?.db ?? supabaseAdmin;
  const getProStatusFn = deps?.getProStatus ?? getUserProStatusDetails;
  const checkIpFn = deps?.checkIpRateLimit ?? checkAndRecordOtpRateLimit;
  const rollbackIpFn = deps?.rollbackIpRateLimit ?? rollbackRateLimitAttempt;

  const normalizedVerifiedEmail = normalizeEmail(verifiedEmail);
  if (!normalizedVerifiedEmail) {
    return {
      allowed: false,
      reason: 'Please sign in to use AI features.',
      isPro: false,
    };
  }

  const proDetails = await getProStatusFn(normalizedVerifiedEmail);

  if (proDetails.proSource === 'unlimited') {
    return { allowed: true, isUnlimited: true, isPro: true };
  }

  const config = AI_LIMIT_CONFIG[feature];
  if (!config) return { allowed: true };

  const userIdentifier = normalizedVerifiedEmail;
  const isMapAiSearch = feature === 'map_ai_search';
  const isEventSearch = feature === 'event_search';

  const now = new Date();
  const twentyFourHoursAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();

  let insertedUsageId: string | null = null;
  let recordedIpForMap = false;

  try {
    if (isEventSearch) {
      const { data: eventMonthLogs, error: eventMonthErr } = await db
        .from('ai_usage_logs')
        .select('estimated_cost')
        .eq('feature', 'event_search')
        .gte('created_at', startOfMonth);
      if (!eventMonthErr && eventMonthLogs) {
        const eventMonthCost = eventMonthLogs.reduce((sum, log) => sum + (Number(log.estimated_cost) || 0.1), 0);
        if (eventMonthCost >= EVENT_SEARCH_MONTHLY_CAP) {
          return {
            allowed: false,
            reason: 'Event searches are paused for this month. Saved event lists still show.',
            isPro: proDetails.isPro,
          };
        }
      }
      const { count: eventCount, error: eventErr } = await db
        .from('ai_usage_logs')
        .select('*', { count: 'exact', head: true })
        .eq('user_identifier', userIdentifier)
        .eq('feature', 'event_search')
        .gte('created_at', twentyFourHoursAgo);
      const eventLimit = proDetails.isPro ? EVENT_SEARCH_PRO_DAILY_LIMIT : EVENT_SEARCH_FREE_DAILY_LIMIT;
      if (!eventErr && eventCount !== null && eventCount >= eventLimit) {
        return {
          allowed: false,
          reason: `You've used your ${eventLimit} event searches for today. Try again tomorrow!`,
          isPro: proDetails.isPro,
          used: eventCount,
          limit: eventLimit,
        };
      }
    } else if (isMapAiSearch) {
      if (proDetails.isPro) {
        const { count: proMapCount, error: proMapErr } = await db
          .from('ai_usage_logs')
          .select('*', { count: 'exact', head: true })
          .eq('user_identifier', userIdentifier)
          .eq('feature', 'map_ai_search')
          .gte('created_at', twentyFourHoursAgo);

        if (!proMapErr && proMapCount !== null && proMapCount >= MAP_AI_SEARCH_PRO_DAILY_LIMIT) {
          return {
            allowed: false,
            reason: `You've used your ${MAP_AI_SEARCH_PRO_DAILY_LIMIT} Pro AI map searches for today. Come back tomorrow for more!`,
            isPro: true,
            used: proMapCount,
            limit: MAP_AI_SEARCH_PRO_DAILY_LIMIT,
          };
        }
      } else {
        const { count: freeMapCount, error: freeMapErr } = await db
          .from('ai_usage_logs')
          .select('*', { count: 'exact', head: true })
          .eq('user_identifier', userIdentifier)
          .eq('feature', 'map_ai_search')
          .gte('created_at', twentyFourHoursAgo);

        if (!freeMapErr && freeMapCount !== null && freeMapCount >= MAP_AI_SEARCH_FREE_DAILY_LIMIT) {
          return {
            allowed: false,
            reason: MAP_AI_SEARCH_FREE_LIMIT_MESSAGE,
            isPro: false,
            used: freeMapCount,
            limit: MAP_AI_SEARCH_FREE_DAILY_LIMIT,
          };
        }
      }
    } else if (proDetails.isPro) {
      const { count: userDailyCount, error: userErr } = await db
        .from('ai_usage_logs')
        .select('*', { count: 'exact', head: true })
        .eq('user_identifier', userIdentifier)
        .not('feature', 'in', '(map_ai_search,event_search)')
        .gte('created_at', twentyFourHoursAgo);

      if (!userErr && userDailyCount !== null && userDailyCount >= 5) {
        return {
          allowed: false,
          reason: "You've used your 5 Pro AI checks for today. Come back tomorrow for more!",
          isPro: true,
          used: userDailyCount,
          limit: 5,
        };
      }
    } else {
      const { count: lifetimeCount, error: lifeErr } = await db
        .from('ai_usage_logs')
        .select('*', { count: 'exact', head: true })
        .eq('user_identifier', userIdentifier)
        .not('feature', 'in', '(map_ai_search,event_search)');

      if (!lifeErr && lifetimeCount !== null && lifetimeCount >= 2) {
        return {
          allowed: false,
          reason: "You've used both of your free AI checks. Upgrade to Membership for 5 checks a day!",
          isPro: false,
          used: lifetimeCount,
          limit: 2,
        };
      }
    }

    const { data: monthLogs, error: globalErr } = await db
      .from('ai_usage_logs')
      .select('estimated_cost')
      .gte('created_at', startOfMonth);

    if (!globalErr && monthLogs) {
      const totalMonthCost = monthLogs.reduce((sum, log) => sum + (Number(log.estimated_cost) || 0.003), 0);
      if (totalMonthCost >= SHARED_MONTHLY_GLOBAL_CAP) {
        return {
          allowed: false,
          reason: 'This feature is experiencing high demand right now. Please check back soon.',
          isPro: proDetails.isPro,
        };
      }
    }

    if (isMapAiSearch && !proDetails.isPro && request) {
      const ipLimitRes = await checkIpFn({
        request,
        routeKey: 'map_ai_search',
        maxPerIp: MAP_AI_SEARCH_FREE_IP_DAILY_LIMIT,
        windowMs: 24 * 60 * 60 * 1000,
        recordAttempt: true,
      });
      if (!ipLimitRes.allowed) {
        return {
          allowed: false,
          reason: 'Too many AI map searches from this network today. Try again tomorrow or upgrade to Membership!',
          isPro: false,
          limit: MAP_AI_SEARCH_FREE_IP_DAILY_LIMIT,
        };
      }
      recordedIpForMap = true;
    }

    const { data: insertedRow, error: insertErr } = await db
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
      if (recordedIpForMap && request) {
        await rollbackIpFn({ request, routeKey: 'map_ai_search' });
      }
    } else {
      insertedUsageId = insertedRow?.id ?? null;
      if (insertedUsageId && recordedIpForMap && request) {
        if (MAP_IP_ROLLBACK_CONTEXT.size > 500) {
          const oldestKey = MAP_IP_ROLLBACK_CONTEXT.keys().next().value;
          if (oldestKey) MAP_IP_ROLLBACK_CONTEXT.delete(oldestKey);
        }
        MAP_IP_ROLLBACK_CONTEXT.set(insertedUsageId, {
          request,
          rollbackFn: rollbackIpFn,
        });
      }
    }
  } catch (err) {
    console.error(`[AI Limiter] Error checking usage for ${feature}:`, err);
    if (recordedIpForMap && request) {
      await rollbackIpFn({ request, routeKey: 'map_ai_search' });
    }
  }

  return { allowed: true, isPro: proDetails.isPro, usageLogId: insertedUsageId };
}

/**
 * Refunds an ai_usage_logs entry (and any paired per-IP map search attempt) when the upstream AI model call fails,
 * so failed requests do not count against the user's or IP's AI allowance.
 */
export async function refundAiUsage(
  usageLogId?: string | null,
  deps?: Pick<AiLimiterDeps, 'db'>
): Promise<void> {
  if (!usageLogId) return;
  const db = deps?.db ?? supabaseAdmin;
  const ipCtx = MAP_IP_ROLLBACK_CONTEXT.get(usageLogId);
  if (ipCtx) {
    MAP_IP_ROLLBACK_CONTEXT.delete(usageLogId);
    try {
      await ipCtx.rollbackFn({ request: ipCtx.request, routeKey: 'map_ai_search' });
    } catch (ipErr) {
      console.error('[AI Limiter] Failed to rollback IP rate limit:', ipErr);
    }
  }
  try {
    const { error } = await db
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
