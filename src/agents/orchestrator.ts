// 多Agent编排器 - DAG混合编排实现
import { VectorEngineService } from '../services/vectorengine';
import { 
  TushareService, 
  IncomeData, 
  BalanceData, 
  CashFlowData,
  ForecastData,
  ExpressData,
  FinaIndicatorData,
  MainBizData,
  DailyBasicData
} from '../services/tushare';
import { AGENT_PROMPTS, AGENT_NAMES, AGENT_PHASES } from './prompts';
import type {
  AnalysisReport,
  PlanningResult,
  ProfitabilityResult,
  BalanceSheetResult,
  CashFlowResult,
  EarningsQualityResult,
  RiskResult,
  BusinessInsightResult,
  BusinessModelResult,
  ForecastResult,
  ValuationResult,
  FinalConclusionResult,
  AnalysisProgress,
} from '../types';

export interface OrchestratorConfig {
  vectorEngine: VectorEngineService;
  tushare: TushareService;
  onProgress?: (progress: AnalysisProgress) => void;
}

export interface AnalysisOptions {
  companyCode: string;
  companyName: string;
  reportType: 'quarterly' | 'annual';
  reportPeriod?: string;
  includeBusinessModel?: boolean;
  includeForecast?: boolean;
}

export interface FinancialData {
  income: IncomeData[];
  balance: BalanceData[];
  cashFlow: CashFlowData[];
  // 新增高级数据（5000积分接口）
  forecast?: ForecastData[];      // 业绩预告 - 用于业绩预测Agent
  express?: ExpressData[];        // 业绩快报 - 用于业绩预测Agent
  finaIndicator?: FinaIndicatorData[]; // 财务指标 - 用于各Agent深度分析
  mainBiz?: MainBizData[];        // 主营业务构成 - 用于商业模式Agent和业务洞察Agent
  dailyBasic?: DailyBasicData[];  // 每日指标 - 用于估值评估Agent（PE/PB/PS/市值等）
}

export class AnalysisOrchestrator {
  private vectorEngine: VectorEngineService;
  private tushare: TushareService;
  private onProgress?: (progress: AnalysisProgress) => void;
  private completedAgents: string[] = [];
  private totalAgents = 10;

  constructor(config: OrchestratorConfig) {
    this.vectorEngine = config.vectorEngine;
    this.tushare = config.tushare;
    this.onProgress = config.onProgress;
  }

