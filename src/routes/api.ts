// API路由定义
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { createVectorEngineService } from '../services/vectorengine';
import { createTushareService } from '../services/tushare';
import { createOrchestrator } from '../agents/orchestrator';
import type { Bindings, StartAnalysisRequest, AnalysisProgress } from '../types';

const api = new Hono<{ Bindings: Bindings }>();

// 启用CORS
api.use('/*', cors());

// ============ 健康检查 ============
api.get('/health', (c) => {
  return c.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ============ 股票搜索接口 ============
api.get('/stock/search', async (c) => {
  const keyword = c.req.query('q');
  
  if (!keyword || keyword.length < 2) {
    return c.json({ success: false, error: '搜索关键词至少2个字符' }, 400);
  }

  try {
    const tushare = createTushareService({
      token: c.env.TUSHARE_TOKEN,
      cache: c.env.CACHE,
    });

    const results = await tushare.searchStock(keyword);
    
    return c.json({
      success: true,
      results: results.map(stock => ({
        code: stock.ts_code,
        name: stock.name,
        industry: stock.industry,
      })),
    });
  } catch (error) {
    console.error('Stock search error:', error);
    return c.json({ success: false, error: '搜索失败' }, 500);
  }
});

// ============ 股票基本信息 ============
api.get('/stock/basic/:code', async (c) => {
  const code = c.req.param('code');

  try {
    const tushare = createTushareService({
      token: c.env.TUSHARE_TOKEN,
      cache: c.env.CACHE,
    });

    const [basic, company, dailyBasic] = await Promise.all([
      tushare.getStockBasic(code),
      tushare.getCompanyInfo(code),
      tushare.getDailyBasic(code),
    ]);

    if (!basic) {
      return c.json({ success: false, error: '股票不存在' }, 404);
    }

    const latestDaily = dailyBasic[0];

    return c.json({
      success: true,
      data: {
        code: basic.ts_code,
        name: basic.name,
        industry: basic.industry,
        market: basic.market,
        listDate: basic.list_date,
        company: company ? {
          chairman: company.chairman,
          employees: company.employees,
          mainBusiness: company.main_business,
          website: company.website,
        } : null,
        valuation: latestDaily ? {
          pe: latestDaily.pe_ttm,
          pb: latestDaily.pb,
          marketCap: latestDaily.total_mv,
          close: latestDaily.close,
        } : null,
      },
    });
  } catch (error) {
    console.error('Stock basic error:', error);
    return c.json({ success: false, error: '获取股票信息失败' }, 500);
  }
});

// ============ 日线数据 ============
api.get('/stock/daily/:code', async (c) => {
  const code = c.req.param('code');
  const startDate = c.req.query('start_date');
  const endDate = c.req.query('end_date');

  try {
    const tushare = createTushareService({
      token: c.env.TUSHARE_TOKEN,
      cache: c.env.CACHE,
    });

    const data = await tushare.getDailyData(code, startDate, endDate);

    return c.json({
      success: true,
      data: data.map(d => ({
        date: d.trade_date,
        open: d.open,
        high: d.high,
        low: d.low,
        close: d.close,
        volume: d.vol,
        change: d.change,
        changePercent: d.pct_chg,
      })),
    });
  } catch (error) {
    console.error('Daily data error:', error);
    return c.json({ success: false, error: '获取日线数据失败' }, 500);
  }
});

// ============ 财务数据 ============
api.get('/stock/financial/:code/:type', async (c) => {
  const code = c.req.param('code');
  const type = c.req.param('type');
  const period = c.req.query('period');

  try {
    const tushare = createTushareService({
      token: c.env.TUSHARE_TOKEN,
      cache: c.env.CACHE,
    });

    let data;
    switch (type) {
      case 'income':
        data = await tushare.getIncomeStatement(code, period);
        break;
      case 'balance':
        data = await tushare.getBalanceSheet(code, period);
        break;
      case 'cashflow':
        data = await tushare.getCashFlow(code, period);
        break;
      default:
        return c.json({ success: false, error: '无效的报表类型' }, 400);
    }

    return c.json({ success: true, data });
  } catch (error) {
    console.error('Financial data error:', error);
    return c.json({ success: false, error: '获取财务数据失败' }, 500);
  }
});

// ============ 开始财报分析 ============
api.post('/analyze/start', async (c) => {
  try {
    const body = await c.req.json<StartAnalysisRequest>();
    
    if (!body.companyCode) {
      return c.json({ success: false, error: '请提供股票代码' }, 400);
    }

    // 创建服务实例
    const vectorEngine = createVectorEngineService(c.env.VECTORENGINE_API_KEY);
    const tushare = createTushareService({
      token: c.env.TUSHARE_TOKEN,
      cache: c.env.CACHE,
    });

    // 获取公司名称
    let companyName = body.companyName;
    if (!companyName) {
      const stockInfo = await tushare.getStockBasic(body.companyCode);
      companyName = stockInfo?.name || body.companyCode;
    }

    // 创建分析记录（如果有数据库）
    const reportId = Date.now(); // 简化版本，使用时间戳作为ID

    // 创建编排器并开始分析
    const orchestrator = createOrchestrator({
      vectorEngine,
      tushare,
    });

    // 异步执行分析（后台运行）
    const analysisPromise = orchestrator.analyze({
      companyCode: body.companyCode,
      companyName,
      reportType: body.reportType || 'annual',
      reportPeriod: body.reportPeriod,
      includeBusinessModel: body.options?.includeBusinessModel ?? false,
      includeForecast: body.options?.includeForecast ?? true,
    });

    // 存储分析结果（使用KV临时存储）
    analysisPromise.then(async (result) => {
      await c.env.CACHE.put(
        `analysis:${reportId}`,
        JSON.stringify({ ...result, status: 'completed' }),
        { expirationTtl: 3600 } // 1小时过期
      );
    }).catch(async (error) => {
      await c.env.CACHE.put(
        `analysis:${reportId}`,
        JSON.stringify({ status: 'failed', error: error.message }),
        { expirationTtl: 3600 }
      );
    });

    // 初始化状态
    await c.env.CACHE.put(
      `analysis:${reportId}`,
      JSON.stringify({
        companyCode: body.companyCode,
        companyName,
        status: 'processing',
        progress: { currentPhase: '初始化', completedAgents: [], totalAgents: 10, percentage: 0 },
      }),
      { expirationTtl: 3600 }
    );

    return c.json({
      success: true,
      reportId,
      estimatedTime: 60, // 预计60秒
      message: '分析已开始',
    });
  } catch (error) {
    console.error('Start analysis error:', error);
    return c.json({ success: false, error: '启动分析失败' }, 500);
  }
});

// ============ 查询分析状态 ============
api.get('/analyze/status/:id', async (c) => {
  const reportId = c.req.param('id');

  try {
    const cached = await c.env.CACHE.get(`analysis:${reportId}`, 'json');
    
    if (!cached) {
      return c.json({ success: false, error: '分析报告不存在' }, 404);
    }

    const report = cached as { status: string; progress?: AnalysisProgress };

    return c.json({
      success: true,
      status: report.status,
      progress: report.progress,
    });
  } catch (error) {
    console.error('Status check error:', error);
    return c.json({ success: false, error: '查询状态失败' }, 500);
  }
});

// ============ 获取分析结果 ============
api.get('/analyze/result/:id', async (c) => {
  const reportId = c.req.param('id');

  try {
    const cached = await c.env.CACHE.get(`analysis:${reportId}`, 'json');
    
    if (!cached) {
      return c.json({ success: false, error: '分析报告不存在' }, 404);
    }

    return c.json({
      success: true,
      report: cached,
    });
  } catch (error) {
    console.error('Get result error:', error);
    return c.json({ success: false, error: '获取结果失败' }, 500);
  }
});

// ============ 流式获取分析进度 (SSE) ============
api.get('/analyze/stream/:id', async (c) => {
  const reportId = c.req.param('id');

  // 创建SSE响应
  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder();
      let lastStatus = '';

      // 轮询检查状态
      const checkStatus = async () => {
        try {
          const cached = await c.env.CACHE.get(`analysis:${reportId}`, 'json');
          
          if (!cached) {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'error', error: '报告不存在' })}\n\n`));
            controller.close();
            return;
          }

          const report = cached as { status: string; progress?: AnalysisProgress };
          const currentStatus = JSON.stringify(report);

          if (currentStatus !== lastStatus) {
            lastStatus = currentStatus;
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'progress', ...report })}\n\n`));
          }

          if (report.status === 'completed' || report.status === 'failed') {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'done', ...report })}\n\n`));
            controller.close();
          } else {
            // 继续轮询
            setTimeout(checkStatus, 2000);
          }
        } catch (error) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: 'error', error: '状态检查失败' })}\n\n`));
          controller.close();
        }
      };

      checkStatus();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    },
  });
});

// ============ 热门股票推荐 ============
api.get('/stock/hot', async (c) => {
  // 返回预设的热门股票列表
  const hotStocks = [
    { code: '600519.SH', name: '贵州茅台', industry: '白酒' },
    { code: '000858.SZ', name: '五粮液', industry: '白酒' },
    { code: '601318.SH', name: '中国平安', industry: '保险' },
    { code: '600036.SH', name: '招商银行', industry: '银行' },
    { code: '000001.SZ', name: '平安银行', industry: '银行' },
    { code: '002594.SZ', name: '比亚迪', industry: '汽车' },
    { code: '300750.SZ', name: '宁德时代', industry: '电池' },
    { code: '603259.SH', name: '药明康德', industry: '医药' },
  ];

  return c.json({ success: true, data: hotStocks });
});

export default api;
