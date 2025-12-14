// PDF 报告导出服务
// 生成财报分析的 HTML 报告，可用于打印或转换为 PDF

import type { AnalysisReport, FinalConclusionResult } from '../types';

export interface PDFReportOptions {
  companyName: string;
  companyCode: string;
  reportDate: string;
  includeCharts?: boolean;
  includeComic?: boolean;
}

/**
 * 生成可打印的 HTML 报告
 * 浏览器端可以使用 window.print() 打印为 PDF
 */
export function generatePrintableReport(
  report: Partial<AnalysisReport>,
  options: PDFReportOptions
): string {
  const conclusion = report.finalConclusion;
  const profitability = report.profitabilityResult;
  const risk = report.riskResult;
  const balanceSheet = report.balanceSheetResult;
  const cashFlow = report.cashFlowResult;
  
  return `
<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${options.companyName} 财报分析报告 - Genspark</title>
  <style>
    * {
      margin: 0;
      padding: 0;
      box-sizing: border-box;
    }
    
    body {
      font-family: 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif;
      line-height: 1.6;
      color: #333;
      background: #fff;
      padding: 40px;
      max-width: 800px;
      margin: 0 auto;
    }
    
    @media print {
      body {
        padding: 20px;
        font-size: 12px;
      }
      .no-print {
        display: none;
      }
      .page-break {
        page-break-before: always;
      }
    }
    
    .header {
      text-align: center;
      border-bottom: 3px solid #d4af37;
      padding-bottom: 20px;
      margin-bottom: 30px;
    }
    
    .logo {
      font-size: 24px;
      font-weight: bold;
      color: #d4af37;
      margin-bottom: 10px;
    }
    
    h1 {
      font-size: 28px;
      color: #1a1a2e;
      margin-bottom: 10px;
    }
    
    .meta {
      color: #666;
      font-size: 14px;
    }
    
    h2 {
      font-size: 20px;
      color: #1a1a2e;
      border-left: 4px solid #d4af37;
      padding-left: 12px;
      margin: 30px 0 15px;
    }
    
    h3 {
      font-size: 16px;
      color: #444;
      margin: 20px 0 10px;
    }
    
    .summary-box {
      background: linear-gradient(135deg, #1a1a2e 0%, #2a2a4e 100%);
      color: #fff;
      padding: 25px;
      border-radius: 12px;
      margin: 20px 0;
    }
    
    .summary-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 15px;
      text-align: center;
    }
    
    .summary-item {
      padding: 15px;
      background: rgba(255,255,255,0.1);
      border-radius: 8px;
    }
    
    .summary-value {
      font-size: 28px;
      font-weight: bold;
      color: #d4af37;
    }
    
    .summary-label {
      font-size: 12px;
      color: #aaa;
      margin-top: 5px;
    }
    
    .card {
      background: #f9f9f9;
      border: 1px solid #eee;
      border-radius: 8px;
      padding: 20px;
      margin: 15px 0;
    }
    
    .card-title {
      font-weight: bold;
      color: #d4af37;
      margin-bottom: 10px;
    }
    
    .risk-indicator {
      display: inline-block;
      padding: 4px 12px;
      border-radius: 20px;
      font-size: 12px;
      font-weight: bold;
    }
    
    .risk-low { background: #d4edda; color: #155724; }
    .risk-moderate { background: #fff3cd; color: #856404; }
    .risk-high { background: #f8d7da; color: #721c24; }
    .risk-critical { background: #721c24; color: #fff; }
    
    .recommendation {
      text-align: center;
      padding: 30px;
      background: #f5f5f5;
      border-radius: 12px;
      margin: 30px 0;
    }
    
    .rec-action {
      font-size: 32px;
      font-weight: bold;
      margin-bottom: 10px;
    }
    
    .rec-buy { color: #28a745; }
    .rec-hold { color: #ffc107; }
    .rec-sell { color: #dc3545; }
    
    .takeaways {
      background: #fff8e1;
      border-left: 4px solid #d4af37;
      padding: 20px;
      margin: 20px 0;
    }
    
    .takeaways ul {
      margin-left: 20px;
    }
    
    .takeaways li {
      margin: 8px 0;
    }
    
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 15px 0;
    }
    
    th, td {
      padding: 10px;
      text-align: left;
      border-bottom: 1px solid #eee;
    }
    
    th {
      background: #f5f5f5;
      font-weight: bold;
    }
    
    .footer {
      margin-top: 50px;
      padding-top: 20px;
      border-top: 1px solid #eee;
      text-align: center;
      color: #999;
      font-size: 12px;
    }
    
    .print-btn {
      background: #d4af37;
      color: #1a1a2e;
      border: none;
      padding: 12px 30px;
      font-size: 16px;
      font-weight: bold;
      border-radius: 8px;
      cursor: pointer;
      margin: 20px auto;
      display: block;
    }
    
    .print-btn:hover {
      background: #c4a030;
    }
  </style>
</head>
<body>
  <div class="header">
    <div class="logo">📊 Genspark 财报分析</div>
    <h1>${options.companyName} (${options.companyCode})</h1>
    <div class="meta">
      财报分析报告 | 生成日期: ${options.reportDate}
    </div>
  </div>
  
  <button class="print-btn no-print" onclick="window.print()">
    🖨️ 打印 / 导出 PDF
  </button>
  
  <!-- 投资建议摘要 -->
  <div class="summary-box">
    <div class="summary-grid">
      <div class="summary-item">
        <div class="summary-value">${conclusion?.companyQuality?.score || '--'}</div>
        <div class="summary-label">综合评分</div>
      </div>
      <div class="summary-item">
        <div class="summary-value">${formatRecommendation(conclusion?.recommendation?.action)}</div>
        <div class="summary-label">投资建议</div>
      </div>
      <div class="summary-item">
        <div class="summary-value">${formatInvestor(conclusion?.recommendation?.targetInvestor)}</div>
        <div class="summary-label">适合投资者</div>
      </div>
      <div class="summary-item">
        <div class="summary-value">${formatValuation(conclusion?.investmentValue?.valuationAssessment)}</div>
        <div class="summary-label">估值评估</div>
      </div>
    </div>
  </div>
  
  <!-- 投资建议 -->
  <div class="recommendation">
    <div class="rec-action ${getRecClass(conclusion?.recommendation?.action)}">
      ${formatRecommendation(conclusion?.recommendation?.action)}
    </div>
    <p>${conclusion?.recommendation?.summary || ''}</p>
  </div>
  
  <!-- 关键要点 -->
  ${conclusion?.keyTakeaways?.length ? `
  <div class="takeaways">
    <h3>📌 关键要点</h3>
    <ul>
      ${conclusion.keyTakeaways.map(item => `<li>${item}</li>`).join('')}
    </ul>
  </div>
  ` : ''}
  
  <!-- 盈利能力分析 -->
  <h2>💰 盈利能力分析</h2>
  <div class="card">
    <div class="card-title">收入分析</div>
    <p>趋势: ${formatTrend(profitability?.revenueAnalysis?.trend)} | 
       增长率: ${profitability?.revenueAnalysis?.growthRate || '--'}%</p>
    <p>${profitability?.revenueAnalysis?.analysis || '暂无分析'}</p>
  </div>
  <div class="card">
    <div class="card-title">利润率分析</div>
    <p>毛利率趋势: ${formatTrend(profitability?.marginAnalysis?.grossMarginTrend)} | 
       净利率趋势: ${formatTrend(profitability?.marginAnalysis?.netMarginTrend)}</p>
    <p>${profitability?.marginAnalysis?.analysis || ''}</p>
  </div>
  <div class="card">
    <div class="card-title">盈利可持续性</div>
    <p>评分: ${profitability?.sustainability?.score || '--'}/100</p>
    <p>${profitability?.sustainability?.conclusion || ''}</p>
  </div>
  
  <div class="page-break"></div>
  
  <!-- 风险评估 -->
  <h2>⚠️ 风险评估</h2>
  <table>
    <tr>
      <th>风险类型</th>
      <th>风险等级</th>
      <th>说明</th>
    </tr>
    <tr>
      <td>负债风险</td>
      <td><span class="risk-indicator ${getRiskClass(risk?.debtRisk?.level)}">${formatRiskLevel(risk?.debtRisk?.level)}</span></td>
      <td>资产负债率: ${risk?.debtRisk?.debtToAssetRatio || '--'}%</td>
    </tr>
    <tr>
      <td>流动性风险</td>
      <td><span class="risk-indicator ${getRiskClass(risk?.liquidityRisk?.level)}">${formatRiskLevel(risk?.liquidityRisk?.level)}</span></td>
      <td>流动比率: ${risk?.liquidityRisk?.currentRatio || '--'}</td>
    </tr>
    <tr>
      <td>运营风险</td>
      <td><span class="risk-indicator ${getRiskClass(risk?.operationalRisk?.level)}">${formatRiskLevel(risk?.operationalRisk?.level)}</span></td>
      <td>${risk?.operationalRisk?.factors?.join(', ') || '--'}</td>
    </tr>
  </table>
  <div class="card">
    <div class="card-title">综合风险评估</div>
    <p>风险评分: ${risk?.overallRisk?.score || '--'}/100 | 
       等级: <span class="risk-indicator ${getRiskClass(risk?.overallRisk?.grade)}">${formatRiskGrade(risk?.overallRisk?.grade)}</span></p>
    ${risk?.overallRisk?.recommendations?.length ? `
    <p><strong>风险提示:</strong></p>
    <ul>
      ${risk.overallRisk.recommendations.map(r => `<li>${r}</li>`).join('')}
    </ul>
    ` : ''}
  </div>
  
  <!-- 资产负债分析 -->
  <h2>📊 资产负债分析</h2>
  <div class="card">
    <div class="card-title">资产质量</div>
    <p>现金状况: ${formatCashPosition(balanceSheet?.assetQuality?.cashPosition)} | 
       应收账款风险: ${formatRiskLevel(balanceSheet?.assetQuality?.receivablesRisk)}</p>
    <p>${balanceSheet?.assetQuality?.analysis || ''}</p>
  </div>
  <div class="card">
    <div class="card-title">杠杆分析</div>
    <p>负债水平: ${formatDebtLevel(balanceSheet?.leverageAnalysis?.debtLevel)} | 
       利息保障倍数: ${balanceSheet?.leverageAnalysis?.interestCoverage || '--'}</p>
    <p>${balanceSheet?.leverageAnalysis?.analysis || ''}</p>
  </div>
  
  <!-- 现金流分析 -->
  <h2>💵 现金流分析</h2>
  <div class="card">
    <div class="card-title">经营现金流</div>
    <p>质量: ${formatCFQuality(cashFlow?.operatingCashFlow?.quality)} | 
       利润转化率: ${cashFlow?.operatingCashFlow?.profitConversion || '--'}%</p>
    <p>${cashFlow?.operatingCashFlow?.analysis || ''}</p>
  </div>
  <div class="card">
    <div class="card-title">自由现金流</div>
    <p>趋势: ${cashFlow?.freeCashFlow?.trend === 'positive' ? '正向' : '负向'}</p>
    <p>${cashFlow?.freeCashFlow?.analysis || ''}</p>
  </div>
  
  <!-- 公司质量总结 -->
  <h2>🏆 公司质量总结</h2>
  <div class="card">
    <p><strong>健康状况:</strong> ${conclusion?.companyQuality?.isHealthy ? '✅ 健康' : '⚠️ 需要关注'}</p>
    <p>${conclusion?.companyQuality?.summary || ''}</p>
  </div>
  <div class="card">
    <p><strong>投资价值:</strong> ${conclusion?.investmentValue?.hasLongTermValue ? '✅ 具有长期价值' : '⚠️ 价值有待验证'}</p>
    <p>${conclusion?.investmentValue?.summary || ''}</p>
  </div>
  <div class="card">
    <p><strong>风险评估:</strong> ${conclusion?.riskAssessment?.isAcceptable ? '✅ 风险可接受' : '⚠️ 风险较高'}</p>
    ${conclusion?.riskAssessment?.mainRisks?.length ? `
    <p>主要风险: ${conclusion.riskAssessment.mainRisks.join(', ')}</p>
    ` : ''}
    <p>${conclusion?.riskAssessment?.summary || ''}</p>
  </div>
  
  <div class="footer">
    <p>本报告由 Genspark AI 财报分析系统自动生成</p>
    <p>报告仅供参考，不构成投资建议。投资有风险，入市需谨慎。</p>
    <p>© ${new Date().getFullYear()} Genspark Financial Analysis</p>
  </div>
</body>
</html>
  `;
}