  /**
   * 执行完整财报分析流程
   */
  async analyze(options: AnalysisOptions): Promise<Partial<AnalysisReport>> {
    const startTime = Date.now();
    this.completedAgents = [];

    // 计算需要执行的Agent数量
    this.totalAgents = 7; // 基础Agent数量
    if (options.includeBusinessModel) this.totalAgents++;
    if (options.includeForecast) this.totalAgents++;
    this.totalAgents++; // Valuation（估值评估，始终执行）
    this.totalAgents++; // Final Conclusion

    // 1. 获取财务数据
    this.reportProgress('数据获取');
    const financialData = await this.fetchFinancialData(options.companyCode, options.reportPeriod);
    
    // 提取数据来源信息
    const dataSourceInfo = this.extractDataSourceInfo(financialData);

    // 2. Planning Agent
    this.reportProgress('分析规划');
    const planningResult = await this.runPlanningAgent(financialData, options);
    this.markCompleted('PLANNING');

    // 3. Phase 1: 并行执行三表分析
    this.reportProgress('三表并行分析');
    const [profitabilityResult, balanceSheetResult, cashFlowResult] = await Promise.all([
      this.runProfitabilityAgent(financialData),
      this.runBalanceSheetAgent(financialData),
      this.runCashFlowAgent(financialData),
    ]);
    this.markCompleted('PROFITABILITY');
    this.markCompleted('BALANCE_SHEET');
    this.markCompleted('CASH_FLOW');

    // 4. Phase 2: 依赖执行
    this.reportProgress('深度分析');
    const earningsQualityResult = await this.runEarningsQualityAgent(
      profitabilityResult,
      balanceSheetResult,
      cashFlowResult
    );
    this.markCompleted('EARNINGS_QUALITY');

    // 并行执行风险和业务分析
    const [riskResult, businessInsightResult] = await Promise.all([
      this.runRiskAgent(balanceSheetResult, cashFlowResult, earningsQualityResult),
      this.runBusinessInsightAgent(financialData, profitabilityResult),
    ]);
    this.markCompleted('RISK');
    this.markCompleted('BUSINESS_INSIGHT');

    // 5. Phase 3: 可选执行 + 估值评估
    let businessModelResult: BusinessModelResult | undefined;
    let forecastResult: ForecastResult | undefined;
    let valuationResult: ValuationResult | undefined;

    if (options.includeBusinessModel) {
      this.reportProgress('商业模式分析');
      // 传入主营业务构成数据，用于深入分析商业模式
      businessModelResult = await this.runBusinessModelAgent(
        businessInsightResult,
        financialData.mainBiz
      );
      this.markCompleted('BUSINESS_MODEL');
    }

    if (options.includeForecast) {
      this.reportProgress('业绩预测');
      // 传入业绩预告、业绩快报和财务指标数据，用于更准确的预测
      forecastResult = await this.runForecastAgent(
        profitabilityResult,
        businessInsightResult,
        financialData.forecast,
        financialData.express,
        financialData.finaIndicator
      );
      this.markCompleted('FORECAST');
    }

    // 估值评估 - 始终执行（基于市场数据进行估值分析）
    this.reportProgress('估值评估');
    valuationResult = await this.runValuationAgent(
      financialData,
      profitabilityResult,
      balanceSheetResult
    );
    this.markCompleted('VALUATION');

    // 6. Final Phase: 汇总结论
    this.reportProgress('生成结论');
    const finalConclusion = await this.runFinalConclusionAgent({
      profitabilityResult,
      balanceSheetResult,
      cashFlowResult,
      earningsQualityResult,
      riskResult,
      businessInsightResult,
      businessModelResult,
      forecastResult,
      valuationResult,
    });
    this.markCompleted('FINAL_CONCLUSION');

    const executionTime = Date.now() - startTime;

    return {
      companyCode: options.companyCode,
      companyName: options.companyName,
      reportType: options.reportType,
      reportPeriod: dataSourceInfo.latestPeriod || options.reportPeriod || '最新财报',
      status: 'completed',
      // 数据来源信息 - 确保用户可以验证数据真实性
      dataSource: {
        provider: dataSourceInfo.dataSource,
        reportPeriods: dataSourceInfo.reportPeriods,
        latestPeriod: dataSourceInfo.latestPeriod,
        announcementDates: dataSourceInfo.annDates,
        apiUrl: 'https://tushare.pro',
        disclaimer: '数据来源于Tushare金融数据接口，仅供参考，不构成投资建议',
      },
      planningResult: { ...planningResult, executionTime } as PlanningResult,
      profitabilityResult,
      balanceSheetResult,
      cashFlowResult,
      earningsQualityResult,
      riskResult,
      businessInsightResult,
      businessModelResult,
      forecastResult,
      valuationResult,
      finalConclusion,
    };
  }

  /**
   * 获取财务数据（包含新增的高级接口数据）
   */
  private async fetchFinancialData(tsCode: string, period?: string): Promise<FinancialData> {
    // 并行获取所有财务数据（基础三表 + 高级接口 + 估值数据）
    const [income, balance, cashFlow, forecast, express, finaIndicator, mainBiz, dailyBasic] = await Promise.all([
      // 基础三表
      this.tushare.getIncomeStatement(tsCode, period),
      this.tushare.getBalanceSheet(tsCode, period),
      this.tushare.getCashFlow(tsCode, period),
      // 高级接口（5000积分）
      this.tushare.getForecast(tsCode),        // 业绩预告
      this.tushare.getExpress(tsCode),         // 业绩快报
      this.tushare.getFinaIndicator(tsCode, period), // 财务指标
      this.tushare.getMainBiz(tsCode, period), // 主营业务构成
      // 估值数据（每日指标）
      this.tushare.getDailyBasic(tsCode),      // PE/PB/PS/市值等估值指标
    ]);

    console.log(`[Orchestrator] 数据获取完成: 利润表${income.length}条, 资产负债表${balance.length}条, 现金流${cashFlow.length}条`);
    console.log(`[Orchestrator] 高级数据: 业绩预告${forecast.length}条, 业绩快报${express.length}条, 财务指标${finaIndicator.length}条, 主营业务${mainBiz.length}条`);
    console.log(`[Orchestrator] 估值数据: 每日指标${dailyBasic.length}条`);

    return { 
      income, 
      balance, 
      cashFlow,
      forecast,
      express,
      finaIndicator,
      mainBiz,
      dailyBasic
    };
  }

