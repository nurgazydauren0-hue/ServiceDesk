import { createHash } from 'node:crypto';
import { prisma } from './prisma.js';
import { ApiError } from './api-errors.js';

const rateLimitKey = (action, identifier) =>
  createHash('sha256').update(`${action}:${identifier}`).digest('hex');

export async function consumeRateLimit(
  action,
  identifier,
  limit = 15,
  windowMinutes = 15,
) {
  const key = rateLimitKey(action, identifier);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + windowMinutes * 60_000);
  const rows = await prisma.$queryRaw`
    INSERT INTO "AuthRateLimit" ("id", "attempts", "expiresAt") VALUES (${key}, 1, ${expiresAt})
    ON CONFLICT ("id") DO UPDATE SET
      "attempts" = CASE WHEN "AuthRateLimit"."expiresAt" <= ${now} THEN 1 ELSE "AuthRateLimit"."attempts" + 1 END,
      "expiresAt" = CASE WHEN "AuthRateLimit"."expiresAt" <= ${now} THEN ${expiresAt} ELSE "AuthRateLimit"."expiresAt" END
    RETURNING "attempts"`;
  // Expired windows are never read again; clear them now and then so the table stays small.
  if (Math.random() < 0.1)
    await prisma.authRateLimit.deleteMany({ where: { expiresAt: { lt: now } } });
  if (rows[0].attempts > limit)
    throw new ApiError('Слишком много попыток. Повторите через 15 минут.', 429);
}

/** Forget the attempts of an identifier, e.g. after a successful login. */
export async function resetRateLimit(action, identifier) {
  await prisma.authRateLimit.deleteMany({ where: { id: rateLimitKey(action, identifier) } });
}
