import type { NextFunction, Request, Response } from 'express';

export interface SlidingWindowLimiterOptions {
  name: string;
  windowMs: number;
  maxRequests: number;
  maxTrackedKeys?: number;
  keyExtractor?: (req: Request) => string;
}

/**
 * Bounded in-memory sliding-window rate limiter keyed by anonymous session cookie
 * (falling back to client IP). Returns HTTP 429 with Retry-After on excess requests
 * and evicts oldest keys if the tracked-key cap is reached.
 */
export class SlidingWindowRateLimiter {
  private readonly name: string;
  private readonly windowMs: number;
  private readonly maxRequests: number;
  private readonly maxTrackedKeys: number;
  private readonly keyExtractor: (req: Request) => string;
  private readonly hits = new Map<string, number[]>();

  constructor(options: SlidingWindowLimiterOptions) {
    this.name = options.name;
    this.windowMs = Math.max(1_000, options.windowMs);
    this.maxRequests = Math.max(1, options.maxRequests);
    this.maxTrackedKeys = options.maxTrackedKeys ?? 2_000;
    this.keyExtractor =
      options.keyExtractor ??
      ((req) => {
        const cookie = req.headers.cookie ?? '';
        const sidMatch = /(?:^|;\s*)edxso_sid=([^;]+)/.exec(cookie);
        if (sidMatch && sidMatch[1]) {
          return `sid:${sidMatch[1].slice(0, 64)}`;
        }
        return `ip:${req.ip || req.socket.remoteAddress || 'unknown'}`;
      });
  }

  check(key: string, nowMs: number = Date.now()): {
    allowed: boolean;
    remaining: number;
    retryAfterSeconds: number;
  } {
    const cutoff = nowMs - this.windowMs;
    const prev = this.hits.get(key) ?? [];
    const recent = prev.filter((ts) => ts > cutoff);

    if (recent.length >= this.maxRequests) {
      const oldest = recent[0] ?? nowMs;
      const retryAfterMs = Math.max(1_000, oldest + this.windowMs - nowMs);
      this.hits.set(key, recent);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1_000),
      };
    }

    recent.push(nowMs);
    if (!this.hits.has(key) && this.hits.size >= this.maxTrackedKeys) {
      const oldestKey = this.hits.keys().next().value;
      if (oldestKey !== undefined) {
        this.hits.delete(oldestKey);
      }
    }
    this.hits.set(key, recent);
    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - recent.length),
      retryAfterSeconds: 0,
    };
  }

  middleware = (req: Request, res: Response, next: NextFunction): void => {
    const key = this.keyExtractor(req);
    const result = this.check(key);
    res.setHeader('X-RateLimit-Limit', String(this.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(result.remaining));
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSeconds));
      res.status(429).json({
        code: 'RATE_LIMIT_EXCEEDED',
        error: `Too many requests to ${this.name}. Retry after ${result.retryAfterSeconds} seconds.`,
        retryAfterSeconds: result.retryAfterSeconds,
      });
      return;
    }
    next();
  };

  reset(): void {
    this.hits.clear();
  }
}