  /**
   * 从财务数据中提取数据来源信息
   */
  private extractDataSourceInfo(data: FinancialData): {
    reportPeriods: string[];
    latestPeriod: string;
    dataSource: string;
    annDates: string[];
  } {
    const periods: Set<string> = new Set();
    const annDates: Set<string> = new Set();
    
    // 从利润表提取
    data.income.forEach(item => {
      if (item.end_date) periods.add(item.end_date);
      if (item.ann_date) annDates.add(item.ann_date);
    });
    
    // 从资产负债表提取
    data.balance.forEach(item => {
      if (item.end_date) periods.add(item.end_date);
      if (item.ann_date) annDates.add(item.ann_date);
    });
    
    // 从现金流量表提取
    data.cashFlow.forEach(item => {
      if (item.end_date) periods.add(item.end_date);
      if (item.ann_date) annDates.add(item.ann_date);
    });
    
    const sortedPeriods = Array.from(periods).sort().reverse();
    const sortedAnnDates = Array.from(annDates).sort().reverse();
    const latestPeriod = sortedPeriods[0] || '';
    
    // 格式化报告期显示
    const formatPeriod = (period: string): string => {
      if (!period || period.length !== 8) return period;
      const year = period.substring(0, 4);
      const month = period.substring(4, 6);
      if (month === '12') return `${year}年年报`;
      if (month === '09') return `${year}年三季报`;
      if (month === '06') return `${year}年半年报`;
      if (month === '03') return `${year}年一季报`;
      return `${year}年${month}月`;
    };
    
    return {
      reportPeriods: sortedPeriods.slice(0, 4).map(formatPeriod),
      latestPeriod: formatPeriod(latestPeriod),
      dataSource: 'Tushare金融数据接口',
      annDates: sortedAnnDates.slice(0, 4),
    };
  }

  /**
   * 运行Planning Agent
   */
  private async runPlanningAgent(
    data: FinancialData,
    options: AnalysisOptions
  ): Promise<Partial<PlanningResult>> {
    const prompt = `
请分析以下财报数据并制定分析计划：

公司: ${options.companyName} (${options.companyCode})
报告类型: ${options.reportType}
报告期: ${options.reportPeriod || '最新'}

利润表数据:
${JSON.stringify(data.income.slice(0, 4), null, 2)}

资产负债表数据:
${JSON.stringify(data.balance.slice(0, 4), null, 2)}

现金流量表数据:
${JSON.stringify(data.cashFlow.slice(0, 4), null, 2)}

请输出JSON格式的分析计划，包含reportType、analysisSequence、riskFlags、estimatedTime字段。
`;

    const result = await this.vectorEngine.analyzeFinancialReport(
      AGENT_PROMPTS.PLANNING,
      prompt
    );

    return this.parseJsonResult(result, 'PLANNING');
  }

  /**
   * 运行利润表分析Agent
   * 数据来源：利润表 + 财务指标（ROE/毛利率/净利率/费用率等）
   */
  private async runProfitabilityAgent(data: FinancialData): Promise<ProfitabilityResult> {
    // 提取关键财务指标用于盈利能力分析
    const finaIndicatorSummary = data.finaIndicator?.slice(0, 8).map(item => ({
      报告期: item.end_date,
      ROE: item.roe,
      加权ROE: item.roe_waa,
      ROA: item.roa,
      毛利率: item.gross_margin,
      净利率: item.netprofit_margin,
      营收增长率: item.or_yoy,
      净利润增长率: item.netprofit_yoy,
      销售费用率: item.saleexp_to_gr,
      管理费用率: item.adminexp_of_gr,
      财务费用率: item.finaexp_of_gr,
      EPS: item.eps,
      每股净资产: item.bps,
    })) || [];

    const prompt = `
请分析以下利润表数据和财务指标：

## 利润表数据
${JSON.stringify(data.income.slice(0, 8), null, 2)}

## 核心财务指标（来自Tushare财务指标接口）
${JSON.stringify(finaIndicatorSummary, null, 2)}

请结合以上数据进行深入的盈利能力分析，输出JSON格式的分析结果，包含revenueAnalysis、marginAnalysis、costStructure、sustainability字段。
注意：请重点分析ROE、毛利率、净利率的变化趋势及原因，以及费用控制情况。
`;

    const result = await this.vectorEngine.analyzeFinancialReport(
      AGENT_PROMPTS.PROFITABILITY,
      prompt
    );

    return {
      agentName: AGENT_NAMES.PROFITABILITY,
      status: 'success',
      executionTime: 0,
      timestamp: new Date(),
      ...this.parseJsonResult(result, 'PROFITABILITY'),
    } as ProfitabilityResult;
  }

