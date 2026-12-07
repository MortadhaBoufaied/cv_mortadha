'use strict';

function createRateLimiter({ windowMs = 15 * 60 * 1000, max = 10, maxEntries = 5000 } = {}) {
  const buckets = new Map();
  return function check(key) {
    const now = Date.now();
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    if (buckets.size > maxEntries) {
      for (const [storedKey, value] of buckets) if (value.resetAt <= now) buckets.delete(storedKey);
      while (buckets.size > maxEntries) buckets.delete(buckets.keys().next().value);
    }
    return {
      allowed: bucket.count <= max,
      remaining: Math.max(0, max - bucket.count),
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))
    };
  };
}

module.exports = { createRateLimiter };
