// AI 漫画生成服务 - 使用 VectorEngine API (Gemini)
// 将财报分析结果转化为拟人化商业插画风格漫画
// 使用 gemini-3-pro-image-preview 模型生成高质量图片

import { COMIC_PROMPTS } from '../agents/prompts';
import type { AnalysisReport, ComicData, ComicPanel } from '../types';

// 图片生成模型
const IMAGE_MODEL = 'gemini-3-pro-image-preview';
const SCRIPT_MODEL = 'gemini-2.5-flash';

export interface ComicGenerationConfig {
  apiKey: string;
  style?: 'business' | 'modern' | 'classic';
  minPanels?: number;
  maxPanels?: number;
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
  comic?: ComicData;
  script?: ComicScript;
  error?: string;
}

// 根据财务状况和分析深度动态确定漫画面板数量
// 面板数量根据分析内容的丰富度和复杂度自动调整
function determinePanelCount(report: Partial<AnalysisReport>): { min: number; max: number; recommended: number } {
  const conclusion = report.finalConclusion;
  const score = conclusion?.summary?.score || conclusion?.companyQuality?.score || 70;
  const hasRisks = report.riskResult?.summary?.overallRisk === '高风险' || 
                   report.riskResult?.summary?.overallRisk === '危险' ||
                   report.riskResult?.overallRisk === '高风险';
  
  // 计算内容丰富度
  let contentRichness = 0;
  if (report.profitabilityResult?.detailedAnalysis) contentRichness++;
  if (report.balanceSheetResult?.detailedAnalysis) contentRichness++;
  if (report.cashFlowResult?.detailedAnalysis) contentRichness++;
  if (report.riskResult?.detailedAnalysis) contentRichness++;
  if (report.businessInsightResult?.detailedAnalysis) contentRichness++;
  if (conclusion?.keyTakeaways && conclusion.keyTakeaways.length > 3) contentRichness++;
  
  // 基础面板数
  let basePanels = 4;
  
  // 根据评分调整
  if (score >= 85 && !hasRisks) {
    // 优秀公司，多展示亮点
    basePanels = 5;
  } else if (score >= 70) {
    // 良好公司
    basePanels = 5;
  } else if (score >= 50) {
    // 一般公司，需要展示问题和建议
    basePanels = 6;
  } else {
    // 较差公司，详细展示风险
    basePanels = 6;
  }
  
  // 根据内容丰富度调整
  const extraPanels = Math.min(contentRichness, 3);
  const recommended = basePanels + Math.floor(extraPanels / 2);
  
  return {
    min: Math.max(4, basePanels - 1),
    max: Math.min(8, basePanels + 2),
    recommended: Math.min(8, recommended)
  };
}

