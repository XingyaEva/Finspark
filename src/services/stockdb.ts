// 股票数据库服务 - D1 本地优先 + Tushare 实时降级
// 提供统一的股票数据访问接口

import { TushareService, StockBasic } from './tushare';

export interface StockRecord {
  id: number;
  ts_code: string;
  symbol: string;
  name: string;
  area: string | null;
  industry: string | null;
  market: string | null;
  exchange: string | null;
  list_date: string | null;
  list_status: string;
  is_hot: number;
  search_count: number;
}

export interface StockSearchResult {
  code: string;
  name: string;
  industry: string | null;
  market: string | null;
  source: 'local' | 'tushare';
}

export interface StockDBConfig {
  db: D1Database;
  tushare?: TushareService;
  cache?: KVNamespace;
}

/**
 * 股票数据库服务
 * 实现本地 D1 优先 + Tushare API 降级的搜索策略
 */
export class StockDBService {
  private db: D1Database;
  private tushare?: TushareService;
  private cache?: KVNamespace;

  constructor(config: StockDBConfig) {
    this.db = config.db;
    this.tushare = config.tushare;
    this.cache = config.cache;
  }

  /**
   * 智能搜索股票 - 性能优化版
   * 1. 优先使用单次高效SQL查询
   * 2. 不再同步等待Tushare API（极大减少延迟）
   * 3. 后台异步补充数据
   */
  async searchStocks(keyword: string, limit: number = 20): Promise<StockSearchResult[]> {
    // 直接从本地 D1 快速搜索，不等待 Tushare
    const localResults = await this.searchFromDBFast(keyword, limit);
    
    // 如果本地没有结果，异步触发 Tushare 补充（不阻塞返回）
    if (localResults.length === 0 && this.tushare) {
      // 使用 setTimeout 确保不阻塞响应
      setTimeout(async () => {
        try {
          const tushareResults = await this.searchFromTushare(keyword, 10);
          if (tushareResults.length > 0) {
            await this.saveNewStocksToDB(tushareResults);
          }
        } catch (error) {
          console.error('Background Tushare fetch error:', error);
        }
      }, 0);
    }

    return localResults;
  }

  /**
   * 高性能本地搜索 - 单次查询优化
   * 使用 UNION 合并多种搜索策略，避免多次数据库往返
   */
  private async searchFromDBFast(keyword: string, limit: number): Promise<StockSearchResult[]> {
    try {
      const likeKeyword = `%${keyword}%`;
      const prefixKeyword = `${keyword}%`;
      
      // 判断是否为纯数字（股票代码搜索）
      const isNumeric = /^\d+$/.test(keyword);
      
      // 判断是否包含中文
      const hasChinese = /[\u4e00-\u9fa5]/.test(keyword);
      
      let query: string;
      let params: (string | number)[];
      
      if (isNumeric) {
        // 纯数字：优先股票代码前缀匹配
        query = `
          SELECT ts_code, name, industry, market, 
            CASE 
              WHEN symbol = ? THEN 100
              WHEN symbol LIKE ? THEN 80
              WHEN ts_code LIKE ? THEN 60
              ELSE 10
            END as relevance
          FROM stocks
          WHERE list_status = 'L'
            AND (symbol = ? OR symbol LIKE ? OR ts_code LIKE ?)
          ORDER BY relevance DESC, is_hot DESC, search_count DESC
          LIMIT ?
        `;
        params = [keyword, prefixKeyword, prefixKeyword, keyword, prefixKeyword, prefixKeyword, limit];
      } else if (hasChinese) {
        // 中文搜索：名称和行业匹配
        query = `
          SELECT ts_code, name, industry, market,
            CASE 
              WHEN name = ? THEN 100
              WHEN name LIKE ? THEN 80
              WHEN industry LIKE ? THEN 40
              ELSE 10
            END as relevance
          FROM stocks
          WHERE list_status = 'L'
            AND (name LIKE ? OR industry LIKE ?)
          ORDER BY relevance DESC, is_hot DESC, search_count DESC
          LIMIT ?
        `;
        params = [keyword, likeKeyword, likeKeyword, likeKeyword, likeKeyword, limit];
      } else {
        // 混合搜索：全字段匹配
        query = `
          SELECT ts_code, name, industry, market,
            CASE 
              WHEN name = ? OR symbol = ? THEN 100
              WHEN name LIKE ? OR symbol LIKE ? THEN 80
              WHEN ts_code LIKE ? THEN 60
              WHEN industry LIKE ? THEN 40
              ELSE 10
            END as relevance
          FROM stocks
          WHERE list_status = 'L'
            AND (name LIKE ? OR symbol LIKE ? OR ts_code LIKE ? OR industry LIKE ?)
          ORDER BY relevance DESC, is_hot DESC, search_count DESC
          LIMIT ?
        `;
        params = [keyword, keyword, likeKeyword, prefixKeyword, prefixKeyword, likeKeyword, 
                  likeKeyword, prefixKeyword, prefixKeyword, likeKeyword, limit];
      }
      
      const results = await this.db.prepare(query)
        .bind(...params)
        .all<{
          ts_code: string;
          name: string;
          industry: string | null;
          market: string | null;
          relevance: number;
        }>();

      return (results.results || []).map(r => ({
        code: r.ts_code,
        name: r.name,
        industry: r.industry,
        market: r.market,
        source: 'local' as const,
      }));
    } catch (error) {
      console.error('DB fast search error:', error);
      return [];
    }
  }