  /**
   * 运行资产负债表分析Agent
   * 数据来源：资产负债表 + 财务指标（流动比率/速动比率/资产负债率等）
   */
  private async runBalanceSheetAgent(data: FinancialData): Promise<BalanceSheetResult> {
    // 提取偿债能力和运营能力指标
    const solvencyIndicators = data.finaIndicator?.slice(0, 8).map(item => ({
      报告期: item.end_date,
      流动比率: item.current_ratio,
      速动比率: item.quick_ratio,
      现金比率: item.cash_ratio,
      资产负债率: item.debt_to_assets,
      产权比率: item.debt_to_eqt,
      应收账款周转率: item.ar_turn,
      流动资产周转率: item.ca_turn,
      固定资产周转率: item.fa_turn,
      总资产周转率: item.assets_turn,
    })) || [];

    const prompt = `
请分析以下资产负债表数据和财务指标：

## 资产负债表数据
${JSON.stringify(data.balance.slice(0, 8), null, 2)}

## 偿债能力与运营能力指标（来自Tushare财务指标接口）
${JSON.stringify(solvencyIndicators, null, 2)}

请结合以上数据进行深入的资产负债分析，输出JSON格式的分析结果，包含assetQuality、leverageAnalysis、financialHealth字段。
注意：请重点分析流动性风险、偿债能力和资产运营效率。
`;

    const result = await this.vectorEngine.analyzeFinancialReport(
      AGENT_PROMPTS.BALANCE_SHEET,
      prompt
    );

    return {
      agentName: AGENT_NAMES.BALANCE_SHEET,
      status: 'success',
      executionTime: 0,
      timestamp: new Date(),
      ...this.parseJsonResult(result, 'BALANCE_SHEET'),
    } as BalanceSheetResult;
  }

  /**
   * 运行现金流量表分析Agent
   * 数据来源：现金流量表 + 财务指标（FCFF/FCFE/每股现金流等）
   */
  private async runCashFlowAgent(data: FinancialData): Promise<CashFlowResult> {
    // 提取现金流相关指标
    const cashFlowIndicators = data.finaIndicator?.slice(0, 8).map(item => ({
      报告期: item.end_date,
      每股经营现金流: item.ocfps,
      企业自由现金流FCFF: item.fcff,
      股权自由现金流FCFE: item.fcfe,
    })) || [];

    const prompt = `
请分析以下现金流量表数据和财务指标：

## 现金流量表数据
${JSON.stringify(data.cashFlow.slice(0, 8), null, 2)}

## 现金流指标（来自Tushare财务指标接口）
${JSON.stringify(cashFlowIndicators, null, 2)}

请结合以上数据进行深入的现金流分析，输出JSON格式的分析结果，包含operatingCashFlow、investingActivities、financingActivities、freeCashFlow字段。
注意：请重点分析经营现金流与净利润的匹配度、自由现金流质量。
`;

    const result = await this.vectorEngine.analyzeFinancialReport(
      AGENT_PROMPTS.CASH_FLOW,
      prompt
    );

    return {
      agentName: AGENT_NAMES.CASH_FLOW,
      status: 'success',
      executionTime: 0,
      timestamp: new Date(),
      ...this.parseJsonResult(result, 'CASH_FLOW'),
    } as CashFlowResult;
  }

