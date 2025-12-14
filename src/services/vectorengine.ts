// VectorEngine API 服务封装
// 基于 OpenAI 兼容协议

export interface Message {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatOptions {
  model?: string;
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  stream?: boolean;
}

export interface ChatResponse {
  id: string;
  object: string;
  created: number;
  model: string;
  choices: Array<{
    index: number;
    message: {
      role: string;
      content: string;
    };
    finish_reason: string;
  }>;
  usage: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}

// 模型配置 - 使用 VectorEngine 支持的 Gemini 模型
export const MODELS = {
  GPT51: 'gemini-2.5-flash',              // 财报分析主模型（Gemini 2.5 Flash）
  GEMINI: 'gemini-2.0-flash-001',         // Gemini Flash 模型
  GPT4O: 'gemini-2.5-flash',              // 通用对话（映射到Gemini）
  THINKING: 'gemini-2.5-pro-thinking',    // 深度思考模型
} as const;

export class VectorEngineService {
  private baseUrl: string = 'https://api.vectorengine.ai';
  private apiKey: string;

  constructor(apiKey: string) {
    this.apiKey = apiKey;
  }

  /**
   * 发送聊天请求
   */
  async chat(messages: Message[], options: ChatOptions = {}): Promise<ChatResponse> {
    const response = await fetch(`${this.baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: options.model || MODELS.GPT51,
        messages,
        temperature: options.temperature ?? 0.7,
        max_tokens: options.maxTokens ?? 4096,
        top_p: options.topP ?? 1,
        stream: false,
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`VectorEngine API error: ${response.status} - ${error}`);
    }

    return response.json();
  }

  /**
   * 流式聊天请求
   */
  async *chatStream(messages: Message[], options: ChatOptions = {}): AsyncGenerator<string> {
    const response = await fetch(`${this.baseUrl}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: options.model || MODELS.GPT51,
        messages,
        temperature: options.temperature ?? 0.7,
        max_tokens: options.maxTokens ?? 4096,
        stream: true,
      }),
    });

    if (!response.ok) {
      throw new Error(`VectorEngine API error: ${response.status}`);
    }

    const reader = response.body?.getReader();
    const decoder = new TextDecoder();

    if (!reader) {
      throw new Error('No response body');
    }

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      const chunk = decoder.decode(value);
      const lines = chunk.split('\n').filter(line => line.startsWith('data: '));

      for (const line of lines) {
        const data = line.slice(6).trim();
        if (data === '[DONE]') return;

        try {
          const parsed = JSON.parse(data);
          const content = parsed.choices[0]?.delta?.content;
          if (content) yield content;
        } catch {
          // Skip invalid JSON
        }
      }
    }
  }

  /**
   * 生成财报分析
   */
  async analyzeFinancialReport(
    systemPrompt: string,
    userPrompt: string,
    options: ChatOptions = {}
  ): Promise<string> {
    const messages: Message[] = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ];

    const response = await this.chat(messages, {
      model: MODELS.GPT51,
      temperature: 0.3, // 财报分析使用较低温度确保准确性
      ...options,
    });

    return response.choices[0]?.message?.content || '';
  }

  /**
   * 生成漫画脚本和图片
   */
  async generateComicContent(analysisData: string): Promise<string> {
    const systemPrompt = `你是一个专业的财报漫画创作者。
请根据提供的财报分析数据，创作一个简洁有趣的漫画脚本。
漫画应该用简单易懂的方式展示公司的财务状况。
输出格式为JSON数组，包含3-4个面板，每个面板包含:
- scene: 场景描述
- caption: 旁白文字
- dialogue: 对话（可选）
- imagePrompt: 用于生成图片的英文提示词`;

    const response = await this.chat([
      { role: 'system', content: systemPrompt },
      { role: 'user', content: `请为以下财报分析创作漫画脚本:\n\n${analysisData}` },
    ], {
      model: MODELS.GPT51,
      temperature: 0.7,
    });

    return response.choices[0]?.message?.content || '';
  }

  /**
   * 生成图片（使用Gemini模型）
   */
  async generateImage(prompt: string): Promise<string> {
    const response = await fetch(`${this.baseUrl}/v1/images/generations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: MODELS.GEMINI,
        prompt,
        n: 1,
        size: '1024x1024',
        style: 'vivid',
      }),
    });

    if (!response.ok) {
      throw new Error(`Image generation error: ${response.status}`);
    }

    const result = await response.json() as { data: Array<{ url: string }> };
    return result.data[0]?.url || '';
  }
}

// 创建服务实例的工厂函数
export function createVectorEngineService(apiKey: string): VectorEngineService {
  return new VectorEngineService(apiKey);
}
