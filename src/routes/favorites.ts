// 用户收藏 API 路由

import { Hono } from 'hono';
import { createFavoritesService } from '../services/favorites';
import { authMiddleware } from '../middleware/auth';
import type { Bindings } from '../types';

const favorites = new Hono<{ Bindings: Bindings }>();

// 所有收藏路由都需要认证
favorites.use('/*', authMiddleware());

// ============ 获取收藏列表 ============
favorites.get('/', async (c) => {
  try {
    const userId = c.get('userId');
    
    if (!c.env.DB) {
      return c.json({ success: false, error: '服务配置错误' }, 500);
    }
    
    const service = createFavoritesService(c.env.DB);
    const list = await service.getUserFavorites(userId);
    const count = await service.getFavoriteCount(userId);
    
    return c.json({
      success: true,
      data: list,
      total: count,
    });
  } catch (error) {
    console.error('Get favorites error:', error);
    return c.json({ success: false, error: '获取收藏列表失败' }, 500);
  }
});

// ============ 添加收藏 ============
favorites.post('/', async (c) => {
  try {
    const userId = c.get('userId');
    const body = await c.req.json<{
      stockCode: string;
      stockName: string;
      notes?: string;
    }>();
    
    if (!body.stockCode || !body.stockName) {
      return c.json({ success: false, error: '请提供股票代码和名称' }, 400);
    }
    
    if (!c.env.DB) {
      return c.json({ success: false, error: '服务配置错误' }, 500);
    }
    
    const service = createFavoritesService(c.env.DB);
    const result = await service.addFavorite(userId, body.stockCode, body.stockName, body.notes);
    
    if (!result.success) {
      return c.json({ success: false, error: result.error }, 400);
    }
    
    return c.json({
      success: true,
      data: result.favorite,
    });
  } catch (error) {
    console.error('Add favorite error:', error);
    return c.json({ success: false, error: '添加收藏失败' }, 500);
  }
});

// ============ 检查是否已收藏 ============
favorites.get('/check/:code', async (c) => {
  try {
    const userId = c.get('userId');
    const stockCode = c.req.param('code');
    
    if (!c.env.DB) {
      return c.json({ success: false, error: '服务配置错误' }, 500);
    }
    
    const service = createFavoritesService(c.env.DB);
    const isFavorite = await service.isFavorite(userId, stockCode);
    
    return c.json({
      success: true,
      isFavorite,
    });
  } catch (error) {
    console.error('Check favorite error:', error);
    return c.json({ success: false, error: '检查收藏状态失败' }, 500);
  }
});

// ============ 更新收藏备注 ============
favorites.put('/:code', async (c) => {
  try {
    const userId = c.get('userId');
    const stockCode = c.req.param('code');
    const body = await c.req.json<{ notes: string }>();
    
    if (!c.env.DB) {
      return c.json({ success: false, error: '服务配置错误' }, 500);
    }
    
    const service = createFavoritesService(c.env.DB);
    const result = await service.updateNotes(userId, stockCode, body.notes || '');
    
    if (!result.success) {
      return c.json({ success: false, error: result.error }, 400);
    }
    
    return c.json({ success: true });
  } catch (error) {
    console.error('Update notes error:', error);
    return c.json({ success: false, error: '更新备注失败' }, 500);
  }
});

// ============ 移除收藏 ============
favorites.delete('/:code', async (c) => {
  try {
    const userId = c.get('userId');
    const stockCode = c.req.param('code');
    
    if (!c.env.DB) {
      return c.json({ success: false, error: '服务配置错误' }, 500);
    }
    
    const service = createFavoritesService(c.env.DB);
    const result = await service.removeFavorite(userId, stockCode);
    
    if (!result.success) {
      return c.json({ success: false, error: result.error }, 400);
    }
    
    return c.json({ success: true });
  } catch (error) {
    console.error('Remove favorite error:', error);
    return c.json({ success: false, error: '移除收藏失败' }, 500);
  }
});

export default favorites;
