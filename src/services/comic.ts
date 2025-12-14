// AI 漫画生成服务 - 使用 VectorEngine API (Gemini)
// 将财报分析结果转化为有趣的漫画形式

import type { AnalysisReport, FinalConclusionResult, ComicData, ComicPanel } from '../types';

export interface ComicGenerationConfig {
  apiKey: string;
  style?: 'modern' | 'classic' | 'minimal';
  panelCount?: number;
}

export interface ComicGenerationResult {
  success: boolean;
  comic?: ComicData;
  error?: string;
}

// 漫画场景模板
const COMIC_TEMPLATES = {
  strong_buy: {
    mood: '乐观积极',
    color: '明亮温暖',
    characters: ['兴奋的投资者', '稳健的企业吉祥物'],
    scenes: ['火箭起飞', '金币堆积', '阳光明媚的办公室'],
  },
  buy: {
    mood: '稳健乐观',
    color: '温和绿色',
    characters: ['微笑的分析师', '自信的企业代表'],
    scenes: ['上升的图表', '握手合作', '绿色的财务报表'],
  },
  hold: {
    mood: '谨慎中立',
    color: '中性黄色',
    characters: ['思考中的投资者', '平静的市场观察者'],
    scenes: ['平稳的曲线', '天平称', '等待的人物'],
  },
  sell: {
    mood: '谨慎担忧',
    color: '橙色警示',
    characters: ['皱眉的分析师', '忧虑的投资者'],
    scenes: ['下降的箭头', '警告标志', '阴天场景'],
  },
  strong_sell: {
    mood: '紧张警觉',
    color: '红色警告',
    characters: ['惊慌的投资者', '严肃的风险管理者'],
    scenes: ['暴风雨', '下坠的图表', '红色警报'],
  },
};

export class ComicService {
  private apiKey: string;
  private baseUrl = 'https://api.vectorengine.ai/v1';
  
  constructor(apiKey: string) {
    this.apiKey = apiKey;
  }
  
  /**
   * 生成财报漫画
   */
  async generateComic(
    report: Partial<AnalysisReport>,
    config: Partial<ComicGenerationConfig> = {}
  ): Promise<ComicGenerationResult> {
    try {
      const style = config.style || 'modern';
      const panelCount = config.panelCount || 4;
      
      // 1. 生成漫画脚本
      const script = await this.generateComicScript(report, panelCount);
      if (!script) {
        return { success: false, error: '生成漫画脚本失败' };
      }
      
      // 2. 为每个面板生成图片
      const panels: ComicPanel[] = [];
      
      for (let i = 0; i < script.panels.length; i++) {
        const panelScript = script.panels[i];
        
        // 生成图片
        const imageResult = await this.generatePanelImage(
          panelScript,
          report.companyName || '企业',
          style,
          script.recommendation
        );
        
        panels.push({
          imageUrl: imageResult.imageUrl || '',
          caption: panelScript.caption,
          dialogue: panelScript.dialogue,
          order: i + 1,
        });
      }
      
      return {
        success: true,
        comic: {
          panels,
          summary: script.summary,
          style,
        },
      };
    } catch (error) {
      console.error('Generate comic error:', error);
      return { success: false, error: '生成漫画失败' };
    }
  }
  
