// 认证相关 API 路由

import { Hono } from 'hono';
import { createAuthService } from '../services/auth';
import { authMiddleware } from '../middleware/auth';
import type { Bindings } from '../types';

const auth = new Hono<{ Bindings: Bindings }>();

// ============ 用户注册 ============
auth.post('/register', async (c) => {
  try {
    const body = await c.req.json<{
      email: string;
      password: string;
      name?: string;
    }>();
    
    if (!body.email || !body.password) {
      return c.json({ success: false, error: '请提供邮箱和密码' }, 400);
    }
    
    if (!c.env.DB || !c.env.JWT_SECRET) {
      return c.json({ success: false, error: '服务配置错误' }, 500);
    }
    
    const authService = createAuthService(c.env.DB, c.env.JWT_SECRET);
    const result = await authService.register(body.email, body.password, body.name);
    
    if (!result.success) {
      return c.json({ success: false, error: result.error }, 400);
    }
    
    return c.json({
      success: true,
      user: result.user,
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
    });
  } catch (error) {
    console.error('Register route error:', error);
    return c.json({ success: false, error: '注册失败' }, 500);
  }
});

// ============ 用户登录 ============
auth.post('/login', async (c) => {
  try {
    const body = await c.req.json<{
      email: string;
      password: string;
    }>();
    
    if (!body.email || !body.password) {
      return c.json({ success: false, error: '请提供邮箱和密码' }, 400);
    }
    
    if (!c.env.DB || !c.env.JWT_SECRET) {
      return c.json({ success: false, error: '服务配置错误' }, 500);
    }
    
    const authService = createAuthService(c.env.DB, c.env.JWT_SECRET);
    const result = await authService.login(body.email, body.password);
    
    if (!result.success) {
      return c.json({ success: false, error: result.error }, 401);
    }
    
    return c.json({
      success: true,
      user: result.user,
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
    });
  } catch (error) {
    console.error('Login route error:', error);
    return c.json({ success: false, error: '登录失败' }, 500);
  }
});

// ============ 刷新令牌 ============
auth.post('/refresh', async (c) => {
  try {
    const body = await c.req.json<{ refreshToken: string }>();
    
    if (!body.refreshToken) {
      return c.json({ success: false, error: '请提供刷新令牌' }, 400);
    }
    
    if (!c.env.DB || !c.env.JWT_SECRET) {
      return c.json({ success: false, error: '服务配置错误' }, 500);
    }
    
    const authService = createAuthService(c.env.DB, c.env.JWT_SECRET);
    const result = await authService.refreshAccessToken(body.refreshToken);
    
    if (!result.success) {
      return c.json({ success: false, error: result.error }, 401);
    }
    
    return c.json({
      success: true,
      accessToken: result.accessToken,
    });
  } catch (error) {
    console.error('Refresh route error:', error);
    return c.json({ success: false, error: '刷新令牌失败' }, 500);
  }
});

// ============ 登出 ============
auth.post('/logout', async (c) => {
  try {
    const body = await c.req.json<{ refreshToken: string }>();
    
    if (!body.refreshToken) {
      return c.json({ success: true }); // 即使没有令牌也返回成功
    }
    
    if (!c.env.DB || !c.env.JWT_SECRET) {
      return c.json({ success: true });
    }
    
    const authService = createAuthService(c.env.DB, c.env.JWT_SECRET);
    await authService.logout(body.refreshToken);
    
    return c.json({ success: true });
  } catch (error) {
    console.error('Logout route error:', error);
    return c.json({ success: true }); // 登出总是返回成功
  }
});

// ============ 获取当前用户信息 ============
auth.get('/me', authMiddleware(), async (c) => {
  try {
    const userId = c.get('userId');
    
    if (!c.env.DB) {
      return c.json({ success: false, error: '服务配置错误' }, 500);
    }
    
    const user = await c.env.DB.prepare(
      'SELECT id, email, name, avatar_url, subscription_tier, created_at FROM users WHERE id = ?'
    ).bind(userId).first();
    
    if (!user) {
      return c.json({ success: false, error: '用户不存在' }, 404);
    }
    
    return c.json({ success: true, user });
  } catch (error) {
    console.error('Get me route error:', error);
    return c.json({ success: false, error: '获取用户信息失败' }, 500);
  }
});

// ============ 更新用户信息 ============
auth.put('/me', authMiddleware(), async (c) => {
  try {
    const userId = c.get('userId');
    const body = await c.req.json<{
      name?: string;
      avatar_url?: string;
    }>();
    
    if (!c.env.DB || !c.env.JWT_SECRET) {
      return c.json({ success: false, error: '服务配置错误' }, 500);
    }
    
    const authService = createAuthService(c.env.DB, c.env.JWT_SECRET);
    const user = await authService.updateUser(userId, body);
    
    if (!user) {
      return c.json({ success: false, error: '更新用户信息失败' }, 400);
    }
    
    return c.json({ success: true, user });
  } catch (error) {
    console.error('Update me route error:', error);
    return c.json({ success: false, error: '更新用户信息失败' }, 500);
  }
});

// ============ 修改密码 ============
auth.post('/change-password', authMiddleware(), async (c) => {
  try {
    const userId = c.get('userId');
    const body = await c.req.json<{
      oldPassword: string;
      newPassword: string;
    }>();
    
    if (!body.oldPassword || !body.newPassword) {
      return c.json({ success: false, error: '请提供当前密码和新密码' }, 400);
    }
    
    if (!c.env.DB || !c.env.JWT_SECRET) {
      return c.json({ success: false, error: '服务配置错误' }, 500);
    }
    
    const authService = createAuthService(c.env.DB, c.env.JWT_SECRET);
    const result = await authService.changePassword(userId, body.oldPassword, body.newPassword);
    
    if (!result.success) {
      return c.json({ success: false, error: result.error }, 400);
    }
    
    return c.json({ 
      success: true, 
      message: '密码修改成功，请重新登录' 
    });
  } catch (error) {
    console.error('Change password route error:', error);
    return c.json({ success: false, error: '修改密码失败' }, 500);
  }
});

// ============ 登出所有设备 ============
auth.post('/logout-all', authMiddleware(), async (c) => {
  try {
    const userId = c.get('userId');
    
    if (!c.env.DB || !c.env.JWT_SECRET) {
      return c.json({ success: false, error: '服务配置错误' }, 500);
    }
    
    const authService = createAuthService(c.env.DB, c.env.JWT_SECRET);
    await authService.logoutAllDevices(userId);
    
    return c.json({ 
      success: true, 
      message: '已登出所有设备' 
    });
  } catch (error) {
    console.error('Logout all route error:', error);
    return c.json({ success: false, error: '操作失败' }, 500);
  }
});

export default auth;
