// 认证中间件 - JWT 验证

import { Context, Next } from 'hono';
import { createAuthService, type JWTPayload } from '../services/auth';
import type { Bindings } from '../types';

// 扩展 Context 类型以包含用户信息
declare module 'hono' {
  interface ContextVariableMap {
    user: JWTPayload;
    userId: number;
  }
}

/**
 * JWT 认证中间件
 * 验证 Authorization header 中的 Bearer token
 */
export function authMiddleware() {
  return async (c: Context<{ Bindings: Bindings }>, next: Next) => {
    const authHeader = c.req.header('Authorization');
    
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return c.json({ success: false, error: '未提供认证令牌' }, 401);
    }
    
    const token = authHeader.slice(7);
    
    if (!c.env.DB || !c.env.JWT_SECRET) {
      return c.json({ success: false, error: '服务配置错误' }, 500);
    }
    
    const authService = createAuthService(c.env.DB, c.env.JWT_SECRET);
    const validation = await authService.validateToken(token);
    
    if (!validation.valid || !validation.payload) {
      return c.json({ 
        success: false, 
        error: validation.error || '令牌无效',
        code: 'INVALID_TOKEN'
      }, 401);
    }
    
    // 将用户信息存储到上下文
    c.set('user', validation.payload);
    c.set('userId', validation.payload.sub);
    
    await next();
  };
}

/**
 * 可选认证中间件
 * 如果提供了有效令牌则解析用户信息，否则继续
 */
export function optionalAuthMiddleware() {
  return async (c: Context<{ Bindings: Bindings }>, next: Next) => {
    const authHeader = c.req.header('Authorization');
    
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7);
      
      if (c.env.DB && c.env.JWT_SECRET) {
        const authService = createAuthService(c.env.DB, c.env.JWT_SECRET);
        const validation = await authService.validateToken(token);
        
        if (validation.valid && validation.payload) {
          c.set('user', validation.payload);
          c.set('userId', validation.payload.sub);
        }
      }
    }
    
    await next();
  };
}

/**
 * 订阅等级检查中间件
 * 用于限制某些功能只能由特定订阅等级用户访问
 */
export function requireTier(minTier: 'free' | 'pro' | 'enterprise') {
  const tierLevels = { free: 0, pro: 1, enterprise: 2 };
  
  return async (c: Context<{ Bindings: Bindings }>, next: Next) => {
    const user = c.get('user');
    
    if (!user) {
      return c.json({ success: false, error: '需要登录' }, 401);
    }
    
    const userLevel = tierLevels[user.tier as keyof typeof tierLevels] ?? 0;
    const requiredLevel = tierLevels[minTier];
    
    if (userLevel < requiredLevel) {
      return c.json({ 
        success: false, 
        error: `此功能需要 ${minTier} 或更高等级订阅`,
        code: 'INSUFFICIENT_TIER',
        requiredTier: minTier,
        currentTier: user.tier,
      }, 403);
    }
    
    await next();
  };
}

/**
 * 请求频率限制中间件（基于 KV）
 */
export function rateLimitMiddleware(
  maxRequests: number = 60,
  windowSeconds: number = 60
) {
  return async (c: Context<{ Bindings: Bindings }>, next: Next) => {
    if (!c.env.CACHE) {
      await next();
      return;
    }
    
    // 获取标识符（用户ID 或 IP）
    const userId = c.get('userId');
    const ip = c.req.header('CF-Connecting-IP') || c.req.header('X-Forwarded-For') || 'unknown';
    const identifier = userId ? `user:${userId}` : `ip:${ip}`;
    const key = `ratelimit:${identifier}`;
    
    // 获取当前计数
    const data = await c.env.CACHE.get(key, 'json') as { count: number; resetAt: number } | null;
    const now = Date.now();
    
    if (data && data.resetAt > now) {
      if (data.count >= maxRequests) {
        const retryAfter = Math.ceil((data.resetAt - now) / 1000);
        return c.json({
          success: false,
          error: '请求过于频繁，请稍后重试',
          code: 'RATE_LIMIT_EXCEEDED',
          retryAfter,
        }, 429);
      }
      
      // 增加计数
      await c.env.CACHE.put(key, JSON.stringify({
        count: data.count + 1,
        resetAt: data.resetAt,
      }), { expirationTtl: windowSeconds });
    } else {
      // 新窗口
      await c.env.CACHE.put(key, JSON.stringify({
        count: 1,
        resetAt: now + windowSeconds * 1000,
      }), { expirationTtl: windowSeconds });
    }
    
    await next();
  };
}
