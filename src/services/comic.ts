// AI 漫画生成服务 - 使用 VectorEngine API (Gemini)
// 将财报分析结果转化为拟人化商业插画风格漫画
// 支持IP角色系统（默认使用哪吒电影角色）
// 支持长图文格式输出

import { COMIC_PROMPTS } from '../agents/prompts';
import type { AnalysisReport, ComicData, ComicPanel, IPCharacter, ComicGenerationOptions, ScrollComicData } from '../types';
import { characterService, NEZHA_CHARACTERS, DEFAULT_CHARACTER_ID } from './characters';

// 图片生成模型
// 可选模型：
// - 'gemini-3-pro-image-preview': 高质量，VectorEngine API 支持
// - 'flux-schnell': 快速但 VectorEngine 不支持 (503错误)
// - 'dall-e-3': 需要单独的 OpenAI API Key
const IMAGE_MODEL = 'gemini-3-pro-image-preview';  // 恢复使用 Gemini 模型
const SCRIPT_MODEL = 'gemini-2.5-flash';

export interface ComicGenerationConfig {
  apiKey: string;
  style?: 'business' | 'modern' | 'classic' | 'nezha' | 'custom';
  minPanels?: number;
  maxPanels?: number;
  // IP角色配置
  characterSetId?: string;        // 角色集ID（默认：nezha-movie）
  mainCharacterId?: string;       // 主角ID（默认：nezha）
  customCharacter?: IPCharacter;  // 自定义角色
  // 输出格式
  outputFormat?: 'grid' | 'vertical-scroll';  // 网格/长图滚动
}

export interface ComicScript {
  title: string;
  theme: string;
  mainCharacter: {
    name: string;
    description: string;
    personality: string;
  };
  panels: Array<{
    panelNumber: number;
    scene: string;
    action: string;
    dialogue?: string;
    caption: string;
    visualMetaphor: string;
    imagePrompt: string;
    mood: string;
  }>;
  financialHighlights: string[];
  investmentMessage: string;
}

export interface ComicGenerationResult {
  success: boolean;
  comic?: ComicData | ScrollComicData;
  script?: ComicScript;
  error?: string;
  // 新增：长图文HTML
  scrollHtml?: string;
}

// 固定8格漫画面板 - 展示各Agent分析结果
// 8格分别对应不同的分析Agent：
// 1. 公司介绍 - 基本信息
// 2. PROFITABILITY - 盈利能力分析
// 3. BALANCE_SHEET - 资产负债分析
// 4. CASH_FLOW - 现金流分析
// 5. EARNINGS_QUALITY - 盈利质量评估
// 6. RISK - 风险评估
// 7. BUSINESS_INSIGHT - 业务洞察
// 8. FINAL_CONCLUSION - 投资结论
function determinePanelCount(_report: Partial<AnalysisReport>): { min: number; max: number; recommended: number } {
  // 固定8格，展示完整的Agent分析结果
  return {
    min: 8,
    max: 8,
    recommended: 8
  };
}

export class ComicService {
  private apiKey: string;
  private baseUrl = 'https://api.vectorengine.ai/v1';
  private currentCharacter: IPCharacter | null = null;
  
  constructor(apiKey: string) {
    this.apiKey = apiKey;
  }

  /**
   * 获取推荐的面板数量
   */
  getRecommendedPanelCount(report: Partial<AnalysisReport>): number {
    return determinePanelCount(report).recommended;
  }

  /**
   * 获取当前使用的IP角色
   */
  private getIPCharacter(config: Partial<ComicGenerationConfig>): IPCharacter {
    // 1. 优先使用自定义角色
    if (config.customCharacter) {
      return config.customCharacter;
    }
    
    // 2. 使用指定的角色集和角色ID
    if (config.characterSetId && config.mainCharacterId) {
      const character = characterService.getCharacter(config.characterSetId, config.mainCharacterId);
      if (character) return character;
    }
    
    // 3. 默认使用哪吒角色
    return characterService.getDefaultCharacter();
  }
  