// 辅助函数
function formatRecommendation(action?: string): string {
  const map: Record<string, string> = {
    strong_buy: '强烈买入',
    buy: '买入',
    hold: '持有',
    sell: '卖出',
    strong_sell: '强烈卖出',
  };
  return map[action || ''] || '--';
}

function formatInvestor(type?: string): string {
  const map: Record<string, string> = {
    conservative: '稳健型',
    growth: '成长型',
    aggressive: '激进型',
  };
  return map[type || ''] || '--';
}

function formatValuation(val?: string): string {
  const map: Record<string, string> = {
    undervalued: '低估',
    fair: '合理',
    overvalued: '高估',
  };
  return map[val || ''] || '--';
}

function getRecClass(action?: string): string {
  if (action === 'strong_buy' || action === 'buy') return 'rec-buy';
  if (action === 'hold') return 'rec-hold';
  return 'rec-sell';
}

function formatTrend(trend?: string): string {
  const map: Record<string, string> = {
    growing: '📈 增长',
    stable: '➡️ 稳定',
    declining: '📉 下降',
    improving: '📈 改善',
  };
  return map[trend || ''] || '--';
}

function formatRiskLevel(level?: string): string {
  const map: Record<string, string> = {
    low: '低',
    moderate: '中等',
    high: '高',
    critical: '严重',
  };
  return map[level || ''] || '--';
}

