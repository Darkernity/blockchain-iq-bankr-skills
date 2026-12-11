import { z } from 'zod';
import { problem } from './io.mjs';
import { briefSchema } from './schemas.mjs';

const timestamp = z.iso.datetime({ offset: true });
const header = z.object({
  kind: z.literal('biq-brief/v1'),
  origin: z.enum(['catalog_fixture', 'live', 'supplied']),
  fetchedAt: timestamp.nullable(),
  brief: briefSchema,
});

export function instant(value, flag) {
  if (!timestamp.safeParse(value).success || !Number.isFinite(Date.parse(value))) {
    throw problem('INVALID_TIME', 'Give ' + flag + ' an ISO date and time with Z or a numeric UTC offset.');
  }
  return new Date(value).toISOString();
}

export function snapshotOf(brief, origin, fetchedAt = null) {
  if (!briefSchema.safeParse(brief).success) {
    throw problem('INVALID_BRIEF', 'Expected a BIQ brief envelope with data.coins and data.events. Save the --json result.');
  }
  return { kind: 'biq-brief/v1', origin, fetchedAt, brief };
}

export function readSnapshot(input) {
  if (input && Object.hasOwn(input, 'snapshot')) {
    if (!header.safeParse(input.snapshot).success) {
      throw problem('INVALID_SNAPSHOT', 'Use the complete JSON result from risk, including its original snapshot.');
    }
    const { brief, origin, fetchedAt } = input.snapshot;
    return snapshotOf(brief, origin, fetchedAt);
  }
  return snapshotOf(input, 'supplied');
}