export class ComicService {
  private apiKey: string;
  private baseUrl = 'https://api.vectorengine.ai/v1';
  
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
   * 生成财报漫画 - 完整流程
   */
  async generateComic(
    report: Partial<AnalysisReport>,
    config: Partial<ComicGenerationConfig> = {}
  ): Promise<ComicGenerationResult> {
    try {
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
      
      // 2. 生成漫画脚本（使用深度分析数据）
      const script = await this.generateComicScript(report, targetPanels);
      if (!script) {
        return { success: false, error: '生成漫画脚本失败' };
      }
      
      console.log(`[Comic] Script generated with ${script.panels.length} panels`);
      console.log(`[Comic] Main character: ${script.mainCharacter?.name || 'Unknown'}`);
      
      // 3. 并行生成图片（提高速度）
      const panels: ComicPanel[] = [];
      const imagePromises = script.panels.map(async (panelScript, i) => {
        console.log(`[Comic] Generating image for panel ${i + 1}/${script.panels.length}...`);
        
        // 构建商业插画风格的图片提示词
        const fullPrompt = this.buildBusinessIllustrationPrompt(panelScript, script.mainCharacter);
        
        // 使用 gemini-3-pro-image-preview 生成图片
        const imageUrl = await this.generateImageWithGemini(fullPrompt, i);
        
        return {
          imageUrl: imageUrl || '',
          caption: panelScript.caption,
          dialogue: panelScript.dialogue,
          scene: panelScript.scene,
          visualMetaphor: panelScript.visualMetaphor,
          mood: panelScript.mood,
          order: i + 1,
        } as ComicPanel;
      });
      
      // 分批并行执行，每批最多3个，避免API限制
      const batchSize = 3;
      for (let i = 0; i < imagePromises.length; i += batchSize) {
        const batch = imagePromises.slice(i, i + batchSize);
        const results = await Promise.all(batch);
        panels.push(...results);
        
        // 批次间延迟
        if (i + batchSize < imagePromises.length) {
          await new Promise(resolve => setTimeout(resolve, 500));
        }
      }
      
      // 按order排序
      panels.sort((a, b) => (a.order || 0) - (b.order || 0));
      
      return {
        success: true,
        comic: {
          title: script.title,
          panels,
          summary: script.investmentMessage,
          style: 'business',
          mainCharacter: script.mainCharacter,
          financialHighlights: script.financialHighlights,
        },
        script,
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
   * 准备分析数据摘要
   */
  private prepareAnalysisData(report: Partial<AnalysisReport>): string {
    const parts: string[] = [];
    
    parts.push(`公司名称：${report.companyName || '未知'}`);
    parts.push(`股票代码：${report.companyCode || '未知'}`);
    
    // 盈利能力
    if (report.profitabilityResult) {
      const p = report.profitabilityResult;
      parts.push(`\n【盈利能力】`);
      if (p.summary?.revenueGrowth) parts.push(`营收增长：${p.summary.revenueGrowth}`);
      if (p.summary?.grossMargin) parts.push(`毛利率：${p.summary.grossMargin}`);
      if (p.summary?.netMargin) parts.push(`净利率：${p.summary.netMargin}`);
      if (p.summary?.oneSentence) parts.push(`总结：${p.summary.oneSentence}`);
    }
    
    // 风险评估
    if (report.riskResult) {
      const r = report.riskResult;
      parts.push(`\n【风险评估】`);
      if (r.summary?.debtRisk) parts.push(`负债风险：${r.summary.debtRisk}`);
      if (r.summary?.overallRisk) parts.push(`综合风险：${r.summary.overallRisk}`);
      if (r.summary?.oneSentence) parts.push(`总结：${r.summary.oneSentence}`);
    }
    
    // 最终结论
    if (report.finalConclusion) {
      const f = report.finalConclusion;
      parts.push(`\n【投资结论】`);
      if (f.summary?.score) parts.push(`综合评分：${f.summary.score}/100`);
      if (f.summary?.recommendation) parts.push(`投资建议：${f.summary.recommendation}`);
      if (f.summary?.suitableInvestorType) parts.push(`适合投资者：${f.summary.suitableInvestorType}`);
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
   * 构建图片生成提示词
   */
  /**
   * 构建商业插画风格的图片提示词
   * 强调拟人化财务数据和专业商业插画风格
   */
  private buildBusinessIllustrationPrompt(
    panel: ComicScript['panels'][0],
    mainCharacter: ComicScript['mainCharacter']
  ): string {
    // 商业插画风格的核心要素
    const styleElements = [
      'professional business illustration style',
      'corporate art aesthetic',
      'clean vector-like design',
      'sophisticated color palette (gold, navy, white)',
      'metaphorical visual storytelling',
      'high-end magazine quality',
      'anthropomorphic financial characters',
      'modern corporate environment'
    ].join(', ');
    
    // 拟人化财务元素的视觉表达
    const financialMetaphors = [
      'golden coins representing revenue',
      'glowing energy bars for profit margins',
      'flowing streams for cash flow',
      'weight scales for financial balance',
      'shields for risk protection',
      'growing trees for business growth'
    ];
    
    // 构建完整提示词
    const prompt = `Create a professional business illustration:

STYLE: ${styleElements}

SCENE: ${panel.scene}

CHARACTER: ${mainCharacter.name} - ${mainCharacter.description}
Personality: ${mainCharacter.personality}

ACTION: ${panel.action}

MOOD: ${panel.mood} atmosphere with appropriate lighting

VISUAL METAPHOR: ${panel.visualMetaphor}

DETAILED PROMPT:
${panel.imagePrompt}

IMPORTANT:
- No text or letters in the image
- Clean, professional corporate aesthetic
- Anthropomorphic representation of financial concepts
- Rich visual storytelling through metaphors
- High quality, detailed illustration
- Warm golden accents representing wealth and success
- Modern, sophisticated business environment`;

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