  /**
   * 原始多步骤搜索（仅作为降级方案保留）
   */
  private async searchFromDB(keyword: string, limit: number): Promise<StockSearchResult[]> {
    return this.searchFromDBFast(keyword, limit);
  }

  /**
   * 从 Tushare API 实时搜索
   */
  private async searchFromTushare(keyword: string, limit: number): Promise<StockSearchResult[]> {
    if (!this.tushare) {
      return [];
    }

    try {
      const results = await this.tushare.searchStock(keyword);
      return results.slice(0, limit).map(r => ({
        code: r.ts_code,
        name: r.name,
        industry: r.industry,
        market: null,
        source: 'tushare' as const,
      }));
    } catch (error) {
      console.error('Tushare search error:', error);
      return [];
    }
  }

  /**
   * 合并本地和远程搜索结果，去重
   */
  private mergeResults(
    local: StockSearchResult[],
    remote: StockSearchResult[]
  ): StockSearchResult[] {
    const seen = new Set(local.map(r => r.code));
    const merged = [...local];
    
    for (const r of remote) {
      if (!seen.has(r.code)) {
        seen.add(r.code);
        merged.push(r);
      }
    }
    
    return merged;
  }

  /**
   * 保存新发现的股票到本地数据库
   */
  private async saveNewStocksToDB(stocks: StockSearchResult[]): Promise<void> {
    if (stocks.length === 0) return;

    for (const stock of stocks) {
      if (stock.source !== 'tushare') continue;
      
      try {
        // 检查是否已存在
        const existing = await this.db.prepare(
          'SELECT id FROM stocks WHERE ts_code = ?'
        ).bind(stock.code).first();
        
        if (!existing) {
          // 解析股票代码获取 symbol 和 exchange
          const [symbol, exchange] = stock.code.split('.');
          
          await this.db.prepare(`
            INSERT INTO stocks (ts_code, symbol, name, industry, exchange, list_status)
            VALUES (?, ?, ?, ?, ?, 'L')
          `).bind(stock.code, symbol, stock.name, stock.industry, exchange).run();
          
          console.log(`Saved new stock: ${stock.code} ${stock.name}`);
        }
      } catch (error) {
        // 忽略重复插入错误
        if (!String(error).includes('UNIQUE constraint')) {
          console.error('Save stock error:', error);
        }
      }
    }
  }