  /**
   * 运行三表联动分析Agent
   */
  private async runEarningsQualityAgent(
    profitability: ProfitabilityResult,
    balanceSheet: BalanceSheetResult,
    cashFlow: CashFlowResult
  ): Promise<EarningsQualityResult> {
    const prompt = `
请结合三表分析结果，进行盈利质量分析：

利润表分析结果:
${JSON.stringify(profitability, null, 2)}

资产负债表分析结果:
${JSON.stringify(balanceSheet, null, 2)}

现金流量表分析结果:
${JSON.stringify(cashFlow, null, 2)}

请输出JSON格式的分析结果，包含profitToCashValidation、receivablesRisk、freeCashFlowAnalysis、overallQuality字段。
`;

    const result = await this.vectorEngine.analyzeFinancialReport(
      AGENT_PROMPTS.EARNINGS_QUALITY,
      prompt
    );

    return {
      agentName: AGENT_NAMES.EARNINGS_QUALITY,
      status: 'success',
      executionTime: 0,
      timestamp: new Date(),
      ...this.parseJsonResult(result, 'EARNINGS_QUALITY'),
    } as EarningsQualityResult;
  }

  /**
   * 运行风险分析Agent
   */
  private async runRiskAgent(
    balanceSheet: BalanceSheetResult,
    cashFlow: CashFlowResult,
    earningsQuality: EarningsQualityResult
  ): Promise<RiskResult> {
    const prompt = `
请基于以下分析结果进行风险评估：

资产负债表分析:
${JSON.stringify(balanceSheet, null, 2)}

现金流分析:
${JSON.stringify(cashFlow, null, 2)}

盈利质量分析:
${JSON.stringify(earningsQuality, null, 2)}

请输出JSON格式的分析结果，包含debtRisk、liquidityRisk、operationalRisk、overallRisk字段。
`;

    const result = await this.vectorEngine.analyzeFinancialReport(
      AGENT_PROMPTS.RISK,
      prompt
    );

    return {
      agentName: AGENT_NAMES.RISK,
      status: 'success',
      executionTime: 0,
      timestamp: new Date(),
      ...this.parseJsonResult(result, 'RISK'),
    } as RiskResult;
  }

  /**
   * 运行业务洞察Agent
   * 数据来源：利润表 + 主营业务构成（收入来源和业务结构分析）
   */
  private async runBusinessInsightAgent(
    data: FinancialData,
    profitability: ProfitabilityResult
  ): Promise<BusinessInsightResult> {
    // 整理主营业务构成数据 - 按报告期分组
    const mainBizByPeriod: Record<string, Array<{项目: string, 收入: number, 利润: number, 成本: number, 毛利率: string}>> = {};
    data.mainBiz?.forEach(item => {
      if (!mainBizByPeriod[item.end_date]) {
        mainBizByPeriod[item.end_date] = [];
      }
      const margin = item.bz_sales > 0 ? ((item.bz_profit / item.bz_sales) * 100).toFixed(2) + '%' : 'N/A';
      mainBizByPeriod[item.end_date].push({
        项目: item.bz_item,
        收入: item.bz_sales,
        利润: item.bz_profit,
        成本: item.bz_cost,
        毛利率: margin
      });
    });

    // 取最近3个报告期的数据
    const recentPeriods = Object.keys(mainBizByPeriod).sort().reverse().slice(0, 3);
    const mainBizSummary = recentPeriods.map(period => ({
      报告期: period,
      业务构成: mainBizByPeriod[period]
    }));

    const prompt = `
请基于财务数据和主营业务构成分析业务变化：

## 利润表分析结果
${JSON.stringify(profitability.summary || profitability, null, 2)}

## 主营业务构成（来自Tushare主营业务构成接口）
这是公司各业务板块的收入、利润、成本详细数据：
${JSON.stringify(mainBizSummary, null, 2)}

## 历史财务数据趋势
收入趋势: ${data.income.slice(0, 4).map(i => `${i.end_date}:${(i.revenue/100000000).toFixed(2)}亿`).join(' -> ')}
利润趋势: ${data.income.slice(0, 4).map(i => `${i.end_date}:${(i.n_income/100000000).toFixed(2)}亿`).join(' -> ')}

请输出JSON格式的分析结果，包含channelAnalysis、productStructure、industryPosition、keyFindings字段。
**重点分析**：
1. 各业务板块的收入占比和变化趋势
2. 各业务的毛利率差异和盈利能力
3. 核心业务与新兴业务的发展情况
4. 业务结构优化的方向和潜力
`;

    const result = await this.vectorEngine.analyzeFinancialReport(
      AGENT_PROMPTS.BUSINESS_INSIGHT,
      prompt
    );

    return {
      agentName: AGENT_NAMES.BUSINESS_INSIGHT,
      status: 'success',
      executionTime: 0,
      timestamp: new Date(),
      ...this.parseJsonResult(result, 'BUSINESS_INSIGHT'),
    } as BusinessInsightResult;
  }

