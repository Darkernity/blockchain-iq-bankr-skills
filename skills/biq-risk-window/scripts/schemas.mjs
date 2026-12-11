import { z } from 'zod';

const text = z.string().min(1);
const numberOrNull = z.number().nullable();
const day = z.iso.date();
const timestamp = z.iso.datetime({ offset: true });
const event = z.object({
  date: day,
  time: z.string().length(5).regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/).nullable(),
  title: text,
  importance: z.int().min(1).max(3),
  category: text.optional(),
});
const coin = z.object({
  symbol: text,
  price: numberOrNull,
  change24h: numberOrNull,
  change7d: numberOrNull,
  change30d: numberOrNull,
  marketCapRank: numberOrNull,
});

function envelope(data) {
  return z.object({ source: text.optional(), data });
}

export const briefSchema = envelope(z.object({
  asOf: timestamp.optional(), coins: z.array(coin), events: z.array(event), flags: z.array(text).optional(),
}));
export const calendarSchema = envelope(z.array(event));
