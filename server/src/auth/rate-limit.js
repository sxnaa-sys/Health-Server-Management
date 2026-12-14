import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import { ipKeyGenerator } from 'express-rate-limit';
import { AuthRateCounter } from './models.js';
import { rateScopes } from './policy.js';
import { identifier, loginIdentifier } from './validation.js';
import { sendError } from '../middleware/errors.js';

const windowMs = 15 * 60_000;
const maximumDelay = 5 * 60_000;

export async function incrementRateCounter(
  key,
  limit,
  now,
  collection = AuthRateCounter.collection,
) {
  const resetAt = new Date(now + windowMs);
  const timestamp = new Date(now);
  const windowOpen = { $gt: ['$resetAt', timestamp] };
  const blockActive = {
    $and: [windowOpen, { $gt: ['$count', limit] }],
  };
  const update = [
    {
      $set: {
        resetAt: {
          $cond: [{ $gt: ['$resetAt', timestamp] }, '$resetAt', resetAt],
        },
        count: {
          $cond: [
            windowOpen,
            {
              $cond: [
                { $and: [blockActive, { $gt: ['$blockedUntil', timestamp] }] },
                '$count',
                { $add: ['$count', 1] },
              ],
            },
            1,
          ],
        },
        blockedUntil: {
          $cond: [blockActive, '$blockedUntil', new Date(0)],
        },
      },
    },
    {
      $set: {
        blockedUntil: {
          $cond: [
            {
              $and: [
                { $gt: ['$count', limit] },
                { $lte: ['$blockedUntil', timestamp] },
              ],
            },
            {
              $min: [
                '$resetAt',
                {
                  $add: [
                    timestamp,
                    {
                      $min: [
                        maximumDelay,
                        {
                          $multiply: [
                            1000,
                            {
                              $pow: [
                                2,
                                { $min: [9, { $subtract: ['$count', limit] }] },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
            '$blockedUntil',
          ],
        },
      },
    },
  ];
  const options = { upsert: true, returnDocument: 'after' };
  try {
    return await collection.findOneAndUpdate({ _id: key }, update, options);
  } catch (error) {
    if (error.code !== 11000) throw error;
    return collection.findOneAndUpdate({ _id: key }, update, options);
  }
}

export function createRateLimiter({
  secret,
  clock = Date.now,
  increment = incrementRateCounter,
  accountLimit = 8,
  ipLimit = 45,
}) {
  if (
    !secret ||
    ![accountLimit, ipLimit].every(
      (limit) => Number.isInteger(limit) && limit > 0,
    )
  )
    throw new Error('Invalid rate-limit configuration');
  async function count(scope, dimension, value) {
    if (!rateScopes.includes(scope))
      throw new Error('Invalid rate-limit scope');
    const limit = dimension === 'ip' ? ipLimit : accountLimit;
    const now = clock();
    const key = createHmac('sha256', secret)
      .update(JSON.stringify([scope, dimension, value]))
      .digest('hex');
    const result = await increment(key, limit, now);
    return {
      allowed: result.blockedUntil.getTime() <= now,
      retryAfter: Math.max(
        0,
        Math.ceil((result.blockedUntil.getTime() - now) / 1000),
      ),
    };
  }
  return {
    forBinding: (scope, binding) => count(scope, 'account', binding),
    middleware(
      scope,
      readIdentifier = (req, res) => res.locals.validated?.body?.identifier,
      onRejected,
    ) {
      if (!rateScopes.includes(scope))
        throw new Error('Invalid rate-limit scope');
      return async (req, res, next) => {
        try {
          const ip = req.ip;
          if (!isIP(ip))
            return sendError(
              res,
              503,
              'SERVICE_UNAVAILABLE',
              'Authentication is temporarily unavailable.',
            );
          const ipResult = await count(scope, 'ip', ipKeyGenerator(ip));
          const key = readIdentifier(req, res);
          const contact = identifier.safeParse(key);
          const normalized =
            !contact.success && scope === 'login'
              ? loginIdentifier.safeParse(key)
              : contact;
          const result =
            ipResult.allowed && normalized.success
              ? await count(scope, 'account', normalized.data)
              : ipResult;
          if (!result.allowed) {
            await onRejected?.(req);
            res.set('Retry-After', String(result.retryAfter));
            return sendError(
              res,
              429,
              'RATE_LIMIT_EXCEEDED',
              'Too many attempts. Try again later.',
            );
          }
          next();
        } catch {
          return sendError(
            res,
            503,
            'SERVICE_UNAVAILABLE',
            'Authentication is temporarily unavailable.',
          );
        }
      };
    },
  };
}
