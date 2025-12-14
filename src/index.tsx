import { Hono } from 'hono';
import { cors } from 'hono/cors';
import api from './routes/api';
import type { Bindings } from './types';

const app = new Hono<{ Bindings: Bindings }>();

// 全局CORS
app.use('/*', cors());

// API路由
app.route('/api', api);

// ============ 首页 ============
app.get('/', (c) => {
  return c.html(`
<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Genspark 财报分析系统</title>
    <script src="https://cdn.tailwindcss.com"></script>
    <link href="https://cdn.jsdelivr.net/npm/@fortawesome/fontawesome-free@6.4.0/css/all.min.css" rel="stylesheet">
    <style>
        @import url('https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@300;400;500;700&display=swap');
        
        body {
            font-family: 'Noto Sans SC', sans-serif;
            background: linear-gradient(135deg, #0a0a0a 0%, #1a1a2e 100%);
            min-height: 100vh;
        }
        
        .gold-text {
            color: #d4af37;
        }
        
        .gold-border {
            border-color: #d4af37;
        }
        
        .gold-glow {
            box-shadow: 0 0 20px rgba(212, 175, 55, 0.3);
        }
        
        .gold-gradient {
            background: linear-gradient(135deg, #d4af37 0%, #f5d17e 50%, #d4af37 100%);
            -webkit-background-clip: text;
            -webkit-text-fill-color: transparent;
            background-clip: text;
        }
        
        .card-hover:hover {
            transform: translateY(-4px);
            box-shadow: 0 10px 40px rgba(212, 175, 55, 0.2);
        }
        
        .search-input {
            background: rgba(255, 255, 255, 0.05);
            border: 1px solid rgba(212, 175, 55, 0.3);
            transition: all 0.3s ease;
        }
        
        .search-input:focus {
            border-color: #d4af37;
            box-shadow: 0 0 20px rgba(212, 175, 55, 0.3);
            outline: none;
        }
        
        .stock-card {
            background: rgba(255, 255, 255, 0.03);
            border: 1px solid rgba(212, 175, 55, 0.2);
            transition: all 0.3s ease;
        }
        
        .stock-card:hover {
            background: rgba(255, 255, 255, 0.08);
            border-color: #d4af37;
            transform: translateY(-2px);
        }
        
        .btn-gold {
            background: linear-gradient(135deg, #d4af37 0%, #f5d17e 100%);
            color: #0a0a0a;
            font-weight: 600;
            transition: all 0.3s ease;
        }
        
        .btn-gold:hover {
            transform: scale(1.02);
            box-shadow: 0 5px 20px rgba(212, 175, 55, 0.4);
        }
        
        .loading-dot {
            animation: pulse 1.5s infinite;
        }
        
        @keyframes pulse {
            0%, 100% { opacity: 0.3; }
            50% { opacity: 1; }
        }
        
        .search-results {
            background: rgba(26, 26, 46, 0.95);
            border: 1px solid rgba(212, 175, 55, 0.3);
            backdrop-filter: blur(10px);
        }
    </style>
</head>
<body class="text-white">
    <!-- 导航栏 -->
    <nav class="fixed top-0 left-0 right-0 z-50 bg-black/80 backdrop-blur-md border-b border-gray-800">
        <div class="max-w-7xl mx-auto px-4 py-4 flex items-center justify-between">
            <div class="flex items-center space-x-3">
                <i class="fas fa-chart-line text-2xl gold-text"></i>
                <span class="text-xl font-bold gold-gradient">Genspark 财报分析</span>
            </div>
            <div class="flex items-center space-x-6">
                <a href="#" class="text-gray-400 hover:text-white transition">首页</a>
                <a href="#" class="text-gray-400 hover:text-white transition">分析报告</a>
                <a href="#" class="text-gray-400 hover:text-white transition">AI漫画</a>
                <button class="btn-gold px-4 py-2 rounded-lg">
                    <i class="fas fa-user mr-2"></i>登录
                </button>
            </div>
        </div>
    </nav>

    <!-- 主内容区 -->
    <main class="pt-24 pb-16 px-4">
        <div class="max-w-5xl mx-auto">
            <!-- Hero区域 -->
            <div class="text-center mb-12">
                <h1 class="text-5xl font-bold mb-4">
                    <span class="gold-gradient">AI驱动的</span>
                    <span class="text-white">智能财报分析</span>
                </h1>
                <p class="text-gray-400 text-lg max-w-2xl mx-auto">
                    多Agent协同分析，深度解读企业财务健康状况，
                    为您提供专业的投资决策支持
                </p>
            </div>

            <!-- 搜索框 -->
            <div class="relative max-w-2xl mx-auto mb-16">
                <div class="relative">
                    <i class="fas fa-search absolute left-5 top-1/2 -translate-y-1/2 text-gray-500"></i>
                    <input 
                        type="text" 
                        id="searchInput"
                        class="search-input w-full py-4 pl-14 pr-32 rounded-xl text-white text-lg"
                        placeholder="输入股票代码或公司名称..."
                    >
                    <button 
                        id="searchBtn"
                        class="btn-gold absolute right-2 top-1/2 -translate-y-1/2 px-6 py-2 rounded-lg"
                    >
                        <i class="fas fa-rocket mr-2"></i>开始分析
                    </button>
                </div>
                
                <!-- 搜索结果下拉 -->
                <div id="searchResults" class="hidden absolute w-full mt-2 rounded-xl overflow-hidden search-results z-50">
                    <!-- 搜索结果会动态插入 -->
                </div>
            </div>

            <!-- 热门股票 -->
            <div class="mb-16">
                <h2 class="text-xl font-semibold mb-6 flex items-center">
                    <i class="fas fa-fire gold-text mr-3"></i>
                    <span class="gold-gradient">热门企业</span>
                </h2>
                <div id="hotStocks" class="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <!-- 热门股票卡片会动态插入 -->
                    <div class="stock-card rounded-xl p-4 text-center">
                        <div class="loading-dot">加载中...</div>
                    </div>
                </div>
            </div>

            <!-- 功能特点 -->
            <div class="grid md:grid-cols-3 gap-6">
                <div class="stock-card card-hover rounded-xl p-6">
                    <div class="w-12 h-12 rounded-full bg-gradient-to-r from-yellow-600 to-yellow-400 flex items-center justify-center mb-4">
                        <i class="fas fa-brain text-white text-xl"></i>
                    </div>
                    <h3 class="text-lg font-semibold mb-2 gold-text">10大Agent协同</h3>
                    <p class="text-gray-400 text-sm">
                        利润表、资产负债表、现金流、三表联动等多维度智能分析
                    </p>
                </div>
                
                <div class="stock-card card-hover rounded-xl p-6">
                    <div class="w-12 h-12 rounded-full bg-gradient-to-r from-yellow-600 to-yellow-400 flex items-center justify-center mb-4">
                        <i class="fas fa-chart-bar text-white text-xl"></i>
                    </div>
                    <h3 class="text-lg font-semibold mb-2 gold-text">实时数据分析</h3>
                    <p class="text-gray-400 text-sm">
                        接入Tushare数据源，获取最新财务报表和市场数据
                    </p>
                </div>
                
                <div class="stock-card card-hover rounded-xl p-6">
                    <div class="w-12 h-12 rounded-full bg-gradient-to-r from-yellow-600 to-yellow-400 flex items-center justify-center mb-4">
                        <i class="fas fa-palette text-white text-xl"></i>
                    </div>
                    <h3 class="text-lg font-semibold mb-2 gold-text">AI漫画解读</h3>
                    <p class="text-gray-400 text-sm">
                        将复杂财报转化为生动有趣的漫画，让分析更易懂
                    </p>
                </div>
            </div>
        </div>
    </main>

    <!-- 页脚 -->
    <footer class="border-t border-gray-800 py-8">
        <div class="max-w-7xl mx-auto px-4 text-center text-gray-500 text-sm">
            <p>© 2024 Genspark 财报分析系统 | Powered by VectorEngine AI</p>
        </div>
    </footer>

    <script>
        // 搜索功能
        const searchInput = document.getElementById('searchInput');
        const searchResults = document.getElementById('searchResults');
        const searchBtn = document.getElementById('searchBtn');
        const hotStocksContainer = document.getElementById('hotStocks');
        
        let searchTimeout;
        let selectedStock = null;
        
        // 加载热门股票
        async function loadHotStocks() {
            try {
                const response = await fetch('/api/stock/hot');
                const data = await response.json();
                
                if (data.success) {
                    hotStocksContainer.innerHTML = data.data.map(stock => \`
                        <div class="stock-card rounded-xl p-4 cursor-pointer" onclick="selectStock('\${stock.code}', '\${stock.name}')">
                            <div class="text-lg font-semibold gold-text">\${stock.name}</div>
                            <div class="text-sm text-gray-400">\${stock.code}</div>
                            <div class="text-xs text-gray-500 mt-1">\${stock.industry}</div>
                        </div>
                    \`).join('');
                }
            } catch (error) {
                console.error('Load hot stocks error:', error);
            }
        }
        
        // 搜索股票
        async function searchStocks(keyword) {
            if (keyword.length < 2) {
                searchResults.classList.add('hidden');
                return;
            }
            
            try {
                const response = await fetch(\`/api/stock/search?q=\${encodeURIComponent(keyword)}\`);
                const data = await response.json();
                
                if (data.success && data.results.length > 0) {
                    searchResults.innerHTML = data.results.map(stock => \`
                        <div class="p-4 hover:bg-white/10 cursor-pointer flex items-center justify-between"
                             onclick="selectStock('\${stock.code}', '\${stock.name}')">
                            <div>
                                <div class="font-semibold">\${stock.name}</div>
                                <div class="text-sm text-gray-400">\${stock.code}</div>
                            </div>
                            <div class="text-xs text-gray-500">\${stock.industry || ''}</div>
                        </div>
                    \`).join('');
                    searchResults.classList.remove('hidden');
                } else {
                    searchResults.innerHTML = '<div class="p-4 text-gray-400 text-center">未找到相关股票</div>';
                    searchResults.classList.remove('hidden');
                }
            } catch (error) {
                console.error('Search error:', error);
            }
        }
        
        // 选择股票
        function selectStock(code, name) {
            selectedStock = { code, name };
            searchInput.value = \`\${name} (\${code})\`;
            searchResults.classList.add('hidden');
        }
        
        // 开始分析
        async function startAnalysis() {
            if (!selectedStock) {
                alert('请先选择一个股票');
                return;
            }
            
            // 跳转到分析页面
            window.location.href = \`/analysis?code=\${selectedStock.code}&name=\${encodeURIComponent(selectedStock.name)}\`;
        }
        
        // 事件监听
        searchInput.addEventListener('input', (e) => {
            clearTimeout(searchTimeout);
            searchTimeout = setTimeout(() => searchStocks(e.target.value), 300);
        });
        
        searchInput.addEventListener('focus', () => {
            if (searchInput.value.length >= 2) {
                searchResults.classList.remove('hidden');
            }
        });
        
        document.addEventListener('click', (e) => {
            if (!searchInput.contains(e.target) && !searchResults.contains(e.target)) {
                searchResults.classList.add('hidden');
            }
        });
        
        searchBtn.addEventListener('click', startAnalysis);
        
        searchInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                startAnalysis();
            }
        });
        
        // 初始化
        loadHotStocks();
    </script>
</body>
</html>
  `);
});

