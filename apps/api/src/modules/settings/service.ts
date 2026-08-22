import { prisma } from '../../db.js';
import type { Settings } from '../../generated/prisma/client.js';
import { badRequest } from '../../lib/errors.js';
import { getSettings } from '../complaints/sla.js';
import type { UpdateSettingsInput } from './schemas.js';

export { getSettings };

export function toResponse(settings: Settings) {
  return {
    societyName: settings.societyName,
    timezone: settings.timezone,
    overdueDaysHigh: settings.overdueDaysHigh,
    overdueDaysMedium: settings.overdueDaysMedium,
    overdueDaysLow: settings.overdueDaysLow,
    recurrenceWindowDays: settings.recurrenceWindowDays,
    updatedAt: settings.updatedAt,
  };
}

/**
 * Threshold edits deliberately do not touch existing complaints: a complaint keeps
 * the deadline it was given, which is what keeps the SLA history defensible.
 */
export async function updateSettings(input: UpdateSettingsInput): Promise<Settings> {
  const current = await getSettings();
  const merged = { ...current, ...input };

  if (merged.overdueDaysHigh > merged.overdueDaysMedium) {
    throw badRequest('High priority cannot be allowed more days than medium priority', {
      reason: 'THRESHOLDS_OUT_OF_ORDER',
    });
  }
  if (merged.overdueDaysMedium > merged.overdueDaysLow) {
    throw badRequest('Medium priority cannot be allowed more days than low priority', {
      reason: 'THRESHOLDS_OUT_OF_ORDER',
    });
  }

  return prisma.settings.update({ where: { id: 1 }, data: input });
}
