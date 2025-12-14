# Genspark 财报分析系统 - 技术设计文档

## 一、系统架构概览

### 1.1 总体架构图

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│                              前端 (Frontend)                                      │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐            │
│  │   首页      │  │ 企业分析页  │  │ 股票分析页  │  │ AI漫画页   │            │
│  │  (黑金风格) │  │             │  │             │  │             │            │
│  └─────────────┘  └─────────────┘  └─────────────┘  └─────────────┘            │
└───────────────────────────────────┬─────────────────────────────────────────────┘
                                    │ HTTP/SSE
                                    ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│                              API Gateway (Hono)                                   │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐            │
│  │ /api/auth/* │  │ /api/analyze│  │ /api/stock/*│  │ /api/comic/*│            │
│  └─────────────┘  └─────────────┘  └─────────────┘  └─────────────┘            │
└───────────────────────────────────┬─────────────────────────────────────────────┘
                                    │
┌───────────────────────────────────┴─────────────────────────────────────────────┐
│                         Orchestrator (编排层)                                     │
│  ┌─────────────────────────────────────────────────────────────────────────┐    │
│  │                    Analysis Planning Agent                                │    │
│  │                    (分析规划、任务分解、依赖管理)                           │    │
│  └─────────────────────────────────────────────────────────────────────────┘    │
│                                    │                                             │
│         ┌──────────────────────────┼──────────────────────────┐                │
│         ▼                          ▼                          ▼                │
│  ┌─────────────┐           ┌─────────────┐           ┌─────────────┐          │
│  │ Phase 1     │           │ Phase 2     │           │ Phase 3     │          │
│  │ 并行执行    │           │ 依赖执行    │           │ 汇总整合    │          │
│  │             │           │             │           │             │          │
│  │ • Profit    │           │ • Cross-    │           │ • Forecast  │          │
│  │ • Balance   │  ──────▶  │   Check     │  ──────▶  │ • Final     │          │
│  │ • CashFlow  │           │ • Risk      │           │   Conclusion│          │
│  │             │           │ • Business  │           │             │          │
│  └─────────────┘           └─────────────┘           └─────────────┘          │
└─────────────────────────────────────────────────────────────────────────────────┘
                                    │
┌───────────────────────────────────┴─────────────────────────────────────────────┐
│                           服务层 (Services)                                       │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐            │
│  │ VectorEngine│  │ Tushare     │  │ 东方财富    │  │ Cache       │            │
│  │ Service     │  │ Service     │  │ Parser      │  │ Service     │            │
│  └─────────────┘  └─────────────┘  └─────────────┘  └─────────────┘            │
└─────────────────────────────────────────────────────────────────────────────────┘
                                    │
┌───────────────────────────────────┴─────────────────────────────────────────────┐
│                           存储层 (Storage)                                        │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐                             │
│  │ Cloudflare  │  │ Cloudflare  │  │ Cloudflare  │                             │
│  │ D1 (SQLite) │  │ KV Storage  │  │ R2 Storage  │                             │
│  │ • 用户数据   │  │ • 缓存数据   │  │ • 漫画图片   │                             │
│  │ • 分析报告   │  │ • Session   │  │ • 财报PDF   │                             │
│  └─────────────┘  └─────────────┘  └─────────────┘                             │
└─────────────────────────────────────────────────────────────────────────────────┘
```

### 1.2 技术选型详情

| 层级 | 技术选型 | 说明 |
|------|----------|------|
| 前端框架 | 原生JS + TailwindCSS | 轻量级，CDN引入 |
| 后端框架 | Hono + TypeScript | 适合Cloudflare Workers |
| 部署平台 | Cloudflare Pages | 边缘部署，全球加速 |
| 主数据库 | Cloudflare D1 | SQLite兼容，无服务器 |
| 缓存存储 | Cloudflare KV | 高性能键值存储 |
| 文件存储 | Cloudflare R2 | S3兼容对象存储 |
| AI模型 | VectorEngine API | GPT-5.1 + Gemini |
| 股票数据 | Tushare Pro API | 国内股票数据 |
| 财报数据 | 东方财富 API | 公开财报解析 |

---

## 二、Multi-Agent 编排策略

### 2.1 编排模式选择：DAG混合编排（Hybrid Orchestration）

基于需求分析，采用 **DAG混合编排模式**，结合串行、并行和条件分支：

```
┌────────────────────────────────────────────────────────────────────┐
│                    Analysis Planning Agent                          │
│                    (入口：规划分析路径)                              │
└───────────────────────────────┬────────────────────────────────────┘
                                │
                                ▼
┌────────────────────────────────────────────────────────────────────┐
│                     Phase 1: 并行执行 (Promise.all)                 │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐             │
│  │ Profitability│  │ Balance Sheet│  │ Cash Flow    │             │
│  │ Agent        │  │ Agent        │  │ Agent        │             │
│  │ (利润表)     │  │ (资产负债表)  │  │ (现金流量表)  │             │
│  └──────────────┘  └──────────────┘  └──────────────┘             │
└───────────────────────────────┼────────────────────────────────────┘
                                │ await Promise.all()
                                ▼
┌────────────────────────────────────────────────────────────────────┐
│                     Phase 2: 串行依赖执行                           │
│  ┌──────────────────────────────────────────────────────┐         │
│  │              Earnings Quality Agent                   │         │
│  │              (三表联动分析 - 需要Phase1全部结果)       │         │
│  └──────────────────────────────────────────────────────┘         │
│                           │                                        │
│         ┌─────────────────┴─────────────────┐                      │
│         ▼                                   ▼                      │
│  ┌──────────────┐                    ┌──────────────┐             │
│  │ Risk Agent   │    并行执行         │ Business     │             │
│  │ (风险分析)   │                    │ Insight Agent│             │
│  │              │                    │ (业务映射)   │             │
│  └──────────────┘                    └──────────────┘             │
└───────────────────────────────┼────────────────────────────────────┘
                                │
                                ▼
┌────────────────────────────────────────────────────────────────────┐
│                     Phase 3: 条件分支执行                           │
│  ┌──────────────────────────────────────────────────────┐         │
│  │      Business Model & Culture Agent (可选)            │         │
│  │      (商业模式分析 - 仅深度分析时执行)                 │         │
│  └──────────────────────────────────────────────────────┘         │
│                           │                                        │
│                           ▼                                        │
│  ┌──────────────────────────────────────────────────────┐         │
│  │                   Forecast Agent                      │         │
│  │                   (业绩预测)                          │         │
│  └──────────────────────────────────────────────────────┘         │
└───────────────────────────────┼────────────────────────────────────┘
                                │
                                ▼
┌────────────────────────────────────────────────────────────────────┐
│                     Final Phase: 汇总整合                           │
│  ┌──────────────────────────────────────────────────────┐         │
│  │           Final Investment Conclusion Agent           │         │
│  │           (整合所有Agent结果，输出投资建议)            │         │
│  └──────────────────────────────────────────────────────┘         │
└────────────────────────────────────────────────────────────────────┘
```

### 2.2 Orchestrator 类型对比

| Orchestrator类型 | 描述 | 适用场景 | 本项目采用 |
|------------------|------|----------|-----------|
| Sequential | 串行执行所有Agent | 简单流程，强依赖 | 部分采用 |
| Parallel | 并行执行所有Agent | 无依赖任务 | Phase 1 |
| DAG (有向无环图) | 根据依赖关系编排 | 复杂依赖 | ✅ 主要采用 |
| Dynamic | 运行时动态决定 | 不确定流程 | Phase 3 |
| Hierarchical | 分层编排 | 大规模Agent | 未来扩展 |

---

## 三、Tushare 数据缓存策略

### 3.1 缓存架构设计

```
   请求流程:
   
   Client Request
         │
         ▼
   ┌─────────────┐    Cache Hit     ┌─────────────┐
   │  检查KV缓存  │ ──────────────▶ │  返回缓存数据 │
   └─────────────┘                  └─────────────┘
         │ Cache Miss
         ▼
   ┌─────────────┐
   │  检查频率限制 │
   │  (令牌桶)    │
   └─────────────┘
         │ Pass
         ▼
   ┌─────────────┐                  ┌─────────────┐
   │ 调用Tushare │ ──────────────▶ │ 写入KV缓存  │
   │    API      │                  │ (设置TTL)   │
   └─────────────┘                  └─────────────┘
```

### 3.2 数据分类与TTL设置

| 数据类型 | 更新频率 | 缓存TTL | KV Key格式 |
|----------|----------|---------|------------|
| 股票基本信息 | 极少变动 | 7天 | `stock:basic:{ts_code}` |
| 日线行情(历史) | 不变 | 30天 | `stock:daily:{ts_code}:{date}` |
| 日线行情(当日) | 实时 | 5分钟 | `stock:daily:today:{ts_code}` |
| 财务报表 | 季度 | 24小时 | `finance:{ts_code}:{report_type}:{period}` |
| 公司基本信息 | 偶尔变动 | 3天 | `company:{ts_code}` |
| 行业分类 | 极少变动 | 7天 | `industry:{ts_code}` |

### 3.3 频率限制配置

根据Tushare积分规则设计：

```typescript
const RateLimitConfig = {
  // 当前积分级别: 120积分 (免费)
  level120: {
    maxPerMinute: 50,
    maxPerDay: 8000,
  },
  // 升级后: 2000积分
  level2000: {
    maxPerMinute: 200,
    maxPerDay: 100000,
  },
  // 令牌桶配置
  tokenBucket: {
    capacity: 50,
    refillRate: 0.8, // 每秒补充
    refillInterval: 1000
  }
}
```

---

## 四、VectorEngine API 封装

### 4.1 统一API接口设计

VectorEngine 兼容 OpenAI 协议，使用以下配置：

```typescript
const VectorEngineConfig = {
  baseUrl: 'https://api.vectorengine.ai',
  models: {
    gpt51: 'gpt-5.1',                     // 财报分析主模型
    gemini: 'gemini-flash-pro-preview',   // Nano Banana 漫画生成
    gpt4o: 'gpt-4o',                      // 通用对话
  }
}
```

### 4.2 调用封装示例

```typescript
async function chatCompletion(messages: Message[], model = 'gpt-5.1') {
  const response = await fetch(`${baseUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.7,
      max_tokens: 4096,
    }),
  });
  return response.json();
}
```

---

## 五、数据结构设计

### 5.1 数据库表结构 (D1)

```sql
-- 用户表
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name TEXT,
  avatar_url TEXT,
  subscription_tier TEXT DEFAULT 'free',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 分析报告表
CREATE TABLE analysis_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  company_code TEXT NOT NULL,
  company_name TEXT NOT NULL,
  report_type TEXT NOT NULL,
  report_period TEXT NOT NULL,
  status TEXT DEFAULT 'pending',
  planning_result TEXT,
  profitability_result TEXT,
  balance_sheet_result TEXT,
  cash_flow_result TEXT,
  earnings_quality_result TEXT,
  risk_result TEXT,
  business_insight_result TEXT,
  business_model_result TEXT,
  forecast_result TEXT,
  final_conclusion TEXT,
  comic_data TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- 股票收藏表
CREATE TABLE user_favorites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  stock_code TEXT NOT NULL,
  stock_name TEXT NOT NULL,
  notes TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(user_id, stock_code)
);
```

---

## 六、API 接口设计

### 6.1 认证接口

| 接口 | 方法 | 描述 |
|------|------|------|
| `/api/auth/register` | POST | 用户注册 |
| `/api/auth/login` | POST | 用户登录 |
| `/api/auth/profile` | GET | 获取用户信息 |

### 6.2 财报分析接口

| 接口 | 方法 | 描述 |
|------|------|------|
| `/api/analyze/start` | POST | 开始分析 |
| `/api/analyze/status/:id` | GET | 查询分析状态 |
| `/api/analyze/result/:id` | GET | 获取分析结果 |
| `/api/analyze/stream/:id` | GET | 流式获取进度(SSE) |

### 6.3 股票数据接口

| 接口 | 方法 | 描述 |
|------|------|------|
| `/api/stock/search` | GET | 搜索股票 |
| `/api/stock/basic/:code` | GET | 股票基本信息 |
| `/api/stock/daily/:code` | GET | 日线数据 |
| `/api/stock/financial/:code/:type` | GET | 财务数据 |

### 6.4 漫画生成接口

| 接口 | 方法 | 描述 |
|------|------|------|
| `/api/comic/generate` | POST | 生成漫画 |
| `/api/comic/:reportId` | GET | 获取漫画 |

---

## 七、用户体系设计

### 7.1 认证方案

采用 JWT Token 认证：

```typescript
interface JWTPayload {
  userId: number;
  email: string;
  tier: 'free' | 'pro' | 'enterprise';
  iat: number;
  exp: number;
}
```

### 7.2 订阅层级

| 层级 | 功能 | 限制 |
|------|------|------|
| Free | 基础分析 | 5次/月 |
| Pro | 完整分析+漫画 | 50次/月 |
| Enterprise | 无限制+API | 无限制 |

---

## 八、开发任务分解

### Phase 1: 基础架构 (Week 1)
- [x] 项目初始化
- [ ] D1数据库表创建
- [ ] KV缓存服务
- [ ] 用户认证系统

### Phase 2: 数据服务 (Week 2)
- [ ] VectorEngine API封装
- [ ] Tushare API封装
- [ ] 东方财富解析器
- [ ] 数据标准化

### Phase 3: Agent系统 (Week 3-4)
- [ ] Orchestrator编排器
- [ ] 10个分析Agent实现
- [ ] 结果聚合
- [ ] 流式响应

### Phase 4: 前端开发 (Week 5)
- [ ] 首页(黑金风格)
- [ ] 企业分析页
- [ ] 股票分析页
- [ ] AI漫画页

### Phase 5: 测试部署 (Week 6)
- [ ] 单元测试
- [ ] 集成测试
- [ ] 生产部署

---

*文档版本: v1.0*
*最后更新: 2024-12*