  /**
   * 生成财报漫画 - 完整流程（支持IP角色和长图文）
   */
  async generateComic(
    report: Partial<AnalysisReport>,
    config: Partial<ComicGenerationConfig> = {}
  ): Promise<ComicGenerationResult> {
    try {
      // 0. 获取IP角色
      this.currentCharacter = this.getIPCharacter(config);
      console.log(`[Comic] Using character: ${this.currentCharacter.name} (${this.currentCharacter.id})`);
      
      // 1. 智能确定面板数量（根据分析内容动态调整）
      const panelRange = determinePanelCount(report);
      // 使用推荐数量，除非用户明确指定
      const targetPanels = config.minPanels || config.maxPanels 
        ? Math.max(
            config.minPanels || panelRange.min,
            Math.min(config.maxPanels || panelRange.max, 8)
          )
        : panelRange.recommended;
      
      console.log(`[Comic] Generating ${targetPanels} panels for ${report.companyName}`);
      console.log(`[Comic] Panel range: min=${panelRange.min}, max=${panelRange.max}, recommended=${panelRange.recommended}`);
      
      // 2. 生成漫画脚本（使用深度分析数据 + IP角色）
      const script = await this.generateComicScriptWithCharacter(report, targetPanels, this.currentCharacter);
      if (!script) {
        return { success: false, error: '生成漫画脚本失败' };
      }
      
      console.log(`[Comic] Script generated with ${script.panels.length} panels`);
      console.log(`[Comic] Main character: ${script.mainCharacter?.name || 'Unknown'}`);
      
      // 3. 并行生成图片（分批执行，避免API限制）
      const panels: ComicPanel[] = [];
      const batchSize = 4; // 每批4个，8张图分2批
      
      for (let batchStart = 0; batchStart < script.panels.length; batchStart += batchSize) {
        const batchEnd = Math.min(batchStart + batchSize, script.panels.length);
        const batchPanels = script.panels.slice(batchStart, batchEnd);
        const batchNumber = Math.floor(batchStart / batchSize) + 1;
        const totalBatches = Math.ceil(script.panels.length / batchSize);
        
        console.log(`[Comic] Processing batch ${batchNumber}/${totalBatches}, panels ${batchStart + 1}-${batchEnd}...`);
        
        // 创建当前批次的Promise
        const batchPromises = batchPanels.map(async (panelScript, batchIndex) => {
          const globalIndex = batchStart + batchIndex;
          console.log(`[Comic] Generating image for panel ${globalIndex + 1}/${script.panels.length}...`);
          
          // 使用IP角色构建图片提示词
          const fullPrompt = this.buildIPCharacterPrompt(panelScript, this.currentCharacter!);
          
          // 使用 gemini-3-pro-image-preview 生成图片
          const imageUrl = await this.generateImageWithGemini(fullPrompt, globalIndex);
          
          return {
            imageUrl: imageUrl || '',
            caption: panelScript.caption,
            dialogue: panelScript.dialogue,
            scene: panelScript.scene,
            visualMetaphor: panelScript.visualMetaphor,
            mood: panelScript.mood,
            order: globalIndex + 1,
          } as ComicPanel;
        });
        
        // 等待当前批次完成
        const batchResults = await Promise.all(batchPromises);
        panels.push(...batchResults);
        console.log(`[Comic] Batch ${batchNumber} completed, ${batchResults.length} panels generated`);
        
        // 批次间延迟，避免API限制
        if (batchEnd < script.panels.length) {
          console.log(`[Comic] Waiting 1s before next batch...`);
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
      }
      
      // 按order排序
      panels.sort((a, b) => (a.order || 0) - (b.order || 0));
      
      // 4. 构建漫画数据
      const comicData: ComicData = {
        title: script.title,
        panels,
        summary: script.investmentMessage,
        style: config.style === 'nezha' ? 'modern' : (config.style || 'business') as 'business' | 'modern' | 'classic' | 'minimal',
        mainCharacter: script.mainCharacter,
        financialHighlights: script.financialHighlights,
      };
      
      // 5. 如果需要长图文格式，生成HTML
      let scrollHtml: string | undefined;
      if (config.outputFormat === 'vertical-scroll') {
        scrollHtml = this.generateScrollComicHtml(comicData, report.companyName || '财报分析');
      }
      
      return {
        success: true,
        comic: comicData,
        script,
        scrollHtml,
      };
    } catch (error) {
      console.error('[Comic] Generate comic error:', error);
      return { success: false, error: error instanceof Error ? error.message : '生成漫画失败' };
    }
  }
  
  /**
   * 生成漫画脚本 - 使用深度分析数据
   */
  private async generateComicScript(
    report: Partial<AnalysisReport>,
    targetPanels: number
  ): Promise<ComicScript | null> {
    // 准备分析数据摘要
    const analysisData = this.prepareAnalysisData(report);
    
    const prompt = `${COMIC_PROMPTS.SCRIPT_GENERATOR}

**分析数据：**
${analysisData}

**要求生成 ${targetPanels} 个漫画面板。**

请确保：
1. 主角形象与公司特点契合（如茅台=酒庄主人，银行=金融管家，科技公司=年轻创新者）
2. 每个面板的 imagePrompt 要详细描述场景、角色、动作、情绪、光线、构图
3. 使用拟人化的方式展示财务数据（如收入=金币流入，利润=能量提升，负债=背负重物）
4. 商业插画风格，专业但不失趣味
5. 最后一个面板要明确传达投资建议`;

    try {
      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: 'gemini-2.5-flash',
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.8,
          max_tokens: 8192,
        }),
      });
      
      if (!response.ok) {
        const errorText = await response.text();
        console.error('Script generation API error:', response.status, errorText);
        return null;
      }
      
      const result = await response.json() as {
        choices: Array<{ message: { content: string } }>;
      };
      
      const content = result.choices[0]?.message?.content;
      if (!content) return null;
      
      // 解析JSON（处理可能的markdown代码块）
      const jsonMatch = content.match(/```json\s*([\s\S]*?)\s*```/) || 
                       content.match(/```\s*([\s\S]*?)\s*```/);
      const jsonStr = jsonMatch ? jsonMatch[1] : content;
      
      try {
        return JSON.parse(jsonStr.trim());
      } catch (parseError) {
        console.error('Failed to parse comic script JSON:', parseError);
        // 尝试修复常见的JSON问题
        const fixedJson = jsonStr
          .replace(/,\s*}/g, '}')
          .replace(/,\s*]/g, ']')
          .trim();
        return JSON.parse(fixedJson);
      }
    } catch (error) {
      console.error('Generate script error:', error);
      return null;
    }
  }

  /**
   * 生成漫画脚本 - 使用IP角色系统（新增方法）
   */
  private async generateComicScriptWithCharacter(
    report: Partial<AnalysisReport>,
    targetPanels: number,
    character: IPCharacter
  ): Promise<ComicScript | null> {
    // 准备分析数据摘要
    const analysisData = this.prepareAnalysisData(report);
    const dialogueStyle = characterService.getDialogueStyle(character);
    
    const prompt = `你是一位顶级的财报漫画创意总监。

## 你的任务
将财报分析数据转化为一个由特定IP角色演绎的趣味漫画脚本。

## 指定IP角色
- **角色名称**: ${character.name} (${character.displayName})
- **角色描述**: ${character.description}
- **性格特点**: ${character.personality}
- **标志性台词**: ${character.catchphrase || '无'}
- **来源**: ${character.source}

## 对话风格参考
- 自我介绍: "${dialogueStyle.greetingStyle}"
- 数据展示: "${dialogueStyle.dataStyle}"
- 结论表达: "${dialogueStyle.conclusionStyle}"

## 财报分析数据
${analysisData}

## 漫画脚本要求

### 结构要求（固定${targetPanels}格）
1. **第1格 [自我介绍]**: ${character.name}以{company}的身份登场自我介绍
2. **第2格 [盈利能力]**: 展示营收、毛利率、净利率等数据
3. **第3格 [资产负债]**: 展示资产负债率、流动比率等
4. **第4格 [现金流]**: 展示经营现金流、自由现金流等
5. **第5格 [盈利质量]**: 展示盈利可持续性分析
6. **第6格 [风险评估]**: 展示主要风险和警示
7. **第7格 [业务洞察]**: 展示竞争优势和行业地位
8. **第8格 [投资结论]**: 综合评分和投资建议，附"AI生成，仅供参考"

### imagePrompt要求（英文）
每个面板的imagePrompt必须包含：
1. 角色外观描述（参考：${character.visualStyle}）
2. 场景和背景描述
3. 角色动作和表情
4. 必须嵌入图像中的文字（TEXT IN IMAGE部分）
5. 配色方案（参考：${character.colorPalette.join(', ')}）

## 输出格式（JSON）
{
  "title": "漫画标题（如：哪吒带你看{公司名}财报）",
  "theme": "主题概述",
  "mainCharacter": {
    "name": "${character.displayName}",
    "description": "${character.description}",
    "personality": "${character.personality}"
  },
  "panels": [
    {
      "panelNumber": 1,
      "scene": "场景描述",
      "action": "角色动作（要符合${character.name}的性格）",
      "dialogue": "对话框文字（中文，符合角色说话风格）",
      "dataLabels": ["数据标签1", "数据标签2"],
      "caption": "标题或说明文字",
      "warningText": "风险提示（如有）",
      "visualMetaphor": "视觉隐喻描述",
      "imagePrompt": "英文图片生成提示词，必须包含角色特征和TEXT IN IMAGE部分",
      "mood": "积极/中性/谨慎"
    }
  ],
  "financialHighlights": ["财务亮点1", "财务亮点2"],
  "investmentMessage": "核心投资建议"
}

请确保对话和表演符合${character.name}的性格特点！`;

    try {
      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: 'gemini-2.5-flash',
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.8,
          max_tokens: 8192,
        }),
      });
      
      if (!response.ok) {
        const errorText = await response.text();
        console.error('Script generation API error:', response.status, errorText);
        return null;
      }
      
      const result = await response.json() as {
        choices: Array<{ message: { content: string } }>;
      };
      
      const content = result.choices[0]?.message?.content;
      if (!content) return null;
      
      // 解析JSON
      const jsonMatch = content.match(/```json\s*([\s\S]*?)\s*```/) || 
                       content.match(/```\s*([\s\S]*?)\s*```/);
      const jsonStr = jsonMatch ? jsonMatch[1] : content;
      
      try {
        return JSON.parse(jsonStr.trim());
      } catch (parseError) {
        console.error('Failed to parse comic script JSON:', parseError);
        const fixedJson = jsonStr
          .replace(/,\s*}/g, '}')
          .replace(/,\s*]/g, ']')
          .trim();
        return JSON.parse(fixedJson);
      }
    } catch (error) {
      console.error('Generate script with character error:', error);
      return null;
    }
  }

  /**
   * 使用IP角色构建图片提示词
   */
  private buildIPCharacterPrompt(
    panel: ComicScript['panels'][0],
    character: IPCharacter
  ): string {
    const dialogue = panel.dialogue || '';
    const caption = panel.caption || '';
    const dataLabels = (panel as unknown as { dataLabels?: string[] }).dataLabels || [];
    const warningText = (panel as unknown as { warningText?: string }).warningText || '';
    
    // 构建文字嵌入指令
    const textInstructions = [];
    if (dialogue) {
      textInstructions.push(`Speech bubble text: "${dialogue}"`);
    }
    if (dataLabels.length > 0) {
      textInstructions.push(`Data labels: ${dataLabels.map(d => `"${d}"`).join(', ')}`);
    }
    if (caption) {
      textInstructions.push(`Title text: "${caption}"`);
    }
    if (warningText) {
      textInstructions.push(`Warning label: "${warningText}"`);
    }
    
    return `Create a cute cartoon comic panel featuring the character from Chinese animation "${character.source}":

=== CHARACTER ===
${character.visualStyle}
Current action: ${panel.action}
Expression/Mood: ${panel.mood}

=== SCENE ===
${panel.scene}
Visual metaphor: ${panel.visualMetaphor || 'financial data visualization'}

=== TEXT IN IMAGE (CRITICAL - ALL TEXT MUST BE VISIBLE) ===
${textInstructions.length > 0 ? textInstructions.join('\n') : 'Include relevant financial data labels'}

=== STYLE REQUIREMENTS ===
- Cute chibi cartoon style matching Chinese animated movie aesthetic
- Color palette: ${character.colorPalette.join(', ')}
- Soft pastel gradient background
- Clean modern infographic elements
- Speech bubbles with rounded corners for dialogue
- Data displayed in colorful info boxes
- High quality 4K digital illustration
- ALL CHINESE TEXT MUST BE CLEARLY RENDERED AND READABLE

=== COMPOSITION ===
- Character on one side, data/charts on the other
- Balanced layout suitable for vertical scroll reading
- Panel height optimized for mobile viewing`;
  }

  /**
   * 生成长图文漫画HTML（适合微信公众号）
   */
  private generateScrollComicHtml(comic: ComicData, companyName: string): string {
    const panelHeight = 600; // 每格高度
    const totalHeight = comic.panels.length * panelHeight;
    
    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${comic.title || companyName + '财报漫画'}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: 'PingFang SC', 'Microsoft YaHei', sans-serif;
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      min-height: 100vh;
    }
    .comic-container {
      max-width: 750px;
      margin: 0 auto;
      background: #fff;
      box-shadow: 0 0 30px rgba(0,0,0,0.2);
    }
    .comic-header {
      background: linear-gradient(135deg, #E53935 0%, #FF7043 100%);
      color: white;
      padding: 40px 20px;
      text-align: center;
    }
    .comic-header h1 {
      font-size: 28px;
      font-weight: bold;
      margin-bottom: 10px;
      text-shadow: 2px 2px 4px rgba(0,0,0,0.2);
    }
    .comic-header .subtitle {
      font-size: 16px;
      opacity: 0.9;
    }
    .comic-header .character-intro {
      margin-top: 15px;
      padding: 15px;
      background: rgba(255,255,255,0.2);
      border-radius: 10px;
      font-size: 14px;
    }
    .comic-panel {
      position: relative;
      width: 100%;
      min-height: ${panelHeight}px;
      border-bottom: 3px solid #f0f0f0;
      overflow: hidden;
    }
    .comic-panel:last-child {
      border-bottom: none;
    }
    .panel-number {
      position: absolute;
      top: 15px;
      left: 15px;
      width: 40px;
      height: 40px;
      background: linear-gradient(135deg, #E53935 0%, #FF7043 100%);
      color: white;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: bold;
      font-size: 18px;
      z-index: 10;
      box-shadow: 0 2px 10px rgba(0,0,0,0.2);
    }
    .panel-image {
      width: 100%;
      height: 450px;
      object-fit: contain;
      background: linear-gradient(135deg, #f5f7fa 0%, #c3cfe2 100%);
    }
    .panel-content {
      padding: 20px;
      background: #fff;
    }
    .panel-caption {
      font-size: 18px;
      font-weight: bold;
      color: #333;
      margin-bottom: 10px;
      padding-left: 15px;
      border-left: 4px solid #E53935;
    }
    .panel-dialogue {
      background: linear-gradient(135deg, #FFF9C4 0%, #FFECB3 100%);
      padding: 15px 20px;
      border-radius: 15px;
      margin-bottom: 10px;
      font-size: 16px;
      color: #333;
      position: relative;
      box-shadow: 0 2px 8px rgba(0,0,0,0.1);
    }
    .panel-dialogue::before {
      content: '"';
      font-size: 40px;
      color: #E53935;
      position: absolute;
      top: -5px;
      left: 10px;
      font-family: serif;
    }
    .panel-scene {
      font-size: 14px;
      color: #666;
      font-style: italic;
    }
    .comic-footer {
      background: linear-gradient(135deg, #37474F 0%, #263238 100%);
      color: white;
      padding: 30px 20px;
      text-align: center;
    }
    .comic-footer .summary {
      font-size: 18px;
      font-weight: bold;
      margin-bottom: 15px;
      padding: 15px;
      background: rgba(255,255,255,0.1);
      border-radius: 10px;
    }
    .comic-footer .highlights {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 10px;
      margin-bottom: 20px;
    }
    .comic-footer .highlight-tag {
      background: rgba(255,255,255,0.2);
      padding: 8px 15px;
      border-radius: 20px;
      font-size: 14px;
    }
    .comic-footer .disclaimer {
      font-size: 12px;
      color: rgba(255,255,255,0.7);
      margin-top: 20px;
      padding-top: 15px;
      border-top: 1px solid rgba(255,255,255,0.2);
    }
    .character-badge {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      background: rgba(255,255,255,0.15);
      padding: 8px 15px;
      border-radius: 20px;
      margin-top: 10px;
    }
  </style>
</head>
<body>
  <div class="comic-container">
    <div class="comic-header">
      <h1>${comic.title || companyName + '财报漫画解读'}</h1>
      <div class="subtitle">AI财报分析 · 趣味漫画呈现</div>
      ${comic.mainCharacter ? `
      <div class="character-intro">
        <div class="character-badge">
          <span>🎭</span>
          <span>本期角色：${comic.mainCharacter.name}</span>
        </div>
        <div style="margin-top: 10px; font-size: 13px;">${comic.mainCharacter.description}</div>
      </div>
      ` : ''}
    </div>
    
    ${comic.panels.map((panel, index) => `
    <div class="comic-panel">
      <div class="panel-number">${index + 1}</div>
      <img class="panel-image" src="${panel.imageUrl}" alt="Panel ${index + 1}" onerror="this.src='https://via.placeholder.com/750x450/f5f5f5/999?text=Panel+${index + 1}'">
      <div class="panel-content">
        ${panel.caption ? `<div class="panel-caption">${panel.caption}</div>` : ''}
        ${panel.dialogue ? `<div class="panel-dialogue">${panel.dialogue}</div>` : ''}
        ${panel.scene ? `<div class="panel-scene">${panel.scene}</div>` : ''}
      </div>
    </div>
    `).join('')}
    
    <div class="comic-footer">
      ${comic.summary ? `<div class="summary">💡 ${comic.summary}</div>` : ''}
      ${comic.financialHighlights && comic.financialHighlights.length > 0 ? `
      <div class="highlights">
        ${comic.financialHighlights.map(h => `<span class="highlight-tag">📊 ${h}</span>`).join('')}
      </div>
      ` : ''}
      <div class="disclaimer">
        ⚠️ AI生成内容，仅供参考，不构成投资建议<br>
        数据来源：公开财报 | 生成时间：${new Date().toLocaleDateString('zh-CN')}
      </div>
    </div>
  </div>
</body>
</html>`;
  }
  
  /**
   * 准备分析数据摘要 - 8格漫画版本，包含所有Agent数据
   */
  private prepareAnalysisData(report: Partial<AnalysisReport>): string {
    const parts: string[] = [];
    
    // 基本信息
    parts.push(`【公司基本信息】`);
    parts.push(`公司名称：${report.companyName || '未知'}`);
    parts.push(`股票代码：${report.companyCode || '未知'}`);
    parts.push(`报告类型：${report.reportType || '年报'}`);
    parts.push(`报告期：${report.reportPeriod || '最新'}`);
    
    // Agent 1: 盈利能力 PROFITABILITY
    if (report.profitabilityResult) {
      const p = report.profitabilityResult;
      parts.push(`\n【Agent: 盈利能力分析 PROFITABILITY】`);
      if (p.summary?.revenueGrowth) parts.push(`营收增长率：${p.summary.revenueGrowth}`);
      if (p.summary?.grossMargin) parts.push(`毛利率：${p.summary.grossMargin}`);
      if (p.summary?.netMargin) parts.push(`净利率：${p.summary.netMargin}`);
      if (p.summary?.profitTrend) parts.push(`盈利趋势：${p.summary.profitTrend}`);
      if (p.summary?.sustainability) parts.push(`可持续性：${p.summary.sustainability}`);
      if (p.summary?.oneSentence) parts.push(`核心结论：${p.summary.oneSentence}`);
    }
    
    // Agent 2: 资产负债 BALANCE_SHEET
    if (report.balanceSheetResult) {
      const b = report.balanceSheetResult;
      parts.push(`\n【Agent: 资产负债分析 BALANCE_SHEET】`);
      if (b.summary?.debtRatio) parts.push(`资产负债率：${b.summary.debtRatio}`);
      if (b.summary?.currentRatio) parts.push(`流动比率：${b.summary.currentRatio}`);
      if (b.summary?.quickRatio) parts.push(`速动比率：${b.summary.quickRatio}`);
      if (b.summary?.financialHealth) parts.push(`财务健康度：${b.summary.financialHealth}`);
      if (b.summary?.leverageRisk) parts.push(`杠杆风险：${b.summary.leverageRisk}`);
      if (b.summary?.oneSentence) parts.push(`核心结论：${b.summary.oneSentence}`);
    }
    
    // Agent 3: 现金流 CASH_FLOW
    if (report.cashFlowResult) {
      const c = report.cashFlowResult;
      parts.push(`\n【Agent: 现金流分析 CASH_FLOW】`);
      if (c.summary?.operatingCashFlow) parts.push(`经营现金流：${c.summary.operatingCashFlow}`);
      if (c.summary?.freeCashFlow) parts.push(`自由现金流：${c.summary.freeCashFlow}`);
      if (c.summary?.cashFlowQuality) parts.push(`现金流质量：${c.summary.cashFlowQuality}`);
      if (c.summary?.cashFlowTrend) parts.push(`现金流趋势：${c.summary.cashFlowTrend}`);
      if (c.summary?.oneSentence) parts.push(`核心结论：${c.summary.oneSentence}`);
    }
    
    // Agent 4: 盈利质量 EARNINGS_QUALITY
    if (report.earningsQualityResult) {
      const e = report.earningsQualityResult;
      parts.push(`\n【Agent: 盈利质量分析 EARNINGS_QUALITY】`);
      if (e.summary?.earningsQuality) parts.push(`盈利质量等级：${e.summary.earningsQuality}`);
      if (e.summary?.cashConversion) parts.push(`现金转换率：${e.summary.cashConversion}`);
      if (e.summary?.sustainability) parts.push(`可持续性：${e.summary.sustainability}`);
      if (e.summary?.oneSentence) parts.push(`核心结论：${e.summary.oneSentence}`);
    }
    
    // Agent 5: 风险评估 RISK
    if (report.riskResult) {
      const r = report.riskResult;
      parts.push(`\n【Agent: 风险评估 RISK】`);
      if (r.summary?.overallRisk) parts.push(`综合风险等级：${r.summary.overallRisk}`);
      if (r.summary?.debtRisk) parts.push(`负债风险：${r.summary.debtRisk}`);
      if (r.summary?.liquidityRisk) parts.push(`流动性风险：${r.summary.liquidityRisk}`);
      if (r.summary?.operationalRisk) parts.push(`经营风险：${r.summary.operationalRisk}`);
      if (r.summary?.oneSentence) parts.push(`核心结论：${r.summary.oneSentence}`);
      if (r.keyRisks?.length) {
        parts.push(`主要风险点：${r.keyRisks.slice(0, 3).join('、')}`);
      }
    }
    
    // Agent 6: 业务洞察 BUSINESS_INSIGHT
    if (report.businessInsightResult) {
      const bi = report.businessInsightResult;
      parts.push(`\n【Agent: 业务洞察 BUSINESS_INSIGHT】`);
      if (bi.summary?.competitiveAdvantage) parts.push(`竞争优势：${bi.summary.competitiveAdvantage}`);
      if (bi.summary?.industryPosition) parts.push(`行业地位：${bi.summary.industryPosition}`);
      if (bi.summary?.growthPotential) parts.push(`增长潜力：${bi.summary.growthPotential}`);
      if (bi.summary?.oneSentence) parts.push(`核心结论：${bi.summary.oneSentence}`);
    }
    
    // Agent 7: 最终结论 FINAL_CONCLUSION
    if (report.finalConclusion) {
      const f = report.finalConclusion;
      parts.push(`\n【Agent: 投资结论 FINAL_CONCLUSION】`);
      if (f.summary?.score) parts.push(`综合评分：${f.summary.score}/100`);
      if (f.summary?.recommendation) parts.push(`投资建议：${f.summary.recommendation}`);
      if (f.summary?.suitableInvestorType) parts.push(`适合投资者：${f.summary.suitableInvestorType}`);
      if (f.summary?.timeHorizon) parts.push(`建议持有期：${f.summary.timeHorizon}`);
      if (f.keyTakeaways?.length) {
        parts.push(`关键要点：`);
        f.keyTakeaways.slice(0, 5).forEach((t: string, i: number) => {
          parts.push(`  ${i + 1}. ${t}`);
        });
      }
    }
    
    return parts.join('\n');
  }
  
  /**
   * 构建信息图表漫画风格的图片提示词
   * 重点：文字必须嵌入图像中（对话框、数据标签、标题等）
   */
  private buildBusinessIllustrationPrompt(
    panel: ComicScript['panels'][0],
    mainCharacter: ComicScript['mainCharacter']
  ): string {
    // 提取面板中的文字元素
    const dialogue = panel.dialogue || '';
    const caption = panel.caption || '';
    const dataLabels = (panel as unknown as { dataLabels?: string[] }).dataLabels || [];
    const warningText = (panel as unknown as { warningText?: string }).warningText || '';
    
    // 构建文字嵌入指令
    const textInstructions = [];
    if (dialogue) {
      textInstructions.push(`Speech bubble text: "${dialogue}"`);
    }
    if (dataLabels.length > 0) {
      textInstructions.push(`Data labels in image: ${dataLabels.map(d => `"${d}"`).join(', ')}`);
    }
    if (caption) {
      textInstructions.push(`Title/caption text: "${caption}"`);
    }
    if (warningText) {
      textInstructions.push(`Warning label: "${warningText}"`);
    }
    
    // 构建完整提示词
    const prompt = `Create a cute cartoon infographic comic panel with TEXT EMBEDDED IN THE IMAGE:

=== STYLE ===
- Cute cartoon infographic style (like financial education comics)
- Soft pastel gradient background (pink, light blue, mint green, coral)
- Rounded friendly shapes and cute character design
- Clean, modern, minimalist aesthetic
- Information graphic elements (mini charts, trend arrows, data boxes)

=== CHARACTER ===
${mainCharacter.name}: ${mainCharacter.description}
Expression/Pose: ${panel.action}

=== SCENE ===
${panel.scene}

=== TEXT IN IMAGE (CRITICAL - MUST BE VISIBLE AND READABLE) ===
${textInstructions.length > 0 ? textInstructions.join('\n') : 'Include relevant financial data labels'}

=== VISUAL ELEMENTS ===
${panel.imagePrompt}

=== COMPOSITION ===
- Character on one side, data/charts on the other
- Speech bubbles with rounded corners
- Data displayed in clean info boxes or floating labels
- Mood: ${panel.mood}

=== CRITICAL REQUIREMENTS ===
1. ALL TEXT MUST BE CLEARLY RENDERED IN THE IMAGE (Chinese characters)
2. Text should be large enough to read easily
3. Use speech bubbles for dialogue
4. Use info boxes or labels for data
5. Maintain cute, friendly cartoon aesthetic
6. Include mini chart elements if showing financial data`;

    return prompt;
  }

  // 保留原始方法作为备用
  private buildImagePrompt(
    panel: ComicScript['panels'][0],
    mainCharacter: ComicScript['mainCharacter']
  ): string {
    const stylePrefix = COMIC_PROMPTS.IMAGE_STYLE_PREFIX;
    const styleSuffix = COMIC_PROMPTS.IMAGE_STYLE_SUFFIX;
    
    // 组合提示词
    const prompt = `${stylePrefix}

Scene: ${panel.scene}
Action: ${panel.action}
Main character: ${mainCharacter.name} - ${mainCharacter.description}
Mood: ${panel.mood}
Visual metaphor: ${panel.visualMetaphor}

${panel.imagePrompt}

${styleSuffix}`;

    return prompt;
  }
  
  /**
   * 使用 Gemini 3 Pro Image Preview 生成图片
   * 通过 VectorEngine API 调用 gemini-3-pro-image-preview 模型
   */
  private async generateImageWithGemini(prompt: string, panelIndex: number): Promise<string> {
    const startTime = Date.now();
    
    try {
      console.log(`[Comic] Panel ${panelIndex + 1}: Calling ${IMAGE_MODEL}...`);
      
      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: IMAGE_MODEL,
          messages: [
            {
              role: 'user',
              content: prompt,
            },
          ],
          max_tokens: 4096,
        }),
      });
      
      const elapsed = Date.now() - startTime;
      console.log(`[Comic] Panel ${panelIndex + 1}: API response in ${elapsed}ms, status: ${response.status}`);
      
      if (!response.ok) {
        const errorText = await response.text();
        console.error(`[Comic] Panel ${panelIndex + 1}: Image generation error:`, response.status, errorText.substring(0, 200));
        return this.getPlaceholderImage(panelIndex);
      }
      
      const result = await response.json() as {
        choices: Array<{ message: { content: string } }>;
        images?: Array<{ url: string }>;
      };
      
      // 检查是否有直接的 images 字段（某些API可能返回这种格式）
      if (result.images && result.images.length > 0) {
        console.log(`[Comic] Panel ${panelIndex + 1}: Got image from images array`);
        return result.images[0].url;
      }
      
      const content = result.choices[0]?.message?.content || '';
      
      // 解析返回内容，尝试多种格式
      const imageUrl = this.extractImageUrl(content);
      
      if (imageUrl) {
        console.log(`[Comic] Panel ${panelIndex + 1}: Extracted image URL (${imageUrl.substring(0, 50)}...)`);
        return imageUrl;
      }
      
      console.log(`[Comic] Panel ${panelIndex + 1}: No image URL found, content preview: ${content.substring(0, 100)}...`);
      return this.getPlaceholderImage(panelIndex);
      
    } catch (error) {
      console.error(`[Comic] Panel ${panelIndex + 1}: Generate image error:`, error);
      return this.getPlaceholderImage(panelIndex);
    }
  }

  /**
   * 从API响应内容中提取图片URL或Base64数据
   */
  private extractImageUrl(content: string): string | null {
    // 1. 检查markdown图片格式 ![...](data:image/...) - Base64格式（优先）
    const mdBase64Match = content.match(/!\[.*?\]\((data:image\/[^)]+)\)/);
    if (mdBase64Match) {
      console.log('[Comic] Found markdown base64 image');
      return mdBase64Match[1];
    }
    
    // 2. 检查markdown图片格式 ![...](https://...) - URL格式
    const mdUrlMatch = content.match(/!\[.*?\]\((https?:\/\/[^)]+)\)/);
    if (mdUrlMatch) {
      console.log('[Comic] Found markdown URL image');
      return mdUrlMatch[1];
    }
    
    // 3. 检查直接的base64格式
    const base64Match = content.match(/(data:image\/[a-zA-Z]+;base64,[A-Za-z0-9+/=]+)/);
    if (base64Match) {
      console.log('[Comic] Found direct base64 image');
      return base64Match[1];
    }
    
    // 4. 检查直接的HTTPS URL（带图片扩展名）
    const httpsUrlMatch = content.match(/https?:\/\/[^\s"'<>]+\.(png|jpg|jpeg|gif|webp)[^\s"'<>]*/i);
    if (httpsUrlMatch) {
      console.log('[Comic] Found HTTPS image URL');
      return httpsUrlMatch[0].replace(/["'>]+$/, '');
    }
    
    // 5. 检查HTML img标签 <img src="...">
    const imgMatch = content.match(/<img[^>]+src=["']([^"']+)["']/i);
    if (imgMatch) {
      console.log('[Comic] Found HTML img tag');
      return imgMatch[1];
    }
    
    // 6. 检查JSON格式的URL
    const jsonUrlMatch = content.match(/["']url["']\s*:\s*["'](https?:\/\/[^"']+)["']/i);
    if (jsonUrlMatch) {
      console.log('[Comic] Found JSON URL');
      return jsonUrlMatch[1];
    }
    
    // 7. 检查任意HTTPS URL
    const anyUrlMatch = content.match(/https?:\/\/[^\s"'<>]{10,}/i);
    if (anyUrlMatch) {
      console.log('[Comic] Found generic HTTPS URL');
      return anyUrlMatch[0];
    }
    
    return null;
  }

  /**
   * 备用方法：使用旧的generateImage接口
   */
  private async generateImage(prompt: string): Promise<string> {
    return this.generateImageWithGemini(prompt, -1);
  }
  
  /**
   * 获取占位图片 - 带面板编号
   */
  private getPlaceholderImage(panelIndex?: number): string {
    const colors = ['1a1a2e', '2d2d44', '3d3d5c', '16213e', '1f2937'];
    const color = colors[(panelIndex ?? 0) % colors.length];
    const text = panelIndex !== undefined && panelIndex >= 0 
      ? `Panel+${panelIndex + 1}` 
      : 'Comic+Panel';
    return `https://via.placeholder.com/512x512/${color}/d4af37?text=${text}`;
  }
  
  /**
   * 生成纯文字版漫画（作为图片生成的备选方案）
   */
  async generateComicText(report: Partial<AnalysisReport>): Promise<string> {
    const analysisData = this.prepareAnalysisData(report);
    
    const prompt = `你是一位幽默风趣的财经漫画家，请用文字描述一个4-6格漫画故事。

将以下财报分析转化为有趣的拟人化故事：

${analysisData}

要求：
1. 把公司拟人化为一个角色（根据公司特点设定形象）
2. 用生动的场景和对话展示财务状况
3. 每格包含：【场景描述】角色对话
4. 语言通俗易懂，带有适当的幽默感
5. 最后给出投资建议

格式：
【第1格】场景描述
角色1："对话内容"
角色2："对话内容"

【第2格】...`;

    try {
      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: 'gemini-2.5-flash',
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.8,
          max_tokens: 4096,
        }),
      });
      
      if (!response.ok) {
        return '漫画生成失败，请稍后重试';
      }
      
      const result = await response.json() as {
        choices: Array<{ message: { content: string } }>;
      };
      
      return result.choices[0]?.message?.content || '漫画生成失败';
    } catch (error) {
      console.error('Generate comic text error:', error);
      return '漫画生成失败，请稍后重试';
    }
  }
  
  /**
   * 仅生成漫画脚本（不生成图片）- 用于预览
   */
  async generateScriptOnly(report: Partial<AnalysisReport>): Promise<ComicScript | null> {
    const panelRange = determinePanelCount(report);
    return this.generateComicScript(report, panelRange.max);
  }
}

export function createComicService(apiKey: string): ComicService {
  return new ComicService(apiKey);
}
