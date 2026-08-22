import { z } from 'zod';

const days = z.number().int().min(1).max(365);

export const settingsResponse = z.object({
  societyName: z.string(),
  timezone: z.string(),
  overdueDaysHigh: z.number(),
  overdueDaysMedium: z.number(),
  overdueDaysLow: z.number(),
  recurrenceWindowDays: z.number(),
  updatedAt: z.date(),
});

export const updateSettingsBody = z
  .object({
    societyName: z.string().trim().min(2).max(120).optional(),
    timezone: z.string().trim().min(3).max(64).optional(),
    overdueDaysHigh: days.optional(),
    overdueDaysMedium: days.optional(),
    overdueDaysLow: days.optional(),
    recurrenceWindowDays: days.optional(),
  })
  .refine((body) => Object.keys(body).length > 0, { message: 'Provide at least one field' });

export type UpdateSettingsInput = z.infer<typeof updateSettingsBody>;
