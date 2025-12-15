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
   * 智能搜索股票
   * 1. 优先从本地 D1 数据库搜索
   * 2. 如果本地无结果或结果不足，尝试从 Tushare 实时查询
   * 3. 将 Tushare 查询结果缓存到本地
   */
  async searchStocks(keyword: string, limit: number = 20): Promise<StockSearchResult[]> {
    // 1. 先从本地 D1 搜索
    const localResults = await this.searchFromDB(keyword, limit);
    
    if (localResults.length >= limit) {
      return localResults;
    }

    // 2. 本地结果不足，尝试 Tushare 补充
    if (this.tushare && localResults.length < 5) {
      try {
        const tushareResults = await this.searchFromTushare(keyword, limit - localResults.length);
        
        // 合并结果并去重
        const merged = this.mergeResults(localResults, tushareResults);
        
        // 异步保存新发现的股票到本地数据库（不阻塞返回）
        this.saveNewStocksToDB(tushareResults).catch(console.error);
        
        return merged.slice(0, limit);
      } catch (error) {
        console.error('Tushare fallback error:', error);
      }
    }

    return localResults;
  }

  /**
   * 从本地 D1 数据库搜索
   * 支持模糊搜索：股票名称、代码、行业
   * 多字符搜索时拆分字符进行OR匹配
   */
  private async searchFromDB(keyword: string, limit: number): Promise<StockSearchResult[]> {
    try {
      // 第一步：精确包含搜索
      const likeQuery = `
        SELECT ts_code, name, industry, market
        FROM stocks
        WHERE list_status = 'L'
          AND (name LIKE ? OR symbol LIKE ? OR ts_code LIKE ? OR industry LIKE ?)
        ORDER BY is_hot DESC, search_count DESC
        LIMIT ?
      `;
      const likeKeyword = `%${keyword}%`;
      
      let results = await this.db.prepare(likeQuery)
        .bind(likeKeyword, likeKeyword, likeKeyword, likeKeyword, limit)
        .all<{
          ts_code: string;
          name: string;
          industry: string | null;
          market: string | null;
        }>();
      
      // 第二步：如果结果不足且关键词是多个汉字，拆分搜索
      if ((!results.results || results.results.length < 5) && keyword.length >= 2 && /[\u4e00-\u9fa5]/.test(keyword)) {
        // 拆分每个字符进行搜索
        const chars = keyword.split('');
        const conditions = chars.map(() => 'name LIKE ?').join(' OR ');
        const expandedQuery = `
          SELECT ts_code, name, industry, market,
            (${chars.map(() => '(CASE WHEN name LIKE ? THEN 1 ELSE 0 END)').join(' + ')}) as match_score
          FROM stocks
          WHERE list_status = 'L'
            AND (${conditions})
          ORDER BY match_score DESC, is_hot DESC, search_count DESC
          LIMIT ?
        `;
        
        // 构建参数：每个字符需要两次（一次用于 CASE，一次用于 WHERE）
        const params: string[] = [];
        for (const char of chars) {
          params.push(`%${char}%`); // for CASE
        }
        for (const char of chars) {
          params.push(`%${char}%`); // for WHERE
        }
        params.push(String(limit));
        
        try {
          const expandedResults = await this.db.prepare(expandedQuery)
            .bind(...params)
            .all<{
              ts_code: string;
              name: string;
              industry: string | null;
              market: string | null;
              match_score: number;
            }>();
          
          // 合并结果，去重，优先保留精确匹配
          const seen = new Set((results.results || []).map(r => r.ts_code));
          const merged = [...(results.results || [])];
          
          for (const r of (expandedResults.results || [])) {
            if (!seen.has(r.ts_code)) {
              seen.add(r.ts_code);
              merged.push(r);
            }
          }
          
          results = { ...results, results: merged.slice(0, limit) };
        } catch (expandError) {
          console.warn('Expanded search failed:', expandError);
        }
      }
      
      // 第三步：如果还是没有结果，尝试 FTS5（对英文/拼音）
      if ((!results.results || results.results.length === 0) && /^[a-zA-Z0-9]+$/.test(keyword)) {
        try {
          const ftsQuery = `
            SELECT s.ts_code, s.name, s.industry, s.market
            FROM stocks s
            JOIN stocks_fts fts ON s.id = fts.rowid
            WHERE stocks_fts MATCH ?
            ORDER BY s.is_hot DESC, s.search_count DESC
            LIMIT ?
          `;
          const ftsKeyword = `"${keyword}"*`;
          results = await this.db.prepare(ftsQuery).bind(ftsKeyword, limit).all<{
            ts_code: string;
            name: string;
            industry: string | null;
            market: string | null;
          }>();
        } catch (ftsError) {
          console.warn('FTS search failed:', ftsError);
        }
      }

      return (results.results || []).map(r => ({
        code: r.ts_code,
        name: r.name,
        industry: r.industry,
        market: r.market,
        source: 'local' as const,
      }));
    } catch (error) {
      console.error('DB search error:', error);
      return [];
    }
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