  /**
   * 生成漫画脚本
   */
  private async generateComicScript(
    report: Partial<AnalysisReport>,
    panelCount: number
  ): Promise<{
    panels: Array<{ scene: string; caption: string; dialogue?: string }>;
    summary: string;
    recommendation: string;
  } | null> {
    const conclusion = report.finalConclusion;
    const recommendation = conclusion?.recommendation?.action || 'hold';
    const template = COMIC_TEMPLATES[recommendation as keyof typeof COMIC_TEMPLATES] || COMIC_TEMPLATES.hold;
    
    const prompt = `你是一个财经漫画编剧，需要将以下财报分析结果转化为${panelCount}格漫画脚本。

公司名称：${report.companyName || '某企业'}
投资评级：${this.formatRecommendation(recommendation)}
综合评分：${conclusion?.companyQuality?.score || '未知'}/100
主要观点：${conclusion?.companyQuality?.summary || ''}

盈利能力：${report.profitabilityResult?.sustainability?.conclusion || ''}
风险评估：${report.riskResult?.overallRisk?.grade || ''}
关键要点：${conclusion?.keyTakeaways?.slice(0, 3).join('；') || ''}

漫画风格要求：
- 整体情绪：${template.mood}
- 色调：${template.color}
- 可用角色：${template.characters.join('、')}
- 参考场景：${template.scenes.join('、')}

请输出JSON格式的漫画脚本：
{
  "panels": [
    {
      "scene": "场景描述（用于生成图片）",
      "caption": "旁白文字",
      "dialogue": "角色对话（可选）"
    }
  ],
  "summary": "整体漫画主题总结"
}

要求：
1. 用生动有趣的方式展现财务分析结论
2. 角色对话要通俗易懂，避免专业术语
3. 每个面板都要有明确的视觉场景描述
4. 最后一格要给出明确的投资建议
5. 场景描述要具体，便于AI图像生成`;

    try {
      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o',
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.7,
          response_format: { type: 'json_object' },
        }),
      });
      
      if (!response.ok) {
        console.error('Script generation API error:', response.status);
        return null;
      }
      
      const result = await response.json() as {
        choices: Array<{ message: { content: string } }>;
      };
      
      const content = result.choices[0]?.message?.content;
      if (!content) return null;
      
      const script = JSON.parse(content);
      return {
        ...script,
        recommendation,
      };
    } catch (error) {
      console.error('Generate script error:', error);
      return null;
    }
  }
  
  /**
   * 生成单个面板图片
   */
  private async generatePanelImage(
    panel: { scene: string; caption: string; dialogue?: string },
    companyName: string,
    style: string,
    recommendation: string
  ): Promise<{ imageUrl?: string; error?: string }> {
    const template = COMIC_TEMPLATES[recommendation as keyof typeof COMIC_TEMPLATES] || COMIC_TEMPLATES.hold;
    
    // 构建图片生成提示词
    const stylePrompt = {
      modern: '现代简约风格漫画，扁平化设计，清晰的线条，商务卡通风格',
      classic: '经典漫画风格，细腻的阴影，丰富的表情，传统手绘感',
      minimal: '极简主义风格，黑白为主，简洁的线条，留白设计',
    };
    
    const imagePrompt = `${stylePrompt[style as keyof typeof stylePrompt] || stylePrompt.modern}

场景：${panel.scene}
色调：${template.color}
情绪：${template.mood}

要求：
- 单格漫画，方形构图
- 清晰的视觉焦点
- 适合财经内容的专业感
- 不要包含文字（文字会单独添加）
- 画面简洁明了`;

    try {
      // 使用 VectorEngine 调用图片生成模型
      // 注：这里使用 Gemini 的图片生成能力
      const response = await fetch(`${this.baseUrl}/images/generations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: 'dall-e-3',  // 或其他支持的图片生成模型
          prompt: imagePrompt,
          n: 1,
          size: '1024x1024',
          quality: 'standard',
        }),
      });
      
      if (!response.ok) {
        // 如果图片生成失败，返回占位图
        console.error('Image generation API error:', response.status);
        return { 
          imageUrl: `https://via.placeholder.com/512x512/1a1a2e/d4af37?text=${encodeURIComponent(panel.caption.slice(0, 10))}` 
        };
      }
      
      const result = await response.json() as {
        data: Array<{ url: string }>;
      };
      
      return { imageUrl: result.data[0]?.url };
    } catch (error) {
      console.error('Generate panel image error:', error);
      return { 
        imageUrl: `https://via.placeholder.com/512x512/1a1a2e/d4af37?text=${encodeURIComponent(panel.caption.slice(0, 10))}` 
      };
    }
  }
  
  /**
   * 生成漫画文字描述（作为图片的备选方案）
   */
  async generateComicText(report: Partial<AnalysisReport>): Promise<string> {
    const conclusion = report.finalConclusion;
    const recommendation = conclusion?.recommendation?.action || 'hold';
    
    const prompt = `你是一个风趣的财经评论员，请用4格漫画对话的形式，总结以下财报分析：

公司：${report.companyName}
评级：${this.formatRecommendation(recommendation)}
评分：${conclusion?.companyQuality?.score}/100

用简单有趣的对话展现，每格不超过50字，格式：
【第1格】场景描述
角色A：对话
角色B：对话

【第2格】...`;

    try {
      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.8,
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
  
  private formatRecommendation(action: string): string {
    const map: Record<string, string> = {
      strong_buy: '强烈买入',
      buy: '买入',
      hold: '持有观望',
      sell: '卖出',
      strong_sell: '强烈卖出',
    };
    return map[action] || '观望';
  }
}

export function createComicService(apiKey: string): ComicService {
  return new ComicService(apiKey);
}
