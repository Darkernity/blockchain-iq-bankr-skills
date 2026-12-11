import { z } from 'zod';
import { RESOURCES } from './catalog.mjs';

import { briefSchema, calendarSchema } from './schemas.mjs';

const text = z.string().min(1);
const numberOrNull = z.number().nullable();
const day = z.iso.date();
const metric = z.object({ value: numberOrNull, unit: text, basis: text });
const envelope = data => z.object({ source: text.optional(), data });

// Validate the documented contract and return the original envelope to callers.
export const responseSchemas = {
  [RESOURCES.marketBrief.url]: briefSchema,
  [RESOURCES.economicCalendar.url]: calendarSchema,
  [RESOURCES.macroIndicators.url]: envelope(z.array(z.object({
    seriesId: text, label: text, value: numberOrNull, asOf: day.nullable(),
  }))),
  [RESOURCES.freeSample.url]: envelope(z.object({
    chain: text, asOf: day, transactions: metric, activeAddresses: metric, fees: metric,
  })),
};