  /**
   * 根据代码获取股票详情
   */
  async getStockByCode(tsCode: string): Promise<StockRecord | null> {
    try {
      const result = await this.db.prepare(
        'SELECT * FROM stocks WHERE ts_code = ?'
      ).bind(tsCode).first<StockRecord>();
      
      if (result) {
        // 更新搜索计数
        await this.db.prepare(
          'UPDATE stocks SET search_count = search_count + 1 WHERE ts_code = ?'
        ).bind(tsCode).run();
      }
      
      return result;
    } catch (error) {
      console.error('Get stock error:', error);
      return null;
    }
  }

  /**
   * 获取热门股票
   */
  async getHotStocks(limit: number = 8): Promise<StockSearchResult[]> {
    try {
      const results = await this.db.prepare(`
        SELECT ts_code, name, industry, market
        FROM stocks
        WHERE list_status = 'L' AND is_hot = 1
        ORDER BY search_count DESC
        LIMIT ?
      `).bind(limit).all<{
        ts_code: string;
        name: string;
        industry: string | null;
        market: string | null;
      }>();

      return (results.results || []).map(r => ({
        code: r.ts_code,
        name: r.name,
        industry: r.industry,
        market: r.market,
        source: 'local' as const,
      }));
    } catch (error) {
      console.error('Get hot stocks error:', error);
      // 返回预设热门股票作为降级
      return [
        { code: '600519.SH', name: '贵州茅台', industry: '白酒', market: '主板', source: 'local' },
        { code: '000858.SZ', name: '五粮液', industry: '白酒', market: '主板', source: 'local' },
        { code: '601318.SH', name: '中国平安', industry: '保险', market: '主板', source: 'local' },
        { code: '600036.SH', name: '招商银行', industry: '银行', market: '主板', source: 'local' },
        { code: '000001.SZ', name: '平安银行', industry: '银行', market: '主板', source: 'local' },
        { code: '002594.SZ', name: '比亚迪', industry: '汽车整车', market: '主板', source: 'local' },
        { code: '300750.SZ', name: '宁德时代', industry: '电池', market: '创业板', source: 'local' },
        { code: '603259.SH', name: '药明康德', industry: '医药外包', market: '主板', source: 'local' },
      ];
    }
  }

  /**
   * 批量插入股票数据
   */
  async batchInsertStocks(stocks: Partial<StockRecord>[]): Promise<number> {
    let inserted = 0;
    
    for (const stock of stocks) {
      try {
        await this.db.prepare(`
          INSERT OR IGNORE INTO stocks (ts_code, symbol, name, area, industry, market, exchange, list_date, list_status, is_hot)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(
          stock.ts_code,
          stock.symbol,
          stock.name,
          stock.area || null,
          stock.industry || null,
          stock.market || null,
          stock.exchange || null,
          stock.list_date || null,
          stock.list_status || 'L',
          stock.is_hot || 0
        ).run();
        inserted++;
      } catch (error) {
        console.error('Insert stock error:', error);
      }
    }
    
    return inserted;
  }

  /**
   * 检查数据库是否已初始化
   */
  async isInitialized(): Promise<boolean> {
    try {
      const result = await this.db.prepare(
        'SELECT COUNT(*) as count FROM stocks'
      ).first<{ count: number }>();
      return (result?.count || 0) > 0;
    } catch (error) {
      return false;
    }
  }

  /**
   * 获取数据库统计信息
   */
  async getStats(): Promise<{ total: number; hot: number }> {
    try {
      const total = await this.db.prepare(
        'SELECT COUNT(*) as count FROM stocks'
      ).first<{ count: number }>();
      
      const hot = await this.db.prepare(
        'SELECT COUNT(*) as count FROM stocks WHERE is_hot = 1'
      ).first<{ count: number }>();
      
      return {
        total: total?.count || 0,
        hot: hot?.count || 0,
      };
    } catch (error) {
      return { total: 0, hot: 0 };
    }
  }
}

/**
 * 创建股票数据库服务实例
 */
export function createStockDBService(config: StockDBConfig): StockDBService {
  return new StockDBService(config);
}