function getRiskClass(level?: string): string {
  if (level === 'low') return 'risk-low';
  if (level === 'moderate') return 'risk-moderate';
  if (level === 'high') return 'risk-high';
  if (level === 'critical') return 'risk-critical';
  return '';
}

function formatRiskGrade(grade?: string): string {
  const map: Record<string, string> = {
    safe: '安全',
    moderate: '中等',
    risky: '有风险',
    dangerous: '危险',
  };
  return map[grade || ''] || '--';
}

function formatCashPosition(pos?: string): string {
  const map: Record<string, string> = {
    strong: '充裕',
    adequate: '适中',
    weak: '不足',
  };
  return map[pos || ''] || '--';
}

function formatDebtLevel(level?: string): string {
  const map: Record<string, string> = {
    safe: '安全',
    moderate: '适中',
    high: '较高',
    dangerous: '危险',
  };
  return map[level || ''] || '--';
}

function formatCFQuality(quality?: string): string {
  const map: Record<string, string> = {
    excellent: '优秀',
    good: '良好',
    weak: '一般',
    poor: '较差',
  };
  return map[quality || ''] || '--';
}

export class PDFService {
  /**
   * 生成报告 HTML
   */
  generateReport(report: Partial<AnalysisReport>, options: PDFReportOptions): string {
    return generatePrintableReport(report, options);
  }
}

export function createPDFService(): PDFService {
  return new PDFService();
}