  /**
   * 运行商业模式分析Agent
   * 数据来源：业务洞察结果 + 主营业务构成（深入分析商业模式和护城河）
   */
  private async runBusinessModelAgent(
    businessInsight: BusinessInsightResult,
    mainBiz?: MainBizData[]
  ): Promise<BusinessModelResult> {
    // 整理主营业务数据用于商业模式分析
    const mainBizAnalysis = mainBiz?.slice(0, 20).map(item => ({
      报告期: item.end_date,
      业务项目: item.bz_item,
      收入_亿元: (item.bz_sales / 100000000).toFixed(2),
      利润_亿元: (item.bz_profit / 100000000).toFixed(2),
      毛利率: item.bz_sales > 0 ? ((item.bz_profit / item.bz_sales) * 100).toFixed(2) + '%' : 'N/A'
    })) || [];

    const prompt = `
请基于业务洞察和主营业务构成深入分析商业模式：

## 业务洞察分析结果
${JSON.stringify(businessInsight.summary || businessInsight, null, 2)}

## 主营业务构成详情（来自Tushare主营业务构成接口）
${JSON.stringify(mainBizAnalysis, null, 2)}

请输出JSON格式的分析结果，包含coreModel、competitiveAdvantage、cultureAnalysis、sustainability字段。

**重点分析**：
1. **收入来源分析**：各业务板块的收入贡献和盈利能力
2. **商业模式特征**：是产品型、服务型、平台型还是混合型
3. **护城河评估**：品牌、渠道、规模、技术等竞争壁垒
4. **定价能力**：从各业务毛利率分析定价能力和议价权
5. **业务协同**：各业务板块之间的协同效应
`;

    const result = await this.vectorEngine.analyzeFinancialReport(
      AGENT_PROMPTS.BUSINESS_MODEL,
      prompt
    );

    return {
      agentName: AGENT_NAMES.BUSINESS_MODEL,
      status: 'success',
      executionTime: 0,
      timestamp: new Date(),
      ...this.parseJsonResult(result, 'BUSINESS_MODEL'),
    } as BusinessModelResult;
  }

  /**
   * 运行业绩预测Agent
   * 数据来源：盈利分析 + 业务洞察 + 业绩预告 + 业绩快报（管理层预期）
   */
  private async runForecastAgent(
    profitability: ProfitabilityResult,
    businessInsight: BusinessInsightResult,
    forecast?: ForecastData[],
    express?: ExpressData[],
    finaIndicator?: FinaIndicatorData[]
  ): Promise<ForecastResult> {
    // 整理业绩预告数据（管理层对未来业绩的预期）
    const forecastSummary = forecast?.slice(0, 5).map(item => ({
      公告日期: item.ann_date,
      报告期: item.end_date,
      预告类型: item.type,
      预计净利润变动幅度: `${item.p_change_min}% ~ ${item.p_change_max}%`,
      预计净利润_万元: `${item.net_profit_min} ~ ${item.net_profit_max}`,
      上年同期净利润_万元: item.last_parent_net,
      业绩摘要: item.summary,
      变动原因: item.change_reason,
    })) || [];

    // 整理业绩快报数据（正式报告前的业绩快照）
    const expressSummary = express?.slice(0, 3).map(item => ({
      公告日期: item.ann_date,
      报告期: item.end_date,
      营业收入_亿元: (item.revenue / 100000000).toFixed(2),
      营业利润_亿元: (item.operate_profit / 100000000).toFixed(2),
      净利润_亿元: (item.n_income / 100000000).toFixed(2),
      稀释EPS: item.diluted_eps,
      净资产收益率: item.diluted_roe,
      业绩说明: item.perf_summary,
    })) || [];

    // 提取增长率指标
    const growthIndicators = finaIndicator?.slice(0, 4).map(item => ({
      报告期: item.end_date,
      营收同比增长率: item.or_yoy,
      净利润同比增长率: item.netprofit_yoy,
      营业利润同比增长率: item.op_yoy,
    })) || [];

    const prompt = `
请基于以下分析数据进行业绩预测：

## 盈利能力分析结果
${JSON.stringify(profitability.summary || profitability, null, 2)}

## 业务洞察分析结果
${JSON.stringify(businessInsight.summary || businessInsight, null, 2)}

## 最新业绩预告（来自Tushare业绩预告接口）
**这是公司管理层发布的官方业绩预期，是最重要的参考依据：**
${forecastSummary.length > 0 ? JSON.stringify(forecastSummary, null, 2) : '暂无业绩预告数据'}

## 业绩快报（来自Tushare业绩快报接口）
**这是正式财报发布前的业绩快照：**
${expressSummary.length > 0 ? JSON.stringify(expressSummary, null, 2) : '暂无业绩快报数据'}

## 历史增长率趋势
${JSON.stringify(growthIndicators, null, 2)}

请输出JSON格式的预测结果，包含assumptions、revenueForecast、profitForecast、confidence、risks、caveats字段。

**重点分析**：
1. **结合业绩预告**：管理层的业绩预期是最权威的参考，请重点参考
2. **预告类型解读**：预增/略增/扭亏/续盈等类型的含义
3. **变动原因分析**：业绩变动的核心驱动因素
4. **短期vs中期预测**：区分下一季度和未来1-3年的预测
5. **情景分析**：乐观、基准、悲观三种情景的概率评估
`;

    const result = await this.vectorEngine.analyzeFinancialReport(
      AGENT_PROMPTS.FORECAST,
      prompt
    );

    return {
      agentName: AGENT_NAMES.FORECAST,
      status: 'success',
      executionTime: 0,
      timestamp: new Date(),
      ...this.parseJsonResult(result, 'FORECAST'),
    } as ForecastResult;
  }

