// 多Agent编排器 - DAG混合编排实现
import { VectorEngineService } from '../services/vectorengine';
import { TushareService, IncomeData, BalanceData, CashFlowData } from '../services/tushare';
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

    // 5. Phase 3: 可选执行
    let businessModelResult: BusinessModelResult | undefined;
    let forecastResult: ForecastResult | undefined;

    if (options.includeBusinessModel) {
      this.reportProgress('商业模式分析');
      businessModelResult = await this.runBusinessModelAgent(businessInsightResult);
      this.markCompleted('BUSINESS_MODEL');
    }

    if (options.includeForecast) {
      this.reportProgress('业绩预测');
      forecastResult = await this.runForecastAgent(
        profitabilityResult,
        businessInsightResult
      );
      this.markCompleted('FORECAST');
    }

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
      finalConclusion,
    };
  }

  /**
   * 获取财务数据
   */
  private async fetchFinancialData(tsCode: string, period?: string): Promise<FinancialData> {
    const [income, balance, cashFlow] = await Promise.all([
      this.tushare.getIncomeStatement(tsCode, period),
      this.tushare.getBalanceSheet(tsCode, period),
      this.tushare.getCashFlow(tsCode, period),
    ]);

    return { income, balance, cashFlow };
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
   */
  private async runProfitabilityAgent(data: FinancialData): Promise<ProfitabilityResult> {
    const prompt = `
请分析以下利润表数据：

${JSON.stringify(data.income, null, 2)}

请输出JSON格式的分析结果，包含revenueAnalysis、marginAnalysis、costStructure、sustainability字段。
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
   */
  private async runBalanceSheetAgent(data: FinancialData): Promise<BalanceSheetResult> {
    const prompt = `
请分析以下资产负债表数据：

${JSON.stringify(data.balance, null, 2)}

请输出JSON格式的分析结果，包含assetQuality、leverageAnalysis、financialHealth字段。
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
   */
  private async runCashFlowAgent(data: FinancialData): Promise<CashFlowResult> {
    const prompt = `
请分析以下现金流量表数据：

${JSON.stringify(data.cashFlow, null, 2)}

请输出JSON格式的分析结果，包含operatingCashFlow、investingActivities、financingActivities、freeCashFlow字段。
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
   */
  private async runBusinessInsightAgent(
    data: FinancialData,
    profitability: ProfitabilityResult
  ): Promise<BusinessInsightResult> {
    const prompt = `
请基于财务数据分析业务变化：

利润表分析结果:
${JSON.stringify(profitability, null, 2)}

历史财务数据趋势:
收入趋势: ${data.income.map(i => i.revenue).join(' -> ')}
利润趋势: ${data.income.map(i => i.n_income).join(' -> ')}

请输出JSON格式的分析结果，包含channelAnalysis、productStructure、industryPosition、keyFindings字段。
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
   */
  private async runBusinessModelAgent(
    businessInsight: BusinessInsightResult
  ): Promise<BusinessModelResult> {
    const prompt = `
请基于业务洞察分析商业模式：

${JSON.stringify(businessInsight, null, 2)}

请输出JSON格式的分析结果，包含coreModel、competitiveAdvantage、cultureAnalysis、sustainability字段。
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
   */
  private async runForecastAgent(
    profitability: ProfitabilityResult,
    businessInsight: BusinessInsightResult
  ): Promise<ForecastResult> {
    const prompt = `
请基于以下分析进行业绩预测：

利润分析:
${JSON.stringify(profitability, null, 2)}

业务洞察:
${JSON.stringify(businessInsight, null, 2)}

请输出JSON格式的预测结果，包含assumptions、revenueForecast、profitForecast、confidence、risks、caveats字段。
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
  }): Promise<FinalConclusionResult> {
    const prompt = `
请综合以下所有分析结果，给出最终投资结论：

${JSON.stringify(allResults, null, 2)}

请输出JSON格式的最终结论，包含companyQuality、investmentValue、riskAssessment、recommendation、keyTakeaways字段。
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
