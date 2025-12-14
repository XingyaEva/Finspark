# Genspark 财报分析系统

## 项目概览
- **名称**: Genspark Financial Analysis System
- **目标**: 基于多Agent协同架构的智能财报分析平台
- **特点**: 10大Agent并行/串行混合编排，深度解读企业财务健康状况

## 在线预览
- **预览URL**: https://3000-izw10rshq3gbc8cfot9vd-82b888ba.sandbox.novita.ai

## 系统架构

### Multi-Agent 协同架构
```
Financial Analysis Orchestrator
│ 
├── Phase 1: 并行执行 (Promise.all)
│   ├── Profitability Agent (利润表分析)
│   ├── Balance Sheet Agent (资产负债表分析)
│   └── Cash Flow Agent (现金流量表分析)
│ 
├── Phase 2: 依赖执行
│   ├── Earnings Quality Agent (三表联动分析)
│   ├── Risk & Leverage Agent (风险评估)
│   └── Business Insight Agent (业务映射)
│ 
├── Phase 3: 可选执行
│   ├── Business Model Agent (商业模式分析)
│   └── Forecast Agent (业绩预测)
│ 
└── Final Phase: 汇总
    └── Final Investment Conclusion Agent (投资结论)
```

### 编排策略
- **DAG混合编排**: 结合并行、串行和条件分支
- **Phase 1**: 三表分析并行执行（约15秒）
- **Phase 2**: 依赖Phase 1结果，部分可并行
- **Phase 3**: 按需执行深度分析
- **Final**: 整合所有结果生成投资结论

## 技术栈

| 层级 | 技术选型 |
|------|----------|
| 前端 | 原生JS + TailwindCSS + Chart.js |
| 后端 | Hono + TypeScript |
| 部署 | Cloudflare Pages |
| 数据库 | Cloudflare D1 (SQLite) |
| 缓存 | Cloudflare KV |
| AI模型 | VectorEngine API (GPT-5.1) |
| 股票数据 | Tushare Pro API |

## 数据存储

### D1 数据库表结构
| 表名 | 描述 | 主要字段 |
|------|------|----------|
| `stocks` | 股票基础信息 | ts_code, name, industry, is_hot |
| `stocks_fts` | 全文搜索索引(FTS5) | name, symbol, ts_code, industry |
| `users` | 用户数据 | email, name, subscription_tier |
| `analysis_reports` | 分析报告 | company_code, status, result_json |

### 股票搜索策略
1. **本地优先**: 优先从 D1 数据库查询（LIKE 模糊匹配）
2. **Tushare 降级**: 本地无结果时调用 Tushare API
3. **自动缓存**: 新发现的股票自动保存到本地 D1
4. **FTS5 增强**: 支持英文/代码的全文搜索

### 预置数据
- 169 家 A 股上市公司（银行、白酒、科技、新能源等主流板块）
- 热门股票标记（茅台、平安、比亚迪等）
- 支持按名称、代码、行业搜索

## API 接口

### 股票相关
| 接口 | 方法 | 描述 |
|------|------|------|
| `/api/stock/search?q=` | GET | 搜索股票（支持中文名、代码、行业） |
| `/api/stock/basic/:code` | GET | 股票基本信息 |
| `/api/stock/daily/:code` | GET | 日线数据 |
| `/api/stock/financial/:code/:type` | GET | 财务数据 (income/balance/cashflow) |
| `/api/stock/hot` | GET | 热门股票推荐 |

### 分析相关
| 接口 | 方法 | 描述 |
|------|------|------|
| `/api/analyze/start` | POST | 开始分析 |
| `/api/analyze/status/:id` | GET | 查询状态 |
| `/api/analyze/result/:id` | GET | 获取结果 |
| `/api/analyze/stream/:id` | GET | 流式进度(SSE) |

### 系统相关
| 接口 | 方法 | 描述 |
|------|------|------|
| `/api/health` | GET | 服务健康状态（含数据库状态） |
| `/api/db/status` | GET | 数据库初始化状态 |

## Tushare 缓存策略

| 数据类型 | 缓存TTL | Key格式 |
|----------|---------|---------|
| 股票基本信息 | 7天 | `stock:basic:{code}` |
| 历史日线 | 30天 | `stock:daily:{code}:{date}` |
| 当日数据 | 5分钟 | `stock:realtime:{code}` |
| 财务报表 | 24小时 | `finance:{code}:{type}:{period}` |

### 频率限制
- 令牌桶算法：容量50，补充率0.8/秒
- 适配Tushare 120积分限制（50次/分钟）

## 本地开发

```bash
# 安装依赖
npm install

# 构建
npm run build

# 初始化数据库（首次）
npm run db:migrate:local
npm run db:seed

# 启动开发服务器
pm2 start ecosystem.config.cjs

# 查看日志
pm2 logs --nostream

# 停止服务
pm2 delete all

# 重置数据库（清空重建）
npm run db:reset
```

### 数据库命令
```bash
# 查看股票数量
npm run db:status

# 执行 SQL 查询
npm run db:console -- --command="SELECT * FROM stocks WHERE name LIKE '%茅台%';"

# 应用迁移到生产环境
npm run db:migrate:prod
```

## 环境变量

在 `.dev.vars` 文件中配置：
```
VECTORENGINE_API_KEY=your-api-key
TUSHARE_TOKEN=your-tushare-token
JWT_SECRET=your-jwt-secret
```

## 部署

```bash
# 构建并部署到Cloudflare Pages
npm run deploy:prod

# 创建生产 D1 数据库
wrangler d1 create genspark-financial-db

# 应用迁移
npm run db:migrate:prod

# 设置生产环境密钥
wrangler pages secret put VECTORENGINE_API_KEY
wrangler pages secret put TUSHARE_TOKEN
wrangler pages secret put JWT_SECRET
```

## 开发进度

### 已完成
- [x] 项目基础架构搭建
- [x] Multi-Agent编排器设计与实现
- [x] VectorEngine API封装
- [x] Tushare API封装及缓存策略
- [x] **D1 数据库集成（股票基础数据）**
- [x] **本地优先 + Tushare降级搜索策略**
- [x] **预置169家A股上市公司数据**
- [x] 前端首页（黑金风格）
- [x] 前端分析页面
- [x] API路由实现
- [x] 类型定义完善

### 待完成
- [ ] 用户认证系统
- [ ] 分析报告持久化到D1
- [ ] AI漫画生成功能
- [ ] PDF报告导出
- [ ] 用户收藏功能
- [ ] 更多股票数据批量导入

## 项目结构

```
webapp/
├── src/
│   ├── agents/           # Agent系统
│   │   ├── orchestrator.ts  # 编排器
│   │   └── prompts.ts       # Agent提示词
│   ├── services/         # 服务层
│   │   ├── vectorengine.ts  # AI API
│   │   ├── tushare.ts       # Tushare API
│   │   └── stockdb.ts       # D1 股票数据库服务
│   ├── routes/           # API路由
│   │   └── api.ts
│   ├── types/            # TypeScript类型
│   │   └── index.ts
│   └── index.tsx         # 主入口
├── migrations/           # D1 数据库迁移
│   └── 0001_stock_tables.sql
├── docs/
│   └── TECHNICAL_DESIGN.md  # 技术设计文档
├── public/               # 静态资源
├── seed.sql              # 股票初始数据
├── ecosystem.config.cjs  # PM2配置
├── wrangler.jsonc        # Cloudflare配置
└── package.json
```

## 许可证

MIT License

---
*最后更新: 2024-12-14*