  /**
   * 运行估值评估Agent
   */
  private async runValuationAgent(
    financialData: FinancialData,
    profitabilityResult: ProfitabilityResult,
    balanceSheetResult: BalanceSheetResult
  ): Promise<ValuationResult> {
    // 准备估值数据
    const dailyBasic = financialData.dailyBasic || [];
    const latestDaily = dailyBasic[0] || {};
    const finaIndicator = financialData.finaIndicator || [];
    const latestFina = finaIndicator[0] || {};

    // 计算历史PE/PB/PS统计（如果有多日数据）
    const peValues = dailyBasic.slice(0, 30).map(d => d.pe_ttm).filter(v => v && v > 0);
    const pbValues = dailyBasic.slice(0, 30).map(d => d.pb).filter(v => v && v > 0);
    const psValues = dailyBasic.slice(0, 30).map(d => d.ps_ttm).filter(v => v && v > 0);
    
    const avgPE = peValues.length > 0 ? (peValues.reduce((a, b) => a + b, 0) / peValues.length).toFixed(2) : '数据不足';
    const avgPB = pbValues.length > 0 ? (pbValues.reduce((a, b) => a + b, 0) / pbValues.length).toFixed(2) : '数据不足';
    const avgPS = psValues.length > 0 ? (psValues.reduce((a, b) => a + b, 0) / psValues.length).toFixed(2) : '数据不足';

    const prompt = `
请对该公司进行全面的估值评估：

## 当前估值数据（最新交易日）
- **交易日期**: ${latestDaily.trade_date || '未知'}
- **收盘价**: ${latestDaily.close || '未知'}
- **PE (TTM)**: ${latestDaily.pe_ttm || '未知'}
- **PB**: ${latestDaily.pb || '未知'}
- **PS (TTM)**: ${latestDaily.ps_ttm || '未知'}
- **换手率**: ${latestDaily.turnover_rate || '未知'}%
- **量比**: ${latestDaily.volume_ratio || '未知'}
- **总市值**: ${latestDaily.total_mv ? (latestDaily.total_mv / 10000).toFixed(2) + '亿元' : '未知'}
- **流通市值**: ${latestDaily.circ_mv ? (latestDaily.circ_mv / 10000).toFixed(2) + '亿元' : '未知'}
- **股息率 (TTM)**: ${latestDaily.dv_ttm || '未知'}%

## 近30日估值均值
- **平均PE**: ${avgPE}
- **平均PB**: ${avgPB}
- **平均PS**: ${avgPS}

## 财务指标数据
- **ROE**: ${latestFina.roe || '未知'}%
- **ROA**: ${latestFina.roa || '未知'}%
- **EPS**: ${latestFina.eps || '未知'}元
- **BPS (每股净资产)**: ${latestFina.bps || '未知'}元
- **毛利率**: ${latestFina.grossprofit_margin || '未知'}%
- **净利率**: ${latestFina.netprofit_margin || '未知'}%

## 盈利能力分析结果（参考）
${JSON.stringify(profitabilityResult?.summary || {}, null, 2)}

## 资产负债分析结果（参考）
${JSON.stringify(balanceSheetResult?.summary || {}, null, 2)}

请输出JSON格式的估值评估结果，包含summary、relativeValuation、intrinsicValue、marketSentiment、investmentImplication、risks、catalysts字段。

**分析重点**：
1. **相对估值**：PE/PB/PS当前值与历史、行业的对比分析
2. **内在价值**：基于盈利能力估算合理估值区间
3. **市场情绪**：换手率和量比反映的市场关注度
4. **买入建议**：当前价位是否具有吸引力
`;

    const result = await this.vectorEngine.analyzeFinancialReport(
      AGENT_PROMPTS.VALUATION,
      prompt
    );

    return {
      agentName: AGENT_NAMES.VALUATION,
      status: 'success',
      executionTime: 0,
      timestamp: new Date(),
      ...this.parseJsonResult(result, 'VALUATION'),
    } as ValuationResult;
  }