// ============ 分析页面 ============
app.get('/analysis', (c) => {
  return c.html(`
<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>财报分析 - Genspark</title>
    <script src="https://cdn.tailwindcss.com"></script>
    <link href="https://cdn.jsdelivr.net/npm/@fortawesome/fontawesome-free@6.4.0/css/all.min.css" rel="stylesheet">
    <script src="https://cdn.jsdelivr.net/npm/chart.js"></script>
    <style>
        @import url('https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@300;400;500;700&display=swap');
        body { font-family: 'Noto Sans SC', sans-serif; background: #0a0a0a; min-height: 100vh; }
        .gold-text { color: #d4af37; }
        .gold-gradient { background: linear-gradient(135deg, #d4af37 0%, #f5d17e 50%, #d4af37 100%); -webkit-background-clip: text; -webkit-text-fill-color: transparent; }
        .card { background: rgba(255, 255, 255, 0.03); border: 1px solid rgba(212, 175, 55, 0.2); }
        .progress-bar { background: linear-gradient(90deg, #d4af37 0%, #f5d17e 100%); }
        .agent-item.completed { border-color: #22c55e; }
        .agent-item.processing { border-color: #d4af37; animation: pulse 1.5s infinite; }
        @keyframes pulse { 0%, 100% { opacity: 0.6; } 50% { opacity: 1; } }
    </style>
</head>
<body class="text-white">
    <nav class="fixed top-0 left-0 right-0 z-50 bg-black/80 backdrop-blur-md border-b border-gray-800">
        <div class="max-w-7xl mx-auto px-4 py-4 flex items-center justify-between">
            <a href="/" class="flex items-center space-x-3">
                <i class="fas fa-chart-line text-2xl gold-text"></i>
                <span class="text-xl font-bold gold-gradient">Genspark 财报分析</span>
            </a>
        </div>
    </nav>

    <main class="pt-24 pb-16 px-4">
        <div class="max-w-6xl mx-auto">
            <!-- 公司信息头部 -->
            <div class="card rounded-xl p-6 mb-8">
                <div class="flex items-center justify-between">
                    <div>
                        <h1 id="companyName" class="text-3xl font-bold gold-gradient">加载中...</h1>
                        <p id="companyCode" class="text-gray-400 mt-1"></p>
                    </div>
                    <div id="analysisStatus" class="text-right">
                        <div class="text-sm text-gray-400">分析状态</div>
                        <div class="text-lg gold-text font-semibold">准备中</div>
                    </div>
                </div>
                
                <!-- 进度条 -->
                <div class="mt-6">
                    <div class="flex justify-between text-sm text-gray-400 mb-2">
                        <span id="currentPhase">初始化</span>
                        <span id="progressPercent">0%</span>
                    </div>
                    <div class="w-full h-2 bg-gray-800 rounded-full overflow-hidden">
                        <div id="progressBar" class="progress-bar h-full rounded-full transition-all duration-500" style="width: 0%"></div>
                    </div>
                </div>
            </div>

            <!-- Agent执行状态 -->
            <div class="grid md:grid-cols-5 gap-4 mb-8" id="agentStatus">
                <div class="agent-item card rounded-lg p-3 text-center border-2 border-gray-700">
                    <i class="fas fa-clipboard-list gold-text mb-2"></i>
                    <div class="text-xs text-gray-400">分析规划</div>
                </div>
                <div class="agent-item card rounded-lg p-3 text-center border-2 border-gray-700">
                    <i class="fas fa-chart-line gold-text mb-2"></i>
                    <div class="text-xs text-gray-400">利润表</div>
                </div>
                <div class="agent-item card rounded-lg p-3 text-center border-2 border-gray-700">
                    <i class="fas fa-balance-scale gold-text mb-2"></i>
                    <div class="text-xs text-gray-400">资产负债表</div>
                </div>
                <div class="agent-item card rounded-lg p-3 text-center border-2 border-gray-700">
                    <i class="fas fa-money-bill-wave gold-text mb-2"></i>
                    <div class="text-xs text-gray-400">现金流</div>
                </div>
                <div class="agent-item card rounded-lg p-3 text-center border-2 border-gray-700">
                    <i class="fas fa-link gold-text mb-2"></i>
                    <div class="text-xs text-gray-400">三表联动</div>
                </div>
                <div class="agent-item card rounded-lg p-3 text-center border-2 border-gray-700">
                    <i class="fas fa-exclamation-triangle gold-text mb-2"></i>
                    <div class="text-xs text-gray-400">风险评估</div>
                </div>
                <div class="agent-item card rounded-lg p-3 text-center border-2 border-gray-700">
                    <i class="fas fa-building gold-text mb-2"></i>
                    <div class="text-xs text-gray-400">业务洞察</div>
                </div>
                <div class="agent-item card rounded-lg p-3 text-center border-2 border-gray-700">
                    <i class="fas fa-lightbulb gold-text mb-2"></i>
                    <div class="text-xs text-gray-400">商业模式</div>
                </div>
                <div class="agent-item card rounded-lg p-3 text-center border-2 border-gray-700">
                    <i class="fas fa-chart-bar gold-text mb-2"></i>
                    <div class="text-xs text-gray-400">业绩预测</div>
                </div>
                <div class="agent-item card rounded-lg p-3 text-center border-2 border-gray-700">
                    <i class="fas fa-gavel gold-text mb-2"></i>
                    <div class="text-xs text-gray-400">投资结论</div>
                </div>
            </div>

            <!-- 分析结果区域 -->
            <div id="analysisResults" class="hidden">
                <!-- 投资建议摘要 -->
                <div id="summaryCard" class="card rounded-xl p-6 mb-8">
                    <h2 class="text-xl font-bold gold-text mb-4">
                        <i class="fas fa-star mr-2"></i>投资建议摘要
                    </h2>
                    <div id="summaryContent" class="grid md:grid-cols-4 gap-4">
                        <!-- 动态填充 -->
                    </div>
                </div>

                <!-- 详细分析结果 -->
                <div class="grid md:grid-cols-2 gap-6">
                    <div id="profitabilityCard" class="card rounded-xl p-6">
                        <h3 class="text-lg font-semibold gold-text mb-4">
                            <i class="fas fa-chart-line mr-2"></i>盈利能力分析
                        </h3>
                        <div id="profitabilityContent" class="text-gray-300 text-sm"></div>
                    </div>
                    
                    <div id="riskCard" class="card rounded-xl p-6">
                        <h3 class="text-lg font-semibold gold-text mb-4">
                            <i class="fas fa-shield-alt mr-2"></i>风险评估
                        </h3>
                        <div id="riskContent" class="text-gray-300 text-sm"></div>
                    </div>
                </div>

                <!-- 关键要点 -->
                <div id="keyTakeawaysCard" class="card rounded-xl p-6 mt-6">
                    <h3 class="text-lg font-semibold gold-text mb-4">
                        <i class="fas fa-key mr-2"></i>关键要点
                    </h3>
                    <ul id="keyTakeawaysList" class="space-y-2">
                        <!-- 动态填充 -->
                    </ul>
                </div>
            </div>
        </div>
    </main>

    <script>
        // 获取URL参数
        const urlParams = new URLSearchParams(window.location.search);
        const code = urlParams.get('code');
        const name = urlParams.get('name');
        
        if (!code) {
            window.location.href = '/';
        }
        
        // 显示公司信息
        document.getElementById('companyName').textContent = name || code;
        document.getElementById('companyCode').textContent = code;
        
        // Agent名称映射
        const agentNames = ['PLANNING', 'PROFITABILITY', 'BALANCE_SHEET', 'CASH_FLOW', 'EARNINGS_QUALITY', 'RISK', 'BUSINESS_INSIGHT', 'BUSINESS_MODEL', 'FORECAST', 'FINAL_CONCLUSION'];
        
        // 开始分析
        async function startAnalysis() {
            try {
                const response = await fetch('/api/analyze/start', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        companyCode: code,
                        companyName: name,
                        reportType: 'annual',
                        options: {
                            includeBusinessModel: true,
                            includeForecast: true,
                        }
                    })
                });
                
                const data = await response.json();
                
                if (data.success) {
                    // 开始监听进度
                    pollStatus(data.reportId);
                } else {
                    alert('启动分析失败: ' + data.error);
                }
            } catch (error) {
                console.error('Start analysis error:', error);
            }
        }
        
        // 轮询状态
        async function pollStatus(reportId) {
            try {
                const response = await fetch(\`/api/analyze/result/\${reportId}\`);
                const data = await response.json();
                
                if (data.success) {
                    const report = data.report;
                    
                    // 更新进度
                    const progress = report.progress || {};
                    document.getElementById('currentPhase').textContent = progress.currentPhase || '处理中';
                    document.getElementById('progressPercent').textContent = (progress.percentage || 0) + '%';
                    document.getElementById('progressBar').style.width = (progress.percentage || 0) + '%';
                    
                    // 更新Agent状态
                    const agentItems = document.querySelectorAll('.agent-item');
                    const completedAgents = progress.completedAgents || [];
                    agentItems.forEach((item, index) => {
                        if (completedAgents.includes(agentNames[index])) {
                            item.classList.add('completed');
                            item.classList.remove('processing');
                        }
                    });
                    
                    // 检查是否完成
                    if (report.status === 'completed') {
                        document.getElementById('analysisStatus').innerHTML = \`
                            <div class="text-sm text-gray-400">分析状态</div>
                            <div class="text-lg text-green-500 font-semibold">已完成</div>
                        \`;
                        displayResults(report);
                    } else if (report.status === 'failed') {
                        document.getElementById('analysisStatus').innerHTML = \`
                            <div class="text-sm text-gray-400">分析状态</div>
                            <div class="text-lg text-red-500 font-semibold">失败</div>
                        \`;
                    } else {
                        // 继续轮询
                        setTimeout(() => pollStatus(reportId), 3000);
                    }
                }
            } catch (error) {
                console.error('Poll status error:', error);
                setTimeout(() => pollStatus(reportId), 5000);
            }
        }
        
        // 显示分析结果
        function displayResults(report) {
            document.getElementById('analysisResults').classList.remove('hidden');
            
            const conclusion = report.finalConclusion || {};
            
            // 投资建议摘要
            const summaryContent = document.getElementById('summaryContent');
            summaryContent.innerHTML = \`
                <div class="text-center p-4 bg-gray-800/50 rounded-lg">
                    <div class="text-3xl font-bold \${getScoreColor(conclusion.companyQuality?.score || 0)}">\${conclusion.companyQuality?.score || '--'}</div>
                    <div class="text-xs text-gray-400 mt-1">综合评分</div>
                </div>
                <div class="text-center p-4 bg-gray-800/50 rounded-lg">
                    <div class="text-lg font-semibold \${getActionColor(conclusion.recommendation?.action)}">\${formatAction(conclusion.recommendation?.action)}</div>
                    <div class="text-xs text-gray-400 mt-1">投资建议</div>
                </div>
                <div class="text-center p-4 bg-gray-800/50 rounded-lg">
                    <div class="text-lg font-semibold">\${formatInvestor(conclusion.recommendation?.targetInvestor)}</div>
                    <div class="text-xs text-gray-400 mt-1">适合投资者</div>
                </div>
                <div class="text-center p-4 bg-gray-800/50 rounded-lg">
                    <div class="text-lg font-semibold">\${conclusion.investmentValue?.valuationAssessment || '--'}</div>
                    <div class="text-xs text-gray-400 mt-1">估值评估</div>
                </div>
            \`;
            
            // 盈利能力
            const profitability = report.profitabilityResult || {};
            document.getElementById('profitabilityContent').innerHTML = \`
                <p>\${profitability.revenueAnalysis?.analysis || '暂无分析'}</p>
                <p class="mt-2">\${profitability.marginAnalysis?.analysis || ''}</p>
                <p class="mt-2">\${profitability.sustainability?.conclusion || ''}</p>
            \`;
            
            // 风险评估
            const risk = report.riskResult || {};
            document.getElementById('riskContent').innerHTML = \`
                <div class="mb-2"><span class="gold-text">负债风险:</span> \${risk.debtRisk?.level || '--'}</div>
                <div class="mb-2"><span class="gold-text">流动性风险:</span> \${risk.liquidityRisk?.level || '--'}</div>
                <div class="mb-2"><span class="gold-text">运营风险:</span> \${risk.operationalRisk?.level || '--'}</div>
                <p class="mt-3">\${risk.debtRisk?.analysis || ''}</p>
            \`;
            
            // 关键要点
            const keyTakeaways = conclusion.keyTakeaways || [];
            document.getElementById('keyTakeawaysList').innerHTML = keyTakeaways.map(item => 
                \`<li class="flex items-start"><i class="fas fa-check-circle gold-text mr-2 mt-1"></i><span>\${item}</span></li>\`
            ).join('');
        }
        
        function getScoreColor(score) {
            if (score >= 80) return 'text-green-500';
            if (score >= 60) return 'text-yellow-500';
            if (score >= 40) return 'text-orange-500';
            return 'text-red-500';
        }
        
        function getActionColor(action) {
            if (action === 'strong_buy' || action === 'buy') return 'text-green-500';
            if (action === 'hold') return 'text-yellow-500';
            return 'text-red-500';
        }
        
        function formatAction(action) {
            const map = { strong_buy: '强烈买入', buy: '买入', hold: '持有', sell: '卖出', strong_sell: '强烈卖出' };
            return map[action] || '--';
        }
        
        function formatInvestor(type) {
            const map = { conservative: '稳健型', growth: '成长型', aggressive: '激进型' };
            return map[type] || '--';
        }
        
        // 启动分析
        startAnalysis();
    </script>
</body>
</html>
  `);
});

export default app;
