import { RequestHandler } from 'express';
import { SystemSetting } from '../models/index.js';
import { sendError } from './response.js';

/**
 * Admin-controlled visibility switch for the complete 5-Domain Mentoring
 * feature (internally still called "counselling" for backwards compatibility).
 *
 * One JSON-backed SystemSetting row is the single source of truth. When the
 * row is missing the feature is DISABLED: every role fails closed, including
 * a fresh install that has not run bootstrap yet.
 */
export const FIVE_DOMAIN_SETTING_KEY = 'five_domain_mentoring_enabled';
export const FIVE_DOMAIN_DISABLED_MESSAGE =
  '5-Domain Mentoring is currently disabled by Administrator.';

export async function isFiveDomainMentoringEnabled(): Promise<boolean> {
  try {
    const setting = await SystemSetting.findOne({ key: FIVE_DOMAIN_SETTING_KEY });
    return setting ? String(setting.value).toUpperCase() === 'ENABLED' : false;
  } catch {
    // Fail closed: an unreadable setting can never expose the feature.
    return false;
  }
}

/**
 * Backend enforcement for the 5-Domain Mentoring record endpoints.
 *
 * Saturday Meetings deliberately do NOT use this guard: their own meeting
 * routes and their shared evidence helpers stay available independently of
 * this switch. Only the formal 5-domain record API is locked here.
 */
export const requireFiveDomainMentoring: RequestHandler = async (_req, res, next) => {
  if (await isFiveDomainMentoringEnabled()) return next();
  return sendError(res, FIVE_DOMAIN_DISABLED_MESSAGE, 403);
};