  /**
   * 运行最终结论Agent
   */
  private async runFinalConclusionAgent(allResults: {
    profitabilityResult: ProfitabilityResult;
    balanceSheetResult: BalanceSheetResult;
    cashFlowResult: CashFlowResult;
    earningsQualityResult: EarningsQualityResult;
    riskResult: RiskResult;
    businessInsightResult: BusinessInsightResult;
    businessModelResult?: BusinessModelResult;
    forecastResult?: ForecastResult;
    valuationResult?: ValuationResult;
  }): Promise<FinalConclusionResult> {
    const prompt = `
请综合以下所有分析结果（包括估值评估），给出最终投资结论：

${JSON.stringify(allResults, null, 2)}

请输出JSON格式的最终结论，包含companyQuality、investmentValue、riskAssessment、recommendation、keyTakeaways字段。
特别注意：在investmentValue中的valuationAssessment字段需结合估值评估结果给出准确判断。
`;

    const result = await this.vectorEngine.analyzeFinancialReport(
      AGENT_PROMPTS.FINAL_CONCLUSION,
      prompt
    );

    return {
      agentName: AGENT_NAMES.FINAL_CONCLUSION,
      status: 'success',
      executionTime: 0,
      timestamp: new Date(),
      ...this.parseJsonResult(result, 'FINAL_CONCLUSION'),
    } as FinalConclusionResult;
  }

  /**
   * 解析JSON结果
   */
  private parseJsonResult(result: string, agentName: string): Record<string, unknown> {
    try {
      // 尝试直接解析
      return JSON.parse(result);
    } catch {
      // 尝试提取JSON块
      const jsonMatch = result.match(/```json\n?([\s\S]*?)\n?```/);
      if (jsonMatch) {
        try {
          return JSON.parse(jsonMatch[1]);
        } catch {
          console.error(`Failed to parse JSON from ${agentName}:`, result);
        }
      }
      
      // 尝试查找JSON对象
      const objMatch = result.match(/\{[\s\S]*\}/);
      if (objMatch) {
        try {
          return JSON.parse(objMatch[0]);
        } catch {
          console.error(`Failed to parse JSON object from ${agentName}:`, result);
        }
      }

      return { rawResult: result };
    }
  }

  /**
   * 标记Agent完成
   */
  private markCompleted(agentName: string): void {
    this.completedAgents.push(agentName);
    this.reportProgress(AGENT_NAMES[agentName as keyof typeof AGENT_NAMES] || agentName);
  }

  /**
   * 报告进度
   */
  private reportProgress(currentPhase: string): void {
    if (this.onProgress) {
      this.onProgress({
        currentPhase,
        completedAgents: [...this.completedAgents],
        totalAgents: this.totalAgents,
        percentage: Math.round((this.completedAgents.length / this.totalAgents) * 100),
      });
    }
  }
}

// 创建编排器实例的工厂函数
export function createOrchestrator(config: OrchestratorConfig): AnalysisOrchestrator {
  return new AnalysisOrchestrator(config);
}
