/**
 * Cloudflare Workers 主入口文件
 * 对应原 Python 项目的 site-bot.py
 */

import { initConfig, validateConfig } from './config.js';
import { RSSManager } from './services/rss-manager.js';
import {
  sendUpdateNotification,
  sendKeywordsSummary,
  handleTelegramUpdate
} from './apps/telegram-bot.js';
import { handleDiscordInteraction } from './apps/discord-bot.js';

// === 邮件 & 管理所需工具 ===
import { sendEmail } from "./apps/email.js";

const ADMIN_FEEDS_KEY = "ADMIN_FEEDS";   // 订阅的 sitemap 列表（JSON 数组）
const DAILY_KEY = "DAILY_BUFFER";        // 24h 新增缓冲（JSON 数组）

// ---------- 无JavaScript备用管理面板 ----------
function renderSimpleAdminHTML() {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Site Bot 简易管理中心</title>
<style>
  body { font-family: Arial, sans-serif; margin: 20px; background: #f5f5f5; }
  .container { max-width: 600px; margin: 0 auto; background: white; padding: 20px; border-radius: 8px; box-shadow: 0 2px 10px rgba(0,0,0,0.1); }
  h1 { color: #333; border-bottom: 2px solid #4CAF50; padding-bottom: 10px; }
  .form-section { margin: 20px 0; padding: 15px; border: 1px solid #ddd; border-radius: 5px; }
  input, textarea { width: 100%; padding: 8px; margin: 5px 0; border: 1px solid #ccc; border-radius: 4px; }
  button { background: #4CAF50; color: white; padding: 10px 20px; border: none; border-radius: 4px; cursor: pointer; margin: 5px; }
  button:hover { background: #45a049; }
  .warning { background: #fff3cd; border: 1px solid #ffeaa7; color: #856404; padding: 10px; border-radius: 4px; margin: 10px 0; }
</style>
</head>
<body>
<div class="container">
  <h1>🤖 Site Bot 简易管理</h1>
  <div class="warning">
    ⚠️ 这是简化版界面，不需要JavaScript。如果您的浏览器阻止了JavaScript，请使用此界面。
  </div>
  
  <div class="form-section">
    <h3>📧 邮件配置</h3>
    <form method="POST" action="/admin/save-token">
      <input name="token" placeholder="输入邮件token" required />
      <button type="submit">保存Token</button>
    </form>
  </div>
  
  <div class="form-section">
    <h3>✉️ 发送测试邮件</h3>
    <form method="POST" action="/admin/test-email">
      <button type="submit">发送测试邮件</button>
    </form>
  </div>
  
  <div class="form-section">
    <h3>➕ 添加网站监控</h3>
    <form method="POST" action="/admin/add-site">
      <input name="url" placeholder="sitemap URL" required />
      <input name="name" placeholder="网站名称" required />
      <button type="submit">添加网站</button>
    </form>
  </div>
  
  <div class="form-section">
    <h3>🗑️ 清除数据</h3>
    <form method="POST" action="/admin/clear" onsubmit="return confirm('确定要清除所有数据吗？')">
      <button type="submit" style="background: #f44336;">清除所有数据</button>
    </form>
  </div>
  
  <div class="form-section">
    <h3>📊 手动发送报告</h3>
    <form method="POST" action="/admin/send-report">
      <button type="submit">发送3天报告</button>
    </form>
  </div>
  
  <p><a href="/admin">返回完整界面</a> | <a href="/simple">刷新简易界面</a></p>
</div>
</body>
</html>`;
}

// ---------- 完整管理面板 HTML ----------
function renderAdminHTML() {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Site Bot 管理中心</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; margin: 0; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: #2c3e50; line-height: 1.6; }
  .container { max-width: 1200px; margin: 0 auto; padding: 20px; }
  header { background: rgba(255,255,255,0.95); backdrop-filter: blur(10px); border-radius: 12px; padding: 20px; margin-bottom: 20px; box-shadow: 0 8px 32px rgba(0,0,0,0.1); }
  h1 { margin: 0; font-size: 28px; font-weight: 600; color: #2c3e50; }
  .subtitle { color: #7f8c8d; margin-top: 5px; font-size: 14px; }
  .status-badge { display: inline-flex; align-items: center; gap: 5px; padding: 4px 12px; border-radius: 20px; font-size: 12px; font-weight: 600; }
  .status-online { background: #d4edda; color: #155724; }
  .status-offline { background: #f8d7da; color: #721c24; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 20px; }
  @media (max-width: 768px) { .grid { grid-template-columns: 1fr; } }
  .card { background: rgba(255,255,255,0.95); backdrop-filter: blur(10px); border-radius: 12px; padding: 20px; box-shadow: 0 8px 32px rgba(0,0,0,0.1); }
  .card-title { font-size: 18px; font-weight: 600; margin: 0 0 15px 0; color: #2c3e50; }
  .form-group { margin-bottom: 15px; }
  .form-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
  input[type="text"], input[type="number"] { flex: 1; min-width: 200px; padding: 12px; border: 1px solid #ddd; border-radius: 8px; background: white; font-size: 14px; transition: all 0.3s ease; }
  input:focus { border-color: #3498db; outline: none; box-shadow: 0 0 0 3px rgba(52,152,219,0.1); }
  .btn { padding: 12px 20px; border: none; border-radius: 8px; font-size: 14px; font-weight: 500; cursor: pointer; transition: all 0.3s ease; white-space: nowrap; }
  .btn-primary { background: #3498db; color: white; }
  .btn-primary:hover { background: #2980b9; transform: translateY(-1px); }
  .btn-success { background: #27ae60; color: white; }
  .btn-success:hover { background: #229954; transform: translateY(-1px); }
  .btn-danger { background: #e74c3c; color: white; }
  .btn-danger:hover { background: #c0392b; transform: translateY(-1px); }
  .btn-secondary { background: #95a5a6; color: white; }
  .btn-secondary:hover { background: #7f8c8d; transform: translateY(-1px); }
  .btn-warning { background: #f39c12; color: white; }
  .btn-warning:hover { background: #e67e22; transform: translateY(-1px); }
  .btn:disabled { opacity: 0.6; cursor: not-allowed; transform: none; }
  .table-container { max-height: 400px; overflow-y: auto; border: 1px solid #ddd; border-radius: 8px; }
  table { width: 100%; border-collapse: collapse; background: white; }
  th, td { padding: 12px; text-align: left; border-bottom: 1px solid #eee; }
  th { background: #f8f9fa; font-weight: 600; color: #495057; position: sticky; top: 0; }
  tbody tr:hover { background: #f8f9fa; }
  .status-indicator { width: 8px; height: 8px; border-radius: 50%; display: inline-block; margin-right: 8px; }
  .status-active { background: #27ae60; }
  .status-error { background: #e74c3c; }
  .status-pending { background: #f39c12; }
  .url-count { font-weight: 600; color: #3498db; }
  .last-update { font-size: 12px; color: #7f8c8d; }
  .output-area { background: #2c3e50; color: #ecf0f1; border-radius: 8px; padding: 15px; margin-top: 15px; font-family: 'Consolas', 'Monaco', monospace; max-height: 300px; overflow-y: auto; font-size: 13px; line-height: 1.4; }
  .loading { opacity: 0.6; pointer-events: none; }
  .stats-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 15px; margin-bottom: 20px; }
  .stat-card { background: rgba(255,255,255,0.9); padding: 15px; border-radius: 8px; text-align: center; }
  .stat-number { font-size: 24px; font-weight: 700; color: #3498db; }
  .stat-label { font-size: 12px; color: #7f8c8d; margin-top: 5px; }
  .alert { padding: 12px; border-radius: 8px; margin-bottom: 15px; }
  .alert-success { background: #d4edda; color: #155724; border: 1px solid #c3e6cb; }
  .alert-error { background: #f8d7da; color: #721c24; border: 1px solid #f5c6cb; }
  .alert-info { background: #d1ecf1; color: #0c5460; border: 1px solid #bee5eb; }
  .batch-info { font-size: 12px; color: #6c757d; margin-top: 5px; }
  .spinner { border: 2px solid #f3f3f3; border-top: 2px solid #3498db; border-radius: 50%; width: 16px; height: 16px; animation: spin 1s linear infinite; display: inline-block; margin-right: 8px; }
  @keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
  .test-result { margin: 10px 0; padding: 10px; border-radius: 6px; font-size: 13px; }
  .test-success { background: #d4edda; color: #155724; }
  .test-error { background: #f8d7da; color: #721c24; }
</style>
</head>
<body>
<div class="container">
  <header>
    <h1>🔍 Site Bot 管理中心</h1>
    <div class="subtitle">实时监控 Sitemap 变化，智能推送新增内容 | <span class="status-badge" id="statusBadge">检查中...</span></div>
  </header>

  <!-- 统计概览 -->
  <div class="stats-grid">
    <div class="stat-card">
      <div class="stat-number" id="totalSites">-</div>
      <div class="stat-label">监控网站</div>
    </div>
    <div class="stat-card">
      <div class="stat-number" id="activeSites">-</div>
      <div class="stat-label">正常运行</div>
    </div>
    <div class="stat-card">
      <div class="stat-number" id="totalUrls">-</div>
      <div class="stat-label">总 URL 数</div>
    </div>
    <div class="stat-card">
      <div class="stat-number" id="newToday">-</div>
      <div class="stat-label">今日新增</div>
    </div>
  </div>

  <div class="grid">
    <!-- 认证管理 -->
    <div class="card">
      <h3 class="card-title">🔐 访问认证</h3>
      <div class="form-group">
        <div class="form-row">
          <input id="token" type="password" placeholder="输入 ADMIN_TOKEN" />
          <button class="btn btn-primary" id="saveToken">保存</button>
          <button class="btn btn-secondary" id="clearToken">清除</button>
        </div>
        <small style="color: #7f8c8d; margin-top: 5px; display: block;">口令仅存储在本地浏览器，不会上传到服务器</small>
      </div>
    </div>

    <!-- 14日统计概览 -->
    <div class="card" style="margin-bottom: 20px;">
      <h3 class="card-title">📊 近14日URL统计</h3>
      <div id="urlStatsList" style="max-height: 300px; overflow-y: auto; font-size: 13px; line-height: 1.4; font-family: monospace;">
        <div style="text-align: center; color: #7f8c8d; padding: 20px;">加载中...</div>
      </div>
      <div style="margin-top: 10px; padding-top: 10px; border-top: 1px solid #ecf0f1; font-weight: bold; color: #2c3e50;">
        <span id="totalStatsInfo">统计信息加载中...</span>
      </div>
    </div>

    <!-- 邮件报告 -->
    <div class="card">
      <h3 class="card-title">📧 邮件报告</h3>
      <div class="form-group">
        <div class="form-row">
          <button class="btn btn-success" id="dailyNewBtn">📅 今日新增报告</button>
          <button class="btn btn-info" id="send3DaysBtn">📆 最近3天报告</button>
          <button class="btn btn-warning" id="testMailBtn">🧪 测试邮件</button>
        </div>
        <small style="color: #7f8c8d; margin-top: 5px; display: block;">手动发送新增内容报告，包含具体URL列表</small>
      </div>
    </div>
  </div>

  <!-- 网站管理 -->
  <div class="card">
    <h3 class="card-title">🌐 网站管理</h3>
    
    <!-- 添加新网站 -->
    <div class="form-group">
      <div class="form-row">
        <input id="addUrl" type="text" placeholder="输入 Sitemap URL，例如：https://example.com/sitemap.xml" />
        <button class="btn btn-primary" id="addBtn">添加监控</button>
        <button class="btn btn-secondary" id="refreshBtn">刷新列表</button>
        <button class="btn btn-info" id="deepTestBtn">🔍 深度测试</button>
      </div>
      <div id="testResult" style="margin-top: 10px;"></div>
    </div>

    <!-- 网站状态表格 -->
    <div class="table-container">
      <table id="sitesTable">
        <thead>
          <tr>
            <th>状态</th>
            <th>域名</th>
            <th>URL 数量</th>
            <th>最后更新</th>
            <th>批次</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody></tbody>
      </table>
    </div>
  </div>

  <!-- 系统管理 -->
  <div class="card">
    <h3 class="card-title">⚙️ 系统管理</h3>
    <div class="form-group">
      <div class="form-row">
        <button class="btn btn-warning" id="runBatchBtn">🚀 立即执行监控</button>
        <input id="batchNum" type="number" min="1" max="6" value="1" placeholder="批次号" style="width: 100px;" />
        <button class="btn btn-secondary" id="generateSnapshotsBtn">📸 生成快照</button>
      </div>
      <div class="batch-info">
        批次说明：每批次处理5个网站，每2小时轮转一次。批次1: 网站1-5，批次2: 网站6-10，以此类推。
      </div>
    </div>
    
    <div class="output-area" id="output">等待操作...</div>
  </div>
</div>

<script>
// 页面加载完成后初始化
document.addEventListener('DOMContentLoaded', function() {
  console.log('🚀 Site Bot admin panel loaded');
  loadUrlStats(); // 加载14日统计
});
const base = location.origin;
const els = (id) => document.getElementById(id);
const out = (t) => { els('output').innerHTML = typeof t === 'string' ? t : JSON.stringify(t, null, 2); };
const log = (msg) => {
  const output = els('output');
  const timestamp = new Date().toLocaleTimeString();
  output.innerHTML += '<div>[' + timestamp + '] ' + msg + '</div>';
  output.scrollTop = output.scrollHeight;
};

function getToken() { return localStorage.getItem('ADMIN_TOKEN') || ''; }
function setToken(v) { localStorage.setItem('ADMIN_TOKEN', v || ''); }
function hdr() { return { 'x-admin-token': getToken() }; }

// 显示加载状态 (v3 - 无正则表达式版本)
function setLoading(elementId, loading) {
  const el = els(elementId);
  if (loading) {
    el.disabled = true;
    el.innerHTML = '<span class="spinner"></span>' + el.textContent;
  } else {
    el.disabled = false;
    // 避免正则表达式，直接获取原始文本
    const spinnerIndex = el.textContent.indexOf('</span>');
    if (spinnerIndex !== -1) {
      el.innerHTML = el.textContent.substring(spinnerIndex + 7);
    } else {
      el.innerHTML = el.textContent;
    }
  }
}

// 显示测试结果
function showTestResult(message, isSuccess, details = null) {
  const resultDiv = els('testResult');
  let html = '<div class="test-result ' + (isSuccess ? 'test-success' : 'test-error') + '">' + message;
  
  // 如果有详细信息，显示示例URL
  if (details && details.sampleUrls && details.sampleUrls.length > 0) {
    html += '<div style="margin-top: 8px; font-size: 11px; background: rgba(255,255,255,0.1); padding: 8px; border-radius: 3px;">';
    html += '<strong>示例URL (前' + details.sampleUrls.length + '个):</strong><br>';
    details.sampleUrls.forEach(url => {
      html += '• ' + url + '<br>';
    });
    html += '</div>';
  }
  
  html += '</div>';
  resultDiv.innerHTML = html;
  setTimeout(() => resultDiv.innerHTML = '', 8000); // 延长显示时间
}

// 检查系统状态
async function checkStatus() {
  try {
    const r = await fetch(base + '/api/status');
    await r.json();
    els('statusBadge').textContent = '正常运行';
    els('statusBadge').className = 'status-badge status-online';
  } catch (e) {
    els('statusBadge').textContent = '连接失败';
    els('statusBadge').className = 'status-badge status-offline';
  }
}

// 加载网站列表和状态
async function loadSitesData() {
  try {
    const r = await fetch(base + '/admin/rss/list', { headers: hdr() });
    if (!r.ok) { out(await r.text()); return; }
    const data = await r.json();
    
    // 更新统计信息
    els('totalSites').textContent = data.feeds?.length || 0;
    els('activeSites').textContent = data.feeds?.length || 0; // 简化处理
    
    // 更新网站表格
    const tbody = els('sitesTable').querySelector('tbody');
    tbody.innerHTML = '';
    
    if (data.feeds && data.feeds.length > 0) {
      data.feeds.forEach((url, index) => {
        const domain = new URL(url).hostname;
        const batchNum = Math.floor(index / 5) + 1;
        
        const tr = document.createElement('tr');
        tr.innerHTML = '<td><span class="status-indicator status-active"></span>正常</td>' + '<td><strong>' + url + '</strong><br><small style="color: #7f8c8d;">域名: ' + domain + '</small></td>' + '<td><span class="url-count">加载中...</span></td>' + '<td><span class="last-update">加载中...</span></td>' + '<td>第' + batchNum + '批</td>' + '<td><button class="btn btn-danger remove-btn" data-url="' + url + '" style="padding: 6px 12px; font-size: 12px;">删除</button> <button class="btn btn-secondary test-btn" data-url="' + url + '" style="padding: 6px 12px; font-size: 12px;">测试</button></td>';
        tbody.appendChild(tr);
        
        // 绑定删除按钮事件
        tr.querySelector('.remove-btn').addEventListener('click', function() {
          removeSite(this.getAttribute('data-url'));
        });
        
        // 绑定测试按钮事件
        tr.querySelector('.test-btn').addEventListener('click', function() {
          testSite(this.getAttribute('data-url'));
        });
        
        // 异步加载URL数量和更新时间
        loadSiteStats(url, tr.querySelector('.url-count'), tr.querySelector('.last-update'));
      });
    } else {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align: center; color: #7f8c8d;">暂无监控网站</td></tr>';
    }
  } catch (e) {
    out('加载数据失败: ' + e.message);
  }
}

// 异步加载单个网站的统计信息
async function loadSiteStats(url, urlCountElement, lastUpdateElement) {
  try {
    const response = await fetch(base + '/api/site-stats?url=' + encodeURIComponent(url), {
      method: 'GET',
      headers: hdr()
    });
    
    if (response.ok) {
      const data = await response.json();
      if (data.success) {
        urlCountElement.textContent = data.urlCount.toLocaleString() + ' 个URL';
        urlCountElement.style.color = data.hasData ? '#27ae60' : '#e74c3c';
        lastUpdateElement.textContent = data.lastUpdate === '未更新' ? '未更新' : new Date(data.lastUpdate).toLocaleDateString();
      } else {
        urlCountElement.textContent = '加载失败';
        lastUpdateElement.textContent = '加载失败';
      }
    } else {
      urlCountElement.textContent = '网络错误';
      lastUpdateElement.textContent = '网络错误';
    }
  } catch (error) {
    urlCountElement.textContent = '加载失败';
    lastUpdateElement.textContent = '加载失败';
  }
}

// 测试sitemap可访问性
async function testSitemap(url) {
  try {
    // 使用后端代理测试，避免跨域问题
    const response = await fetch(base + '/api/test-sitemap', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...hdr()
      },
      body: JSON.stringify({ url: url })
    });
    
    if (response.ok) {
      const result = await response.json();
      return result;
    } else {
      return { success: false, status: response.status, message: 'API调用失败' };
    }
  } catch (e) {
    return { success: false, status: 0, message: e.message };
  }
}

// 添加网站时的实时测试
async function testAndAddSite() {
  const url = els('addUrl').value.trim();
  if (!url) {
    showTestResult('请输入 Sitemap URL', false);
    return;
  }
  
  try {
    new URL(url); // 验证URL格式
  } catch (e) {
    showTestResult('URL 格式不正确', false);
    return;
  }
  
  setLoading('addBtn', true);
  showTestResult('正在测试 Sitemap 可访问性...', true);
  
  const testResult = await testSitemap(url);
  
  if (testResult.success) {
    // Sitemap可访问，继续添加
    try {
      const r = await fetch(base + '/admin/rss/add?url=' + encodeURIComponent(url), {
        method: 'POST',
        headers: hdr()
      });
      
      if (r.ok) {
        const addResult = await r.json();
        showTestResult('✅ 添加成功！包含 ' + (addResult.urlCount || testResult.urlCount || 0) + ' 个URL', true, testResult);
        els('addUrl').value = '';
        await loadSitesData();
        
        // 立即为新添加的网站显示统计信息
        log('📈 正在统计新添加网站的URL数量...');
      } else {
        const error = await r.text();
        showTestResult('添加失败: ' + error, false);
      }
    } catch (e) {
      showTestResult('添加失败: ' + e.message, false);
    }
  } else {
    showTestResult('⚠️ ' + testResult.message, false);
  }
  
  setLoading('addBtn', false);
}

// 深度测试sitemap解析
async function deepTestSitemap() {
  const url = els('addUrl').value.trim();
  if (!url) {
    showTestResult('请输入 Sitemap URL', false);
    return;
  }
  
  try {
    new URL(url); // 验证URL格式
  } catch (e) {
    showTestResult('URL 格式不正确', false);
    return;
  }
  
  setLoading('deepTestBtn', true);
  showTestResult('🔍 正在深度测试 Sitemap 解析...(最多20秒)', true);
  
  try {
    const response = await fetch(base + '/api/deep-test-sitemap', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...hdr()
      },
      body: JSON.stringify({ url: url })
    });
    
    if (response.ok) {
      const result = await response.json();
      if (result.success) {
        // 显示详细的成功信息
        let message = result.message;
        if (result.fileSize) {
          message += ' (文件大小: ' + (result.fileSize/1024).toFixed(1) + 'KB)';
        }
        showTestResult(message, true, result);
      } else {
        showTestResult('🔍 深度测试结果: ' + result.message, false);
      }
    } else {
      showTestResult('深度测试失败: API调用失败', false);
    }
  } catch (e) {
    showTestResult('深度测试失败: ' + e.message, false);
  }
  
  setLoading('deepTestBtn', false);
}

// 加载14日URL统计
async function loadUrlStats() {
  try {
    const response = await fetch(base + '/api/url-stats-14days', {
      method: 'GET',
      headers: hdr()
    });
    
    if (response.ok) {
      const data = await response.json();
      displayUrlStats(data);
    } else {
      els('urlStatsList').innerHTML = '<div style="text-align: center; color: #e74c3c; padding: 20px;">加载失败</div>';
    }
  } catch (e) {
    els('urlStatsList').innerHTML = '<div style="text-align: center; color: #e74c3c; padding: 20px;">网络错误</div>';
  }
}

// 显示14日统计数据
function displayUrlStats(data) {
  if (!data.dailyStats || data.dailyStats.length === 0) {
    els('urlStatsList').innerHTML = '<div style="text-align: center; color: #7f8c8d; padding: 20px;">暂无统计数据</div>';
    return;
  }
  
  let html = '';
  let totalNewUrls = 0;
  
  data.dailyStats.forEach(day => {
    const dateStr = day.date;
    const newCount = day.newUrls || 0;
    const totalCount = day.totalUrls || 0;
    totalNewUrls += newCount;
    
    // 格式化显示
    const newDisplay = newCount > 0 ? '+' + newCount.toLocaleString() : '0';
    const totalDisplay = totalCount.toLocaleString();
    
    html += '<div style="padding: 4px 8px; border-bottom: 1px solid #f0f0f0;">';
    html += '<span style="color: #2c3e50;">' + dateStr + ':</span> ';
    html += '<span style="color: ' + (newCount > 0 ? '#27ae60' : '#7f8c8d') + '; font-weight: bold;">' + newDisplay + ' 个新增</span> ';
    html += '<span style="color: #7f8c8d;">| 总量 ' + totalDisplay + '</span>';
    html += '</div>';
  });
  
  els('urlStatsList').innerHTML = html;
  els('totalStatsInfo').innerHTML = '近14日新增总计: ' + totalNewUrls.toLocaleString() + ' 个URL | 当前总量: ' + (data.currentTotal ? data.currentTotal.toLocaleString() : 'N/A') + ' 个URL';
}

// 今日新增报告
async function sendDailyNewReport() {
  setLoading('dailyNewBtn', true);
  log('正在生成今日新增报告...');
  
  try {
    const response = await fetch(base + '/api/daily-new-report', {
      method: 'POST',
      headers: hdr()
    });
    
    if (response.ok) {
      const result = await response.json();
      if (result.success) {
        log('✅ 今日新增报告发送成功！新增 ' + (result.newUrlsCount || 0) + ' 个URL');
      } else {
        log('❌ 今日新增报告发送失败: ' + (result.error || '未知错误'));
      }
    } else {
      const error = await response.text();
      log('❌ 今日新增报告发送失败: ' + error);
    }
  } catch (e) {
    log('❌ 今日新增报告发送失败: ' + e.message);
  }
  
  setLoading('dailyNewBtn', false);
}

// 生成今日新增报告HTML
function generateDailyNewReportHTML(data) {
  const styles = 'body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;line-height:1.6;color:#333;max-width:800px;margin:0 auto;padding:20px;background-color:#f8f9fa}.container{background:white;border-radius:8px;padding:30px;box-shadow:0 2px 4px rgba(0,0,0,0.1)}h1{color:#2c3e50;text-align:center;border-bottom:3px solid #27ae60;padding-bottom:10px;margin-bottom:30px}.summary{background:linear-gradient(135deg,#27ae60 0%,#2ecc71 100%);color:white;padding:20px;border-radius:8px;margin-bottom:30px;text-align:center}.site-section{margin:20px 0;border:1px solid #ddd;border-radius:8px;padding:15px}.site-title{color:#2c3e50;font-size:18px;font-weight:bold;margin-bottom:10px}.new-urls{margin-top:10px;padding:15px;background:#f8f9fa;border-radius:6px;font-size:12px;max-height:300px;overflow-y:auto}.new-urls a{color:#2563eb;text-decoration:none;display:block;padding:3px 0;word-break:break-all}.new-urls a:hover{text-decoration:underline}.footer{margin-top:30px;text-align:center;color:#7f8c8d;font-size:14px;border-top:1px solid #ecf0f1;padding-top:20px}';
  
  let html = '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>今日新增URL报告</title><style>' + styles + '</style></head><body><div class="container">';
  
  html += '<h1>📅 今日新增URL报告</h1>';
  html += '<div class="summary"><h2 style="margin:0">' + data.date + ' 新增统计</h2>';
  html += '<p style="font-size:24px;margin:10px 0"><strong>' + data.totalNewUrls.toLocaleString() + '</strong> 个新增URL</p>';
  html += '<p style="margin:0">涉及 ' + data.siteReports.length + ' 个网站</p></div>';
  
  if (data.siteReports.length === 0) {
    html += '<div class="site-section" style="text-align:center;color:#7f8c8d"><p>🎉 今日暂无新增URL</p></div>';
  } else {
    data.siteReports.forEach(site => {
      html += '<div class="site-section"><div class="site-title">🌐 ' + site.domain + ' (' + site.count + ' 个新增)</div><div class="new-urls">';
      site.newUrls.forEach(url => {
        html += '<a href="' + url + '" target="_blank">' + url + '</a>';
      });
      html += '</div></div>';
    });
  }
  
  html += '<div class="footer"><p>📅 报告时间：' + new Date().toLocaleString('zh-CN', {timeZone: 'Asia/Shanghai'}) + '</p><p>🤖 Site Bot 自动生成</p></div>';
  html += '</div></body></html>';
  
  return html;
}

// 删除网站
async function removeSite(url) {
  if (!confirm('确定要删除 ' + new URL(url).hostname + ' 吗？')) return;
  
  try {
    const r = await fetch(base + '/admin/rss/del?url=' + encodeURIComponent(url), {
      method: 'POST',
      headers: hdr()
    });
    
    if (r.ok) {
      log('✅ 已删除: ' + new URL(url).hostname);
      await loadSitesData();
    } else {
      log('删除失败: ' + await r.text());
    }
  } catch (e) {
    log('删除失败: ' + e.message);
  }
}

// 测试单个网站
async function testSite(url) {
  log('正在测试: ' + new URL(url).hostname);
  const result = await testSitemap(url);
  log('测试结果: ' + (result.success ? '✅' : '❌') + ' ' + result.message);
}

// 发送3天报告
async function send3DaysReport() {
  setLoading('send3DaysBtn', true);
  log('正在生成最近3天报告...');
  
  try {
    const r = await fetch(base + '/admin/send-3days-report', {
      method: 'POST',
      headers: hdr()
    });
    
    if (r.ok) {
      const result = await r.json();
      log('✅ 3天报告发送成功！');
    } else {
      log('发送失败: ' + await r.text());
    }
  } catch (e) {
    log('发送失败: ' + e.message);
  }
  
  setLoading('send3DaysBtn', false);
}

// 测试邮件
async function testEmail() {
  setLoading('testMailBtn', true);
  log('正在发送测试邮件...');
  
  // 调试信息
  const token = getToken();
  log('当前token: ' + (token ? token.substring(0, 8) + '...' : '未设置'));
  
  try {
    const r = await fetch(base + '/admin/test-email', {
      method: 'POST',
      headers: hdr()
    });
    
    log('响应状态: ' + r.status);
    const responseText = await r.text();
    log('响应内容: ' + responseText);
    
    if (r.ok) {
      log('✅ 测试邮件发送成功！');
    } else {
      log('❌ 测试邮件失败: ' + responseText);
    }
  } catch (e) {
    log('❌ 测试邮件失败: ' + e.message);
  }
  
  setLoading('testMailBtn', false);
}

// 手动执行批次监控
async function runBatch() {
  const batchNum = parseInt(els('batchNum').value) || 1;
  setLoading('runBatchBtn', true);
  log('正在执行第' + batchNum + '批监控任务...');
  
  try {
    const r = await fetch(base + '/admin/test-batch?batch=' + batchNum, {
      method: 'POST',
      headers: hdr()
    });
    
    if (r.ok) {
      const result = await r.json();
      log('✅ 第' + batchNum + '批监控完成');
      log(JSON.stringify(result, null, 2));
    } else {
      log('执行失败: ' + await r.text());
    }
  } catch (e) {
    log('执行失败: ' + e.message);
  }
  
  setLoading('runBatchBtn', false);
}

// 生成所有网站快照
async function generateSnapshots() {
  setLoading('generateSnapshotsBtn', true);
  log('正在为所有网站生成快照...');
  
  try {
    const r = await fetch(base + '/admin/generate-snapshots', {
      method: 'POST',
      headers: hdr()
    });
    
    if (r.ok) {
      const result = await r.json();
      log('✅ ' + result.message);
      if (result.results) {
        result.results.forEach(site => {
          if (site.status === 'success') {
            log('📸 ' + site.domain + ': ' + site.urlCount + ' URLs');
          } else if (site.status === 'error') {
            log('❌ ' + site.domain + ': ' + site.reason);
          } else if (site.status === 'skipped') {
            log('⏭️ ' + site.domain + ': ' + site.reason);
          }
        });
      }
      await loadSitesData(); // 刷新数据
    } else {
      log('生成失败: ' + await r.text());
    }
  } catch (e) {
    log('生成失败: ' + e.message);
  }
  
  setLoading('generateSnapshotsBtn', false);
}

// 事件绑定
document.addEventListener('DOMContentLoaded', () => {
  // 基础测试
  console.log('🔥 DOM已加载，开始测试...');
  
  // 测试元素查找
  const tokenEl = document.getElementById('token');
  const saveBtn = document.getElementById('saveToken');
  const clearBtn = document.getElementById('clearToken');
  
  console.log('🔍 元素查找结果:');
  console.log('token元素:', tokenEl);
  console.log('saveBtn元素:', saveBtn);
  console.log('clearBtn元素:', clearBtn);
  
  if (!tokenEl || !saveBtn || !clearBtn) {
    alert('❌ 关键元素未找到！请检查HTML结构');
    return;
  }
  
  alert('✅ 所有关键元素都找到了，开始绑定事件...');
  
  // 初始化
  try {
    checkStatus();
    loadSitesData();
  } catch (e) {
    console.error('初始化失败:', e);
  }
  
  // 定时刷新状态
  setInterval(checkStatus, 30000);
  
  // 事件绑定
  saveBtn.onclick = () => {
    alert('💡 保存按钮被点击了！');
    const tokenValue = tokenEl.value;
    setToken(tokenValue);
    alert('✅ Token 已保存: ' + tokenValue.substring(0, 10) + '...');
    log('✅ Token 已保存');
    loadSitesData();
  };
  
  clearBtn.onclick = () => {
    alert('💡 清除按钮被点击了！');
    setToken('');
    tokenEl.value = '';
    log('✅ Token 已清除');
  };
  
  els('addBtn').onclick = testAndAddSite;
  els('refreshBtn').onclick = loadSitesData;
  els('deepTestBtn').onclick = deepTestSitemap;
  els('dailyNewBtn').onclick = sendDailyNewReport;
  els('send3DaysBtn').onclick = send3DaysReport;
  els('testMailBtn').onclick = () => {
    alert('测试邮件按钮点击成功！');
    testEmail();
  };
  els('runBatchBtn').onclick = runBatch;
  els('generateSnapshotsBtn').onclick = generateSnapshots;
  
  // 加载保存的token
  const savedToken = getToken();
  if (savedToken) {
    els('token').value = savedToken;
  }
  
  // Enter键支持
  els('addUrl').onkeypress = (e) => {
    if (e.key === 'Enter') testAndAddSite();
  };
  
  els('token').onkeypress = (e) => {
    if (e.key === 'Enter') {
      setToken(els('token').value);
      log('✅ Token 已保存');
      loadSitesData();
    }
  };
});

// 暴露全局函数供 HTML 调用
window.removeSite = removeSite;
window.testSite = testSite;

</script>
</body></html>`;
}

// ---------- 公共工具 ----------
async function auth(req, env) {
  const u = new URL(req.url);
  const token = u.searchParams.get("token") || req.headers.get("x-admin-token");
  return token && env.ADMIN_TOKEN && token === env.ADMIN_TOKEN;
}

// 生成今日新增URL报告的HTML模板
function generateDailyNewReportHTML(data) {
  const styles = 'body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;line-height:1.6;color:#333;max-width:800px;margin:0 auto;padding:20px;background-color:#f8f9fa}.container{background:white;border-radius:8px;padding:30px;box-shadow:0 2px 4px rgba(0,0,0,0.1)}h1{color:#2c3e50;text-align:center;border-bottom:3px solid #27ae60;padding-bottom:10px;margin-bottom:30px}.summary{background:linear-gradient(135deg,#27ae60 0%,#2ecc71 100%);color:white;padding:20px;border-radius:8px;margin-bottom:30px;text-align:center}.site-section{margin:20px 0;border:1px solid #ddd;border-radius:8px;padding:15px}.site-title{color:#2c3e50;font-size:18px;font-weight:bold;margin-bottom:10px}.new-urls{margin-top:10px;padding:15px;background:#f8f9fa;border-radius:6px;font-size:12px;max-height:300px;overflow-y:auto}.new-urls a{color:#2563eb;text-decoration:none;display:block;padding:3px 0;word-break:break-all}.new-urls a:hover{text-decoration:underline}.footer{margin-top:30px;text-align:center;color:#7f8c8d;font-size:14px;border-top:1px solid #ecf0f1;padding-top:20px}';
  
  let html = '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>今日新增URL报告</title><style>' + styles + '</style></head><body><div class="container">';
  
  html += '<h1>📅 今日新增URL报告</h1>';
  html += '<div class="summary"><h2 style="margin:0">' + data.date + ' 新增统计</h2>';
  html += '<p style="font-size:24px;margin:10px 0"><strong>' + data.totalNewUrls.toLocaleString() + '</strong> 个新增URL</p>';
  html += '<p style="margin:0">涉及 ' + data.siteReports.length + ' 个网站</p></div>';
  
  if (data.siteReports.length === 0) {
    html += '<div class="site-section" style="text-align:center;color:#7f8c8d"><p>🎉 今日暂无新增URL</p></div>';
  } else {
    data.siteReports.forEach(site => {
      html += '<div class="site-section"><div class="site-title">🌐 ' + site.domain + ' (' + site.count + ' 个新增)</div><div class="new-urls">';
      site.newUrls.forEach(url => {
        html += '<a href="' + url + '" target="_blank">' + url + '</a>';
      });
      html += '</div></div>';
    });
  }
  
  html += '<div class="footer"><p>📅 报告时间：' + new Date().toLocaleString('zh-CN', {timeZone: 'Asia/Shanghai'}) + '</p><p>🤖 Site Bot 自动生成</p></div>';
  html += '</div></body></html>';
  
  return html;
}

async function getFeeds(env) {
  const raw = await env.SITEMAP_STORAGE.get(ADMIN_FEEDS_KEY);
  return raw ? JSON.parse(raw) : [];
}
async function setFeeds(env, list) {
  const uniq = Array.from(new Set((list || []).filter(Boolean)));
  await env.SITEMAP_STORAGE.put(ADMIN_FEEDS_KEY, JSON.stringify(uniq));
}
async function recordNewUrls(env, urls) {
  if (!urls || !urls.length) return;
  const raw = (await env.SITEMAP_STORAGE.get(DAILY_KEY)) || "[]";
  const merged = JSON.stringify([...JSON.parse(raw), ...urls]);
  await env.SITEMAP_STORAGE.put(DAILY_KEY, merged, { expirationTtl: 60 * 60 * 26 });
}

// 全局变量
let rssManager = null;

// 轮询队列管理
const POLLING_QUEUE_KEY = "polling_queue_state";
const BATCH_SIZE = 5; // 每批处理的网站数量（降低资源消耗）

/**
 * 获取指定批次的网站列表
 * @param {Array} allFeeds - 所有网站列表
 * @param {number} batchNumber - 批次号(1-6)
 * @returns {Array} 该批次的网站列表
 */
function getBatchFeeds(allFeeds, batchNumber) {
  const startIndex = (batchNumber - 1) * BATCH_SIZE;
  const endIndex = Math.min(startIndex + BATCH_SIZE, allFeeds.length);
  return allFeeds.slice(startIndex, endIndex);
}

/**
 * 根据cron表达式确定批次号
 * @param {string} cron - cron表达式
 * @returns {number} 批次号(1-6)，如果是每日报告返回0
 */
function getCronBatchNumber(cron) {
  const cronToBatch = {
    "0 */2 * * *": 1,      // 偶数小时 00:00 - 第1批
    "20 */2 * * *": 2,     // 偶数小时 00:20 - 第2批  
    "40 */2 * * *": 3,     // 偶数小时 00:40 - 第3批
    "10 1-23/2 * * *": 4,  // 奇数小时 01:10 - 第4批
    "30 1-23/2 * * *": 5,  // 奇数小时 01:30 - 第5批
    "50 1-23/2 * * *": 6,  // 奇数小时 01:50 - 第6批
    "0 20 * * *": 0        // 每日报告
  };
  return cronToBatch[cron] || -1;
}

/**
 * 执行批次监控
 */
async function performBatchMonitoring(env, batchNumber) {
  try {
    console.log(`⏰ 开始执行第${batchNumber}批次监控任务...`);

    if (!rssManager) {
      console.error('❌ RSS 管理器未初始化');
      return;
    }

    // 获取所有订阅源
    const allFeeds = await rssManager.getFeeds();
    console.log(`📊 总共 ${allFeeds.length} 个订阅源`);

    // 获取当前批次的网站
    const batchFeeds = getBatchFeeds(allFeeds, batchNumber);
    console.log(`📋 第${batchNumber}批次处理 ${batchFeeds.length} 个网站`);
    console.log(`📝 网站列表: ${batchFeeds.map(url => new URL(url).hostname).join(', ')}`);

    if (batchFeeds.length === 0) {
      console.log('📭 当前批次没有网站需要处理');
      return;
    }

    const allNewUrls = [];

    for (const url of batchFeeds) {
      try {
        console.log(`🔍 正在检查网站: ${new URL(url).hostname}`);
        // 使用现有逻辑：对该 sitemap 做对比，返回增量（关闭完整合并节省资源）
        const result = await rssManager.addFeed(url);

        if (result.success) {
          let sitemapContent = null;
          if (result.datedFile) {
            const domain = new URL(url).hostname;
            sitemapContent = await rssManager.getSitemapContent(domain, 'dated');
          }

          if (result.newUrls && result.newUrls.length > 0) {
            // 发送更新通知
            await sendUpdateNotification(url, result.newUrls, sitemapContent);
            console.log(`✨ 网站 ${new URL(url).hostname} 发现 ${result.newUrls.length} 个新URL`);
            allNewUrls.push(...result.newUrls);
          } else {
            console.log(`✅ 网站 ${new URL(url).hostname} 无新增URL（静默模式）`);
          }
        } else {
          console.warn(`⚠️ 网站 ${new URL(url).hostname} 更新失败: ${result.errorMsg}`);
        }

        // 增加延时，避免频率限制和资源消耗
        await new Promise(resolve => setTimeout(resolve, 2000));
      } catch (error) {
        console.error(`❌ 检查网站失败: ${url}`, error);
      }
    }

    // 关键词汇总
    if (allNewUrls.length > 0) {
      console.log(`📊 第${batchNumber}批次发送关键词汇总，共 ${allNewUrls.length} 个新URL`);
      await sendKeywordsSummary(allNewUrls);
    }

    // 记录本次新增到 24h 缓冲
    await recordNewUrls(env, allNewUrls);

    console.log(`✅ 第${batchNumber}批次监控任务完成，处理了 ${batchFeeds.length} 个网站`);
  } catch (error) {
    console.error(`❌ 第${batchNumber}批次监控任务失败:`, error);
  }
}

/**
 * 初始化应用
 */
function initializeApp(env) {
  console.log('🚀 初始化 Site Bot...');
  initConfig(env);

  const validation = validateConfig();
  if (!validation.isValid) {
    console.error('❌ 配置验证失败:', validation.errors);
    throw new Error(`配置错误: ${validation.errors.join(', ')}`);
  }

  if (env.SITEMAP_STORAGE) {
    rssManager = new RSSManager(env.SITEMAP_STORAGE);
    console.log('✅ RSS 管理器初始化成功');
  } else {
    console.warn('⚠️ 未配置 KV 存储，某些功能可能不可用');
  }

  console.log('✅ Site Bot 初始化完成');
}

/**
 * 定时监控（每小时）
 */
async function performScheduledMonitoring(env) {
  try {
    console.log('⏰ 开始执行定时监控任务...');

    if (!rssManager) {
      console.error('❌ RSS 管理器未初始化');
      return;
    }

    // 订阅列表（使用RSS管理器中的feeds）
    const feeds = await rssManager.getFeeds();
    console.log(`📊 检查 ${feeds.length} 个订阅源更新`);

    if (feeds.length === 0) {
      console.log('📭 没有配置的订阅源');
      return;
    }

    const allNewUrls = [];

    for (const url of feeds) {
      try {
        console.log(`🔍 正在检查订阅源: ${url}`);
        // 复用项目现有逻辑：对该 sitemap 做对比，返回增量
        const result = await rssManager.addFeed(url);

        if (result.success) {
          // 可选：若需要把 dated 文件打包到通知里
          let sitemapContent = null;
          if (result.datedFile) {
            const domain = new URL(url).hostname;
            sitemapContent = await rssManager.getSitemapContent(domain, 'dated');
          }

          if (result.newUrls && result.newUrls.length > 0) {
            // 复用项目里的通知（如果你没接 Telegram/Discord，会静默）
            await sendUpdateNotification(url, result.newUrls, sitemapContent);
            console.log(`✨ 订阅源 ${url} 更新成功，发现 ${result.newUrls.length} 个新URL`);
            allNewUrls.push(...result.newUrls);
          } else {
            console.log(`✅ 订阅源 ${url} 更新成功，无新增URL（静默模式）`);
          }
        } else {
          console.warn(`⚠️ 订阅源 ${url} 更新失败: ${result.errorMsg}`);
        }

        // 轻微延时，避免频率限制
        await new Promise(resolve => setTimeout(resolve, 2000));
      } catch (error) {
        console.error(`❌ 检查订阅源失败: ${url}`, error);
      }
    }

    // 关键词汇总（走项目原有逻辑）
    if (allNewUrls.length > 0) {
      console.log(`📊 发送关键词汇总，共 ${allNewUrls.length} 个新URL`);
      await sendKeywordsSummary(allNewUrls);
    }

    // 把本次新增写入 24h 缓冲，用于每日邮件汇总
    await recordNewUrls(env, allNewUrls);

    console.log('✅ 定时监控任务完成');
  } catch (error) {
    console.error('❌ 定时监控任务失败:', error);
  }
}

/**
 * 处理 HTTP 请求
 */
async function handleRequest(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname;

  try {
    // === 管理页面（可视化） ===
    if (path === '/admin' && request.method === 'GET') {
      return new Response(renderAdminHTML(), {
        headers: { 'content-type': 'text/html; charset=utf-8' }
      });
    }

    // === 简易管理页面（无JavaScript） ===
    if (path === '/simple' && request.method === 'GET') {
      return new Response(renderSimpleAdminHTML(), {
        headers: { 'content-type': 'text/html; charset=utf-8' }
      });
    }

    // === 简易管理页面表单处理 ===
    if (path === '/admin/save-token' && request.method === 'POST') {
      try {
        const formData = await request.formData();
        const token = formData.get('token');
        if (token) {
          await env.SITEMAP_KV.put('EMAIL_TOKEN', token);
          return new Response(`
            <html><head><meta charset="utf-8"></head><body>
            <h2>✅ Token保存成功</h2>
            <p>邮件token已保存: ${token.substring(0, 10)}...</p>
            <a href="/simple">返回管理页面</a>
            </body></html>
          `, { headers: { 'content-type': 'text/html; charset=utf-8' }});
        }
        throw new Error('Token为空');
      } catch (error) {
        return new Response(`
          <html><head><meta charset="utf-8"></head><body>
          <h2>❌ 保存失败</h2>
          <p>错误: ${error.message}</p>
          <a href="/simple">返回管理页面</a>
          </body></html>
        `, { headers: { 'content-type': 'text/html; charset=utf-8' }});
      }
    }

    if (path === '/admin/test-email' && request.method === 'POST') {
      try {
        // 直接使用环境变量中的邮件配置
        if (!env.RESEND_API_KEY || !env.EMAIL_TO) {
          throw new Error('邮件配置不完整，请检查 RESEND_API_KEY 和 EMAIL_TO');
        }
        await sendEmail(env, '测试邮件', '这是一个测试邮件，如果收到说明配置正确。');
        return new Response(`
          <html><head><meta charset="utf-8"></head><body>
          <h2>✅ 测试邮件发送成功</h2>
          <p>请检查您的邮箱</p>
          <a href="/simple">返回管理页面</a>
          </body></html>
        `, { headers: { 'content-type': 'text/html; charset=utf-8' }});
      } catch (error) {
        return new Response(`
          <html><head><meta charset="utf-8"></head><body>
          <h2>❌ 发送失败</h2>
          <p>错误: ${error.message}</p>
          <a href="/simple">返回管理页面</a>
          </body></html>
        `, { headers: { 'content-type': 'text/html; charset=utf-8' }});
      }
    }

    if (path === '/admin/add-site' && request.method === 'POST') {
      try {
        const formData = await request.formData();
        const url = formData.get('url');
        const name = formData.get('name');
        if (!url || !name) {
          throw new Error('URL和名称都是必填的');
        }
        const feeds = await getFeeds(env);
        feeds.push(url);
        await setFeeds(env, feeds);
        return new Response(`
          <html><head><meta charset="utf-8"></head><body>
          <h2>✅ 网站添加成功</h2>
          <p>已添加: ${name} (${url})</p>
          <p>当前监控 ${feeds.length} 个网站</p>
          <a href="/simple">返回管理页面</a>
          </body></html>
        `, { headers: { 'content-type': 'text/html; charset=utf-8' }});
      } catch (error) {
        return new Response(`
          <html><head><meta charset="utf-8"></head><body>
          <h2>❌ 添加失败</h2>
          <p>错误: ${error.message}</p>
          <a href="/simple">返回管理页面</a>
          </body></html>
        `, { headers: { 'content-type': 'text/html; charset=utf-8' }});
      }
    }

    if (path === '/admin/clear' && request.method === 'POST') {
      try {
        await setFeeds(env, []);
        await env.SITEMAP_KV.delete(DAILY_KEY);
        return new Response(`
          <html><head><meta charset="utf-8"></head><body>
          <h2>✅ 数据清除成功</h2>
          <p>已清除所有监控网站和缓存数据</p>
          <a href="/simple">返回管理页面</a>
          </body></html>
        `, { headers: { 'content-type': 'text/html; charset=utf-8' }});
      } catch (error) {
        return new Response(`
          <html><head><meta charset="utf-8"></head><body>
          <h2>❌ 清除失败</h2>
          <p>错误: ${error.message}</p>
          <a href="/simple">返回管理页面</a>
          </body></html>
        `, { headers: { 'content-type': 'text/html; charset=utf-8' }});
      }
    }

    if (path === '/admin/send-report' && request.method === 'POST') {
      try {
        const reportData = await generate3DayReport(env);
        const emailBody = generateEmailBody(reportData);
        const subject = '📊 最近3天Sitemap监控报告 - ' + reportData.feedsWithUpdates + '/' + reportData.totalFeeds + ' 个网站有更新';
        await sendEmail(env, subject, emailBody);
        return new Response(`
          <html><head><meta charset="utf-8"></head><body>
          <h2>✅ 报告发送成功</h2>
          <p>3天报告已发送，包含 ${reportData.feedsWithUpdates}/${reportData.totalFeeds} 个有更新的网站</p>
          <a href="/simple">返回管理页面</a>
          </body></html>
        `, { headers: { 'content-type': 'text/html; charset=utf-8' }});
      } catch (error) {
        return new Response(`
          <html><head><meta charset="utf-8"></head><body>
          <h2>❌ 发送失败</h2>
          <p>错误: ${error.message}</p>
          <a href="/simple">返回管理页面</a>
          </body></html>
        `, { headers: { 'content-type': 'text/html; charset=utf-8' }});
      }
    }

    // === 管理/查看接口（最先处理；需要 ADMIN_TOKEN） ===
    {
      const searchParams = url.searchParams;

      // 添加订阅
      if (path === "/admin/rss/add" && request.method === "POST") {
        if (!(await auth(request, env))) return new Response("unauthorized", { status: 401 });
        const target = searchParams.get("url");
        if (!target) return new Response("missing url", { status: 400 });
        
        try {
          // 检查是否已存在（去重）
          const existingFeeds = await rssManager.getFeeds();
          const targetDomain = new URL(target).hostname;
          
          // 检查是否已有相同域名的网站
          const existingDomains = existingFeeds.map(url => {
            try { return new URL(url).hostname; } catch { return ''; }
          });
          
          if (existingDomains.includes(targetDomain)) {
            const existingUrl = existingFeeds.find(url => {
              try { return new URL(url).hostname === targetDomain; } catch { return false; }
            });
            return new Response(`域名 ${targetDomain} 已存在（${existingUrl}），无需重复添加`, { status: 400 });
          }
          
          // 使用RSS管理器添加，包含完整的测试和快照生成
          const result = await rssManager.addFeed(target);
          
          if (result.success) {
            return new Response(JSON.stringify({ 
              ok: true, 
              message: result.errorMsg || '添加成功',
              urlCount: result.newUrls ? result.newUrls.length : 0,
              feeds: await rssManager.getFeeds()
            }), { headers: { "content-type": "application/json" }});
          } else {
            return new Response(result.errorMsg || '添加失败', { status: 400 });
          }
        } catch (error) {
          return new Response('添加失败: ' + error.message, { status: 500 });
        }
      }

      // 删除订阅
      if (path === "/admin/rss/del" && request.method === "POST") {
        if (!(await auth(request, env))) return new Response("unauthorized", { status: 401 });
        const target = searchParams.get("url");
        if (!target) return new Response("missing url", { status: 400 });
        
        // 使用RSS管理器删除（包含数据清理）
        const result = await rssManager.removeFeed(target);
        
        if (!result.success) {
          return new Response(result.errorMsg, { status: 400 });
        }
        
        const feeds = await rssManager.getFeeds();
        return new Response(JSON.stringify({ ok: true, feeds }), { headers: { "content-type": "application/json" }});
      }

      // 查看订阅
      if (path === "/admin/rss/list" && request.method === "GET") {
        if (!(await auth(request, env))) return new Response("unauthorized", { status: 401 });
        const feeds = await getFeeds(env);
        return new Response(JSON.stringify({ feeds }), { headers: { "content-type": "application/json" }});
      }

      // 查看最近 24h 新增
      if (path === "/admin/rss/last24h" && request.method === "GET") {
        if (!(await auth(request, env))) return new Response("unauthorized", { status: 401 });
        const raw = (await env.SITEMAP_STORAGE.get(DAILY_KEY)) || "[]";
        return new Response(raw, { headers: { "content-type": "application/json" }});
      }

      // 为所有网站生成初始快照
      if (path === "/admin/generate-snapshots" && request.method === "POST") {
        if (!(await auth(request, env))) return new Response("unauthorized", { status: 401 });
        
        try {
          console.log('📸 开始为所有网站生成快照...');
          
          const feeds = await getFeeds(env); // 使用和前端相同的存储
          const results = [];
          const todayDate = rssManager.getTodayDate();
          
          console.log(`📊 总共需要处理 ${feeds.length} 个网站`);
          
          for (let i = 0; i < feeds.length; i++) {
            const feedUrl = feeds[i];
            console.log(`📍 进度: ${i + 1}/${feeds.length} - 处理 ${feedUrl}`);
            try {
              const domain = new URL(feedUrl).hostname;
              console.log(`🔍 处理: ${domain}`);
              
              // 检查是否已有今天的快照
              const existingSnapshot = await rssManager.getDailySnapshot(domain, todayDate);
              if (existingSnapshot) {
                console.log(`⏭️ ${domain} 已有今日快照，跳过`);
                results.push({ domain, status: 'skipped', reason: '已有快照' });
                continue;
              }
              
              // 下载并解析sitemap
              const response = await fetch(feedUrl, {
                headers: {
                  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                },
                cf: { cacheTtl: 300 }
              });
              
              if (!response.ok) {
                results.push({ domain, status: 'error', reason: `HTTP ${response.status}` });
                continue;
              }
              
              let content = await response.text();
              
              // 处理gzip文件
              if (feedUrl.endsWith('.gz')) {
                try {
                  const decompressionStream = new DecompressionStream('gzip');
                  const buffer = await response.arrayBuffer();
                  const decompressedStream = new Response(buffer).body.pipeThrough(decompressionStream);
                  content = await new Response(decompressedStream).text();
                } catch (gzipError) {
                  console.warn(`解压失败: ${domain}`, gzipError);
                }
              }
              
              // 解析URL
              const { extractURLs } = await import('./services/xml-parser.js');
              const urls = await extractURLs(content, false, false); // 使用采样模式
              
              // 保存快照
              await rssManager.saveDailySnapshot(domain, urls, todayDate);
              
              results.push({ 
                domain, 
                status: 'success', 
                urlCount: urls.length,
                sampleUrls: urls.slice(0, 3) 
              });
              
              console.log(`✅ ${domain}: 保存了 ${urls.length} 个URL`);
              
              // 短暂延时避免过载
              await new Promise(resolve => setTimeout(resolve, 500));
              
              // 检查执行时间，避免Worker超时（最多40秒）
              if (i > 0 && i % 10 === 0) {
                console.log(`⏱️ 已处理 ${i} 个网站，继续处理...`);
              }
              
            } catch (error) {
              console.error(`处理失败: ${feedUrl}`, error);
              results.push({ 
                domain: new URL(feedUrl).hostname, 
                status: 'error', 
                reason: error.message 
              });
            }
          }
          
          const successCount = results.filter(r => r.status === 'success').length;
          const errorCount = results.filter(r => r.status === 'error').length;
          const skippedCount = results.filter(r => r.status === 'skipped').length;
          
          console.log(`🎯 快照生成完成: 成功 ${successCount}, 跳过 ${skippedCount}, 失败 ${errorCount} (共处理 ${results.length}/${feeds.length})`);
          
          return new Response(JSON.stringify({ 
            ok: true, 
            message: `快照生成完成！成功: ${successCount}, 跳过: ${skippedCount}, 失败: ${errorCount} (共处理 ${results.length}/${feeds.length} 个网站)`,
            summary: { successCount, errorCount, skippedCount, totalFeeds: feeds.length, processedFeeds: results.length },
            results: results
          }), { headers: { "content-type": "application/json" }});
          
        } catch (error) {
          console.error('生成快照失败:', error);
          return new Response(JSON.stringify({ 
            ok: false, 
            error: `生成失败: ${error.message}` 
          }), { 
            status: 500, 
            headers: { "content-type": "application/json" }
          });
        }
      }

      // 发送一封测试邮件
      if (path === "/admin/test-email" && request.method === "POST") {
        if (!(await auth(request, env))) return new Response("unauthorized", { status: 401 });
        await sendEmail(env, "测试邮件", "<p>这是一封来自 site-bot 的测试邮件。</p>");
        return new Response(JSON.stringify({ ok: true }), { headers: { "content-type": "application/json" }});
      }

      // 手动发送每日报告
      if (path === "/admin/send-daily-report" && request.method === "POST") {
        if (!(await auth(request, env))) return new Response("unauthorized", { status: 401 });
        
        try {
          console.log('🔍 手动生成每日报告...');
          const reportData = await rssManager.generateDailyReport();
          
          // 导入邮件发送函数
          const { sendEmail, generateDailyReportHTML } = await import('./apps/email.js');
          const subject = `📈 每日Sitemap监控报告 - ${reportData.feedsWithUpdates}/${reportData.totalFeeds} 个网站有更新`;
          const html = generateDailyReportHTML(reportData);
          await sendEmail(env, subject, html);
          
          return new Response(JSON.stringify({ 
            ok: true, 
            message: `每日报告发送成功！${reportData.feedsWithUpdates}/${reportData.totalFeeds} 个网站有更新，共 ${reportData.totalNewUrls} 个新URL`,
            reportSummary: {
              totalFeeds: reportData.totalFeeds,
              feedsWithUpdates: reportData.feedsWithUpdates,
              totalNewUrls: reportData.totalNewUrls
            }
          }), { headers: { "content-type": "application/json" }});
          
        } catch (error) {
          console.error('手动发送每日报告失败:', error);
          return new Response(JSON.stringify({ 
            ok: false, 
            error: `发送失败: ${error.message}` 
          }), { 
            status: 500, 
            headers: { "content-type": "application/json" }
          });
        }
      }

      // 发送最近3天报告
      if (path === "/admin/send-3days-report" && request.method === "POST") {
        if (!(await auth(request, env))) return new Response("unauthorized", { status: 401 });
        
        try {
          console.log('📊 生成最近3天报告...');
          
          const feeds = await rssManager.getFeeds();
          const today = new Date();
          const threeDaysAgo = new Date(today.getTime() - 3 * 24 * 60 * 60 * 1000);
          
          const reportData = {
            reportDate: today.toISOString().split('T')[0],
            startDate: threeDaysAgo.toISOString().split('T')[0],
            totalFeeds: feeds.length,
            feedsWithUpdates: 0,
            totalNewUrls: 0,
            feedReports: []
          };
          
          // 收集最近3天的所有新增URL
          for (const feedUrl of feeds) {
            try {
              const domain = new URL(feedUrl).hostname;
              
              // 获取最近3天的所有快照
              const allNewUrls = new Set();
              for (let i = 0; i < 3; i++) {
                const date = new Date(today.getTime() - i * 24 * 60 * 60 * 1000);
                const dateStr = date.toISOString().split('T')[0].replace(/-/g, '');
                const snapshot = await rssManager.getDailySnapshot(domain, dateStr);
                
                if (snapshot && snapshot.urls) {
                  // 如果是第一天，所有URL都算新增
                  if (i === 2) {
                    snapshot.urls.forEach(url => allNewUrls.add(url));
                  } else {
                    // 其他天，只统计相对于前一天的新增
                    const prevDate = new Date(date.getTime() - 24 * 60 * 60 * 1000);
                    const prevDateStr = prevDate.toISOString().split('T')[0].replace(/-/g, '');
                    const prevSnapshot = await rssManager.getDailySnapshot(domain, prevDateStr);
                    
                    if (prevSnapshot && prevSnapshot.urls) {
                      const prevUrlSet = new Set(prevSnapshot.urls);
                      snapshot.urls.forEach(url => {
                        if (!prevUrlSet.has(url)) {
                          allNewUrls.add(url);
                        }
                      });
                    } else {
                      snapshot.urls.forEach(url => allNewUrls.add(url));
                    }
                  }
                }
              }
              
              const newUrlsArray = Array.from(allNewUrls);
              const hasUpdates = newUrlsArray.length > 0;
              
              const feedReport = {
                domain: domain,
                feedUrl: feedUrl,
                newUrlsCount: newUrlsArray.length,
                newUrls: newUrlsArray,
                hasUpdates: hasUpdates
              };
              
              if (hasUpdates) {
                reportData.feedsWithUpdates++;
                reportData.totalNewUrls += newUrlsArray.length;
              }
              
              reportData.feedReports.push(feedReport);
              
            } catch (error) {
              console.error(`处理网站失败: ${feedUrl}`, error);
              reportData.feedReports.push({
                domain: new URL(feedUrl).hostname,
                feedUrl: feedUrl,
                error: error.message,
                hasUpdates: false
              });
            }
          }
          
          // 生成邮件内容
          const { sendEmail, generateDailyReportHTML } = await import('./apps/email.js');
          
          // 修改reportData格式以兼容现有模板
          const emailReportData = {
            ...reportData,
            feedReports: reportData.feedReports.map(feed => ({
              ...feed,
              yesterdayCount: 0, // 3天模式不显示昨天数据
              todayCount: feed.newUrlsCount || 0
            }))
          };
          
          const subject = '📊 最近3天Sitemap监控报告 - ' + reportData.feedsWithUpdates + '/' + reportData.totalFeeds + ' 个网站有更新';
          let html = generateDailyReportHTML(emailReportData);
          
          // 自定义3天报告的标题
          html = html.replace('每日Sitemap监控报告', '最近3天Sitemap监控报告')
                     .replace(/对比周期：.*?vs.*?\\</g, '统计周期：' + reportData.startDate + ' 至 ' + reportData.reportDate + ' \\<');
          
          await sendEmail(env, subject, html);
          
          return new Response(JSON.stringify({ 
            ok: true, 
            message: `3天报告发送成功！${reportData.feedsWithUpdates}/${reportData.totalFeeds} 个网站有更新，共 ${reportData.totalNewUrls} 个新URL`,
            reportSummary: {
              totalFeeds: reportData.totalFeeds,
              feedsWithUpdates: reportData.feedsWithUpdates,
              totalNewUrls: reportData.totalNewUrls,
              dateRange: `${reportData.startDate} 至 ${reportData.reportDate}`
            }
          }), { headers: { "content-type": "application/json" }});
          
        } catch (error) {
          console.error('发送3天报告失败:', error);
          return new Response(JSON.stringify({ 
            ok: false, 
            error: `发送失败: ${error.message}` 
          }), { 
            status: 500, 
            headers: { "content-type": "application/json" }
          });
        }
      }

      // 测试单个sitemap解析（调试用）
      if (path === "/admin/test-sitemap" && request.method === "POST") {
        if (!(await auth(request, env))) return new Response("unauthorized", { status: 401 });
        
        try {
          const testUrl = 'https://n8n.io/sitemap-workflows.xml';
          console.log(`🧪 测试解析: ${testUrl}`);
          
          // 下载sitemap
          const response = await fetch(testUrl, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            }
          });
          
          if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
          }
          
          const content = await response.text();
          console.log(`📄 下载成功，内容长度: ${content.length}`);
          
          // 导入解析函数
          const { extractURLs } = await import('./services/xml-parser.js');
          const urls = await extractURLs(content, false, true); // 启用完整合并
          
          return new Response(JSON.stringify({
            ok: true,
            testUrl: testUrl,
            contentLength: content.length,
            urlCount: urls.length,
            sampleUrls: urls.slice(0, 5),
            contentSample: content.substring(0, 500)
          }), { headers: { "content-type": "application/json" }});
          
        } catch (error) {
          console.error('测试sitemap解析失败:', error);
          return new Response(JSON.stringify({
            ok: false,
            error: error.message
          }), { 
            status: 500, 
            headers: { "content-type": "application/json" }
          });
        }
      }

      // 调试监控流程（测试单个网站的完整流程）
      if (path === "/admin/debug-monitor" && request.method === "POST") {
        if (!(await auth(request, env))) return new Response("unauthorized", { status: 401 });
        
        try {
          const testUrl = 'https://n8n.io/sitemap-workflows.xml';
          const domain = new URL(testUrl).hostname;
          
          console.log(`🔍 开始调试监控流程: ${testUrl}`);
          
          // 步骤0: 清除今日更新标记，强制重新下载
          const lastUpdateKey = `last_update_${domain}`;
          await env.SITEMAP_STORAGE.delete(lastUpdateKey);
          console.log(`🗑️ 已清除今日更新标记，强制重新下载`);
          
          // 步骤1: 调用RSS管理器的addFeed方法
          console.log(`📋 步骤1: 调用addFeed方法`);
          const result = await rssManager.addFeed(testUrl);
          
          console.log(`📋 addFeed结果:`, result);
          
          // 步骤2: 检查快照是否正确保存
          const todayDate = rssManager.getTodayDate();
          const yesterdayDate = rssManager.getYesterdayDate();
          
          console.log(`📅 今天日期: ${todayDate}, 昨天日期: ${yesterdayDate}`);
          
          const todaySnapshot = await rssManager.getDailySnapshot(domain, todayDate);
          const yesterdaySnapshot = await rssManager.getDailySnapshot(domain, yesterdayDate);
          
          console.log(`📸 今天快照:`, todaySnapshot ? `${todaySnapshot.urls?.length || 0} URLs` : '无快照');
          console.log(`📸 昨天快照:`, yesterdaySnapshot ? `${yesterdaySnapshot.urls?.length || 0} URLs` : '无快照');
          
          // 步骤3: 检查当前sitemap内容
          const currentContent = await rssManager.getSitemapContent(domain, 'current');
          console.log(`📄 当前sitemap内容长度: ${currentContent?.length || 0}`);
          
          return new Response(JSON.stringify({
            ok: true,
            testUrl: testUrl,
            domain: domain,
            dates: { today: todayDate, yesterday: yesterdayDate },
            addFeedResult: result,
            snapshots: {
              today: todaySnapshot ? { count: todaySnapshot.urls?.length || 0, timestamp: todaySnapshot.timestamp } : null,
              yesterday: yesterdaySnapshot ? { count: yesterdaySnapshot.urls?.length || 0, timestamp: yesterdaySnapshot.timestamp } : null
            },
            currentSitemapLength: currentContent?.length || 0
          }), { headers: { "content-type": "application/json" }});
          
        } catch (error) {
          console.error('调试监控流程失败:', error);
          return new Response(JSON.stringify({
            ok: false,
            error: error.message,
            stack: error.stack
          }), { 
            status: 500, 
            headers: { "content-type": "application/json" }
          });
        }
      }

      // 检查所有监控网站的快照状态
      if (path === "/admin/check-all-snapshots" && request.method === "POST") {
        if (!(await auth(request, env))) return new Response("unauthorized", { status: 401 });
        
        try {
          console.log('🔍 开始检查所有监控网站的快照状态...');
          
          const feeds = await rssManager.getFeeds();
          const todayDate = rssManager.getTodayDate();
          const yesterdayDate = rssManager.getYesterdayDate();
          
          const results = [];
          
          for (const feedUrl of feeds) {
            try {
              const domain = new URL(feedUrl).hostname;
              console.log(`📊 检查网站: ${domain}`);
              
              // 检查快照状态
              const todaySnapshot = await rssManager.getDailySnapshot(domain, todayDate);
              const yesterdaySnapshot = await rssManager.getDailySnapshot(domain, yesterdayDate);
              
              // 检查当前sitemap内容
              const currentContent = await rssManager.getSitemapContent(domain, 'current');
              
              const websiteStatus = {
                domain: domain,
                feedUrl: feedUrl,
                todaySnapshot: todaySnapshot ? {
                  count: todaySnapshot.urls?.length || 0,
                  timestamp: todaySnapshot.timestamp
                } : null,
                yesterdaySnapshot: yesterdaySnapshot ? {
                  count: yesterdaySnapshot.urls?.length || 0,
                  timestamp: yesterdaySnapshot.timestamp
                } : null,
                currentSitemapLength: currentContent?.length || 0,
                hasValidSnapshot: todaySnapshot && (todaySnapshot.urls?.length || 0) > 0
              };
              
              results.push(websiteStatus);
              console.log(`${domain}: 今天快照${websiteStatus.todaySnapshot?.count || 0}, 昨天快照${websiteStatus.yesterdaySnapshot?.count || 0}`);
              
            } catch (error) {
              console.error(`检查网站失败: ${feedUrl}`, error);
              results.push({
                domain: new URL(feedUrl).hostname,
                feedUrl: feedUrl,
                error: error.message
              });
            }
          }
          
          const summary = {
            totalFeeds: feeds.length,
            validSnapshots: results.filter(r => r.hasValidSnapshot).length,
            invalidSnapshots: results.filter(r => !r.hasValidSnapshot && !r.error).length,
            errors: results.filter(r => r.error).length
          };
          
          console.log(`✅ 检查完成: ${summary.validSnapshots}/${summary.totalFeeds} 个网站有有效快照`);
          
          return new Response(JSON.stringify({
            ok: true,
            dates: { today: todayDate, yesterday: yesterdayDate },
            summary: summary,
            results: results
          }), { headers: { "content-type": "application/json" }});
          
        } catch (error) {
          console.error('检查所有快照状态失败:', error);
          return new Response(JSON.stringify({
            ok: false,
            error: error.message
          }), { 
            status: 500, 
            headers: { "content-type": "application/json" }
          });
        }
      }

      // 修复所有网站的快照数据（只清除更新标记，不立即处理）
      if (path === "/admin/fix-all-snapshots" && request.method === "POST") {
        if (!(await auth(request, env))) return new Response("unauthorized", { status: 401 });
        
        try {
          console.log('🔧 开始清除所有网站的更新标记...');
          
          const feeds = await rssManager.getFeeds();
          const results = [];
          
          // 只清除更新标记，不进行实际下载（避免超时）
          for (const feedUrl of feeds) {
            try {
              const domain = new URL(feedUrl).hostname;
              const lastUpdateKey = `last_update_${domain}`;
              await env.SITEMAP_STORAGE.delete(lastUpdateKey);
              
              results.push({
                domain: domain,
                feedUrl: feedUrl,
                updateMarkCleared: true
              });
              
              console.log(`🗑️ 已清除 ${domain} 的更新标记`);
              
            } catch (error) {
              console.error(`清除更新标记失败: ${feedUrl}`, error);
              results.push({
                domain: new URL(feedUrl).hostname,
                feedUrl: feedUrl,
                error: error.message,
                updateMarkCleared: false
              });
            }
          }
          
          const summary = {
            totalFeeds: feeds.length,
            clearedFeeds: results.filter(r => r.updateMarkCleared).length,
            failedFeeds: results.filter(r => !r.updateMarkCleared).length
          };
          
          console.log(`🎯 清除完成: ${summary.clearedFeeds}/${summary.totalFeeds} 个网站更新标记已清除`);
          
          return new Response(JSON.stringify({
            ok: true,
            message: `已清除 ${summary.clearedFeeds}/${summary.totalFeeds} 个网站的更新标记。现在请点击"立刻执行一次监控"来重新下载所有sitemap。`,
            summary: summary,
            results: results,
            nextStep: "请点击'立刻执行一次监控'按钮来重新处理所有网站"
          }), { headers: { "content-type": "application/json" }});
          
        } catch (error) {
          console.error('清除更新标记失败:', error);
          return new Response(JSON.stringify({
            ok: false,
            error: error.message
          }), { 
            status: 500, 
            headers: { "content-type": "application/json" }
          });
        }
      }

      // 修复特定网站的快照（针对sitemap索引文件问题）
      if (path === "/admin/fix-index-sites" && request.method === "POST") {
        if (!(await auth(request, env))) return new Response("unauthorized", { status: 401 });
        
        try {
          // 处理那些需要重新用新逻辑处理的网站
          const problemSites = [
            'itch.io',              // 仍然是0
            'www.gamepix.com',      // 需要用新合并逻辑
            'poki.com',             // 需要用新合并逻辑
            'www.crazygames.com',   // 需要用新合并逻辑
            'www.y8.com'            // 需要用新合并逻辑
          ];
          
          console.log('🔧 开始修复sitemap索引文件网站...');
          
          for (const domain of problemSites) {
            try {
              const lastUpdateKey = `last_update_${domain}`;
              await env.SITEMAP_STORAGE.delete(lastUpdateKey);
              console.log(`🗑️ 已清除 ${domain} 的更新标记`);
            } catch (error) {
              console.error(`清除 ${domain} 更新标记失败:`, error);
            }
          }
          
          return new Response(JSON.stringify({
            ok: true,
            message: `已清除 ${problemSites.length} 个问题网站的更新标记。现在请点击"立刻执行一次监控"。`,
            clearedSites: problemSites,
            nextStep: "请点击'立刻执行一次监控'按钮"
          }), { headers: { "content-type": "application/json" }});
          
        } catch (error) {
          console.error('修复索引网站失败:', error);
          return new Response(JSON.stringify({
            ok: false,
            error: error.message
          }), { 
            status: 500, 
            headers: { "content-type": "application/json" }
          });
        }
      }

      // 调试单个索引文件的合并处理
      if (path === "/admin/debug-index-merge" && request.method === "POST") {
        if (!(await auth(request, env))) return new Response("unauthorized", { status: 401 });
        
        try {
          const testUrl = 'https://www.gamepix.com/sitemaps/index.xml';
          console.log(`🧪 测试索引文件合并: ${testUrl}`);
          
          // 下载索引文件
          const response = await fetch(testUrl, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            }
          });
          
          if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
          }
          
          const content = await response.text();
          console.log(`📄 索引文件下载成功，长度: ${content.length}`);
          console.log(`📄 内容前500字符: ${content.substring(0, 500)}`);
          
          // 测试新的合并解析
          const { extractURLs } = await import('./services/xml-parser.js');
          console.log(`🚀 开始测试extractURLs合并功能`);
          
          const urls = await extractURLs(content, false, true); // 启用完整合并模式
          console.log(`✅ 合并结果: ${urls.length} 个URL`);
          
          if (urls.length > 0) {
            console.log(`📝 前5个URL示例: ${urls.slice(0, 5).join(', ')}`);
          }
          
          return new Response(JSON.stringify({
            ok: true,
            testUrl: testUrl,
            indexContentLength: content.length,
            indexContentSample: content.substring(0, 500),
            totalUrls: urls.length,
            sampleUrls: urls.slice(0, 10),
            isIndexDetected: content.includes('<sitemapindex') || content.includes('<sitemap>')
          }), { headers: { "content-type": "application/json" }});
          
        } catch (error) {
          console.error('调试索引合并失败:', error);
          return new Response(JSON.stringify({
            ok: false,
            error: error.message,
            stack: error.stack
          }), { 
            status: 500, 
            headers: { "content-type": "application/json" }
          });
        }
      }

      // 清理旧的特殊标记快照数据
      if (path === "/admin/clean-old-snapshots" && request.method === "POST") {
        if (!(await auth(request, env))) return new Response("unauthorized", { status: 401 });
        
        try {
          console.log('🧹 开始清理包含旧标记的快照数据...');
          
          const feeds = await rssManager.getFeeds();
          const todayDate = rssManager.getTodayDate();
          const yesterdayDate = rssManager.getYesterdayDate();
          
          const cleanedSites = [];
          
          for (const feedUrl of feeds) {
            try {
              const domain = new URL(feedUrl).hostname;
              console.log(`🔍 检查 ${domain} 的快照...`);
              
              // 检查今天的快照
              const todaySnapshot = await rssManager.getDailySnapshot(domain, todayDate);
              
              let needsCleaning = false;
              
              if (todaySnapshot && todaySnapshot.urls) {
                // 检查是否包含旧的特殊标记
                const hasOldMarkers = todaySnapshot.urls.some(url => 
                  url.startsWith('[SITEMAP_INDEX:') || 
                  url.startsWith('[ESTIMATED:') ||
                  url.startsWith('[SAMPLED:')
                );
                
                if (hasOldMarkers) {
                  needsCleaning = true;
                  console.log(`🗑️ ${domain} 包含旧标记，需要清理`);
                }
              }
              
              if (needsCleaning) {
                // 删除今天和昨天的快照
                await env.SITEMAP_STORAGE.delete(`daily_snapshot_${domain}_${todayDate}`);
                await env.SITEMAP_STORAGE.delete(`daily_snapshot_${domain}_${yesterdayDate}`);
                
                // 清除更新标记，强制重新处理
                await env.SITEMAP_STORAGE.delete(`last_update_${domain}`);
                
                cleanedSites.push(domain);
                console.log(`✅ 已清理 ${domain} 的快照数据`);
              }
              
            } catch (error) {
              console.error(`清理 ${feedUrl} 失败:`, error);
            }
          }
          
          console.log(`🎯 清理完成: ${cleanedSites.length} 个网站的旧快照已清理`);
          
          return new Response(JSON.stringify({
            ok: true,
            message: `已清理 ${cleanedSites.length} 个网站的旧快照数据。请点击"立刻执行一次监控"重新生成准确的快照。`,
            cleanedSites: cleanedSites,
            nextStep: "请点击'立刻执行一次监控'按钮重新生成快照"
          }), { headers: { "content-type": "application/json" }});
          
        } catch (error) {
          console.error('清理旧快照失败:', error);
          return new Response(JSON.stringify({
            ok: false,
            error: error.message
          }), { 
            status: 500, 
            headers: { "content-type": "application/json" }
          });
        }
      }

      // 测试批次处理逻辑
      if (path === "/admin/test-batch" && request.method === "POST") {
        if (!(await auth(request, env))) return new Response("unauthorized", { status: 401 });
        
        try {
          const batchParam = url.searchParams.get("batch");
          const batchNumber = parseInt(batchParam) || 1;
          
          if (batchNumber < 1 || batchNumber > 6) {
            return new Response(JSON.stringify({
              ok: false,
              error: "批次号必须在1-6之间"
            }), { 
              status: 400, 
              headers: { "content-type": "application/json" }
            });
          }
          
          console.log(`🧪 手动测试第${batchNumber}批次处理...`);
          
          // 获取所有网站
          const allFeeds = await rssManager.getFeeds();
          const batchFeeds = getBatchFeeds(allFeeds, batchNumber);
          
          console.log(`📋 第${batchNumber}批次包含网站:`, batchFeeds.map(url => new URL(url).hostname));
          
          // 执行批次监控
          await performBatchMonitoring(env, batchNumber);
          
          return new Response(JSON.stringify({
            ok: true,
            message: `第${batchNumber}批次处理完成`,
            batchNumber: batchNumber,
            totalFeeds: allFeeds.length,
            batchFeeds: batchFeeds.length,
            websites: batchFeeds.map(url => new URL(url).hostname)
          }), { headers: { "content-type": "application/json" }});
          
        } catch (error) {
          console.error('测试批次处理失败:', error);
          return new Response(JSON.stringify({
            ok: false,
            error: error.message,
            stack: error.stack
          }), { 
            status: 500, 
            headers: { "content-type": "application/json" }
          });
        }
      }

      // 专门调试 itch.io 的处理
      if (path === "/admin/debug-itch" && request.method === "POST") {
        if (!(await auth(request, env))) return new Response("unauthorized", { status: 401 });
        
        try {
          const testUrl = 'https://itch.io/sitemap.xml';
          const domain = 'itch.io';
          
          console.log(`🧪 专门调试 itch.io: ${testUrl}`);
          
          // 步骤1: 清除更新标记，强制重新下载 
          const lastUpdateKey = `last_update_${domain}`;
          await env.SITEMAP_STORAGE.delete(lastUpdateKey);
          console.log(`🗑️ 已清除 ${domain} 的更新标记`);
          
          // 步骤2: 下载sitemap内容
          const response = await fetch(testUrl, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            }
          });
          
          if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
          }
          
          const content = await response.text();
          console.log(`📄 下载成功，内容长度: ${content.length}`);
          console.log(`📄 内容前500字符: ${content.substring(0, 500)}`);
          
          // 步骤3: 测试XML解析
          const { extractURLs } = await import('./services/xml-parser.js');
          console.log(`🚀 开始测试extractURLs解析`);
          
          const urls = await extractURLs(content, false, true); // 启用完整合并
          console.log(`✅ 解析结果: ${urls.length} 个URL`);
          
          if (urls.length > 0) {
            console.log(`📝 前5个URL示例: ${urls.slice(0, 5).join(', ')}`);
          }
          
          // 步骤4: 测试addFeed方法
          console.log(`🔧 测试RSS管理器的addFeed方法`);
          const addResult = await rssManager.addFeed(testUrl);
          console.log(`📋 addFeed结果:`, addResult);
          
          // 步骤5: 检查快照
          const todayDate = rssManager.getTodayDate();
          const todaySnapshot = await rssManager.getDailySnapshot(domain, todayDate);
          
          return new Response(JSON.stringify({
            ok: true,
            testUrl: testUrl,
            domain: domain,
            contentLength: content.length,
            contentSample: content.substring(0, 500),
            parseResult: {
              urlCount: urls.length,
              sampleUrls: urls.slice(0, 10)
            },
            addFeedResult: addResult,
            finalSnapshot: todaySnapshot ? {
              count: todaySnapshot.urls?.length || 0,
              timestamp: todaySnapshot.timestamp
            } : null,
            isIndexFile: content.includes('<sitemapindex') || content.includes('<sitemap>'),
            hasUrlTags: content.includes('<url>'),
            hasLocTags: content.includes('<loc>')
          }), { headers: { "content-type": "application/json" }});
          
        } catch (error) {
          console.error('调试itch.io失败:', error);
          return new Response(JSON.stringify({
            ok: false,
            error: error.message,
            stack: error.stack
          }), { 
            status: 500, 
            headers: { "content-type": "application/json" }
          });
        }
      }
    }

    // === 健康检查 ===
    if (path === '/health') {
      return new Response(JSON.stringify({
        status: 'healthy',
        timestamp: new Date().toISOString(),
        service: 'site-bot',
        version: '1.0.0'
      }), { headers: { 'Content-Type': 'application/json' } });
    }

    // === 手动触发监控 ===
    if (path === '/monitor' && request.method === 'POST') {
      ctx.waitUntil(performScheduledMonitoring(env));
      return new Response(JSON.stringify({
        status: 'success',
        message: '监控任务已启动',
        timestamp: new Date().toISOString()
      }), { headers: { 'Content-Type': 'application/json' } });
    }

    // === Telegram Webhook ===
    if (path === '/webhook/telegram' && request.method === 'POST') {
      const update = await request.json();
      const result = await handleTelegramUpdate(update, rssManager);
      return new Response(JSON.stringify(result), { headers: { 'Content-Type': 'application/json' } });
    }

    // === Discord Webhook ===
    if (path === '/webhook/discord' && request.method === 'POST') {
      const interaction = await request.json();
      const result = await handleDiscordInteraction(interaction, rssManager);
      return new Response(JSON.stringify(result), { headers: { 'Content-Type': 'application/json' } });
    }

    // === API sitemap深度测试 ===
    if (path === '/api/deep-test-sitemap' && request.method === 'POST') {
      try {
        const { url } = await request.json();
        
        if (!url) {
          return new Response(JSON.stringify({ 
            success: false, 
            message: '缺少URL参数' 
          }), { headers: { 'content-type': 'application/json' } });
        }
        
        // 验证URL格式
        try {
          new URL(url);
        } catch (e) {
          return new Response(JSON.stringify({ 
            success: false, 
            message: 'URL格式无效' 
          }), { headers: { 'content-type': 'application/json' } });
        }
        
        // 设置超时保护 - 20秒
        const timeoutPromise = new Promise((_, reject) => {
          setTimeout(() => reject(new Error('操作超时（20秒）')), 20000);
        });
        
        const testPromise = (async () => {
          // 下载sitemap内容
          const testResponse = await fetch(url, { 
            method: 'GET',
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            }
          });
          
          if (!testResponse.ok) {
            return { 
              success: false, 
              status: testResponse.status, 
              message: `HTTP ${testResponse.status}` 
            };
          }
          
          // 获取内容并检查大小
          let content = await testResponse.text();
          const contentLength = content.length;
          
          // 限制内容大小 - 最大5MB
          if (contentLength > 5 * 1024 * 1024) {
            return { 
              success: false, 
              status: testResponse.status, 
              message: `文件过大 (${Math.round(contentLength/1024/1024)}MB)，跳过解析` 
            };
          }
          
          if (contentLength === 0) {
            return { 
              success: false, 
              status: testResponse.status, 
              message: 'Sitemap文件为空' 
            };
          }
          
          // 尝试解析sitemap
          try {
            const { extractURLs } = await import('./services/xml-parser.js');
            const urls = await extractURLs(content, false, true); // 启用完整合并模式
            
            if (urls && urls.length > 0) {
              return { 
                success: true, 
                status: testResponse.status, 
                message: `✅ 解析成功，包含 ${urls.length.toLocaleString()} 个URL`,
                urlCount: urls.length,
                fileSize: contentLength,
                sampleUrls: urls.slice(0, 5) // 返回前5个URL作为示例
              };
            } else {
              return { 
                success: false, 
                status: testResponse.status, 
                message: '❌ Sitemap文件无法解析或不包含有效URL' 
              };
            }
          } catch (parseError) {
            return { 
              success: false, 
              status: testResponse.status, 
              message: `❌ XML解析失败: ${parseError.message}` 
            };
          }
        })();
        
        // 使用Promise.race实现超时
        const result = await Promise.race([testPromise, timeoutPromise]);
        
        return new Response(JSON.stringify(result), { 
          headers: { 'content-type': 'application/json' } 
        });
        
      } catch (error) {
        return new Response(JSON.stringify({ 
          success: false, 
          status: 0, 
          message: error.message 
        }), { headers: { 'content-type': 'application/json' } });
      }
    }

    // === API sitemap测试 ===
    if (path === '/api/test-sitemap' && request.method === 'POST') {
      try {
        const { url } = await request.json();
        
        if (!url) {
          return new Response(JSON.stringify({ 
            success: false, 
            message: '缺少URL参数' 
          }), { headers: { 'content-type': 'application/json' } });
        }
        
        // 验证URL格式
        try {
          new URL(url);
        } catch (e) {
          return new Response(JSON.stringify({ 
            success: false, 
            message: 'URL格式无效' 
          }), { headers: { 'content-type': 'application/json' } });
        }
        
        // 简化测试：只检查基本访问和内容类型
        const testResponse = await fetch(url, { 
          method: 'HEAD', // 使用HEAD请求减少资源消耗
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
          }
        });
        
        if (!testResponse.ok) {
          return new Response(JSON.stringify({ 
            success: false, 
            status: testResponse.status, 
            message: `HTTP ${testResponse.status}` 
          }), { headers: { 'content-type': 'application/json' } });
        }
        
        // 检查内容类型
        const contentType = testResponse.headers.get('content-type') || '';
        const contentLength = testResponse.headers.get('content-length') || 'unknown';
        
        // 基于内容类型判断
        if (contentType.includes('xml') || contentType.includes('text') || url.includes('.xml')) {
          return new Response(JSON.stringify({ 
            success: true, 
            status: testResponse.status, 
            message: `✅ Sitemap可访问 (${contentLength} bytes)`,
            contentType: contentType,
            contentLength: contentLength
          }), { headers: { 'content-type': 'application/json' } });
        } else {
          return new Response(JSON.stringify({ 
            success: false, 
            status: testResponse.status, 
            message: `❌ 不是XML文件 (类型: ${contentType})` 
          }), { headers: { 'content-type': 'application/json' } });
        }
        
      } catch (error) {
        return new Response(JSON.stringify({ 
          success: false, 
          status: 0, 
          message: error.message 
        }), { headers: { 'content-type': 'application/json' } });
      }
    }

    // === API 14日URL统计 ===
    if (path === '/api/url-stats-14days' && request.method === 'GET') {
      try {
        const feeds = await getFeeds(env);
        const dailyStats = [];
        let currentTotal = 0;
        
        // 获取最近14天的数据
        for (let i = 0; i < 14; i++) {
          const date = new Date();
          date.setDate(date.getDate() - i);
          const dateStr = date.toISOString().split('T')[0];
          const dateKey = date.toISOString().split('T')[0].replace(/-/g, '');
          
          let dayTotalUrls = 0;
          let dayNewUrls = 0;
          
          // 计算当天所有网站的URL总数
          for (const feedUrl of feeds) {
            try {
              const domain = new URL(feedUrl).hostname;
              
              // 获取当天快照
              const todaySnapshot = await rssManager.getDailySnapshot(domain, dateKey);
              if (todaySnapshot && todaySnapshot.urls) {
                dayTotalUrls += todaySnapshot.urls.length;
                
                // 如果不是第一天，计算新增数量
                if (i < 13) {
                  const prevDate = new Date(date);
                  prevDate.setDate(prevDate.getDate() - 1);
                  const prevDateKey = prevDate.toISOString().split('T')[0].replace(/-/g, '');
                  
                  const prevSnapshot = await rssManager.getDailySnapshot(domain, prevDateKey);
                  if (prevSnapshot && prevSnapshot.urls) {
                    // 计算新增URL（今天有，昨天没有的）
                    const prevUrlSet = new Set(prevSnapshot.urls);
                    const newUrlsForSite = todaySnapshot.urls.filter(url => !prevUrlSet.has(url));
                    dayNewUrls += newUrlsForSite.length;
                  } else {
                    // 如果没有昨天的快照，认为今天所有URL都是新增
                    dayNewUrls += todaySnapshot.urls.length;
                  }
                }
              }
            } catch (error) {
              console.warn('处理网站统计失败:', feedUrl, error);
            }
          }
          
          // 记录今天的总数（用于显示当前总量）
          if (i === 0) {
            currentTotal = dayTotalUrls;
          }
          
          dailyStats.unshift({
            date: dateStr,
            totalUrls: dayTotalUrls,
            newUrls: i === 13 ? 0 : dayNewUrls // 最早的一天不显示新增
          });
        }
        
        return new Response(JSON.stringify({
          success: true,
          dailyStats: dailyStats,
          currentTotal: currentTotal
        }), { headers: { 'content-type': 'application/json' } });
        
      } catch (error) {
        return new Response(JSON.stringify({
          success: false,
          error: error.message
        }), { headers: { 'content-type': 'application/json' } });
      }
    }

    // === API 今日新增报告 ===
    if (path === '/api/daily-new-report' && request.method === 'POST') {
      try {
        if (!(await auth(request, env))) return new Response("unauthorized", { status: 401 });
        
        const feeds = await getFeeds(env);
        const today = new Date();
        const todayKey = today.toISOString().split('T')[0].replace(/-/g, '');
        const yesterday = new Date(today);
        yesterday.setDate(yesterday.getDate() - 1);
        const yesterdayKey = yesterday.toISOString().split('T')[0].replace(/-/g, '');
        
        let allNewUrls = [];
        let totalNewCount = 0;
        
        for (const feedUrl of feeds) {
          try {
            const domain = new URL(feedUrl).hostname;
            
            const todaySnapshot = await rssManager.getDailySnapshot(domain, todayKey);
            const yesterdaySnapshot = await rssManager.getDailySnapshot(domain, yesterdayKey);
            
            if (todaySnapshot && todaySnapshot.urls) {
              let newUrls = [];
              if (yesterdaySnapshot && yesterdaySnapshot.urls) {
                // 使用Set优化性能
                const yesterdayUrlSet = new Set(yesterdaySnapshot.urls);
                newUrls = todaySnapshot.urls.filter(url => !yesterdayUrlSet.has(url));
              } else {
                newUrls = todaySnapshot.urls; // 如果没有昨天的数据，所有URL都算新增
              }
              
              if (newUrls.length > 0) {
                allNewUrls.push({
                  domain: domain,
                  newUrls: newUrls,
                  count: newUrls.length
                });
                totalNewCount += newUrls.length;
              }
            }
          } catch (error) {
            console.warn('处理网站新增失败:', feedUrl, error);
          }
        }
        
        // 生成邮件内容
        const subject = '📅 今日新增URL报告 - ' + totalNewCount + ' 个新增';
        const html = generateDailyNewReportHTML({
          date: today.toISOString().split('T')[0],
          totalNewUrls: totalNewCount,
          siteReports: allNewUrls
        });
        
        await sendEmail(env, subject, html);
        
        return new Response(JSON.stringify({
          success: true,
          message: '今日新增报告发送成功',
          newUrlsCount: totalNewCount,
          sitesWithNew: allNewUrls.length
        }), { headers: { 'content-type': 'application/json' } });
        
      } catch (error) {
        return new Response(JSON.stringify({
          success: false,
          error: error.message
        }), { headers: { 'content-type': 'application/json' } });
      }
    }

    // === API 网站统计信息 ===
    if (path === '/api/site-stats' && request.method === 'GET') {
      const siteUrl = url.searchParams.get('url');
      if (!siteUrl) {
        return new Response(JSON.stringify({ error: 'missing url parameter' }), 
          { status: 400, headers: { 'content-type': 'application/json' } });
      }
      
      try {
        const domain = new URL(siteUrl).hostname;
        const todayKey = new Date().toISOString().split('T')[0].replace(/-/g, '');
        
        // 获取今日快照数据
        const snapshot = await rssManager.getDailySnapshot(domain, todayKey);
        const urlCount = snapshot && snapshot.urls ? snapshot.urls.length : 0;
        
        // 获取最后更新时间
        const lastUpdateKey = `last_update_${domain}`;
        const lastUpdate = await env.SITEMAP_STORAGE.get(lastUpdateKey) || '未更新';
        
        return new Response(JSON.stringify({
          success: true,
          domain: domain,
          url: siteUrl,
          urlCount: urlCount,
          lastUpdate: lastUpdate,
          hasData: urlCount > 0
        }), { headers: { 'content-type': 'application/json' } });
        
      } catch (error) {
        return new Response(JSON.stringify({
          success: false,
          error: error.message,
          urlCount: 0,
          lastUpdate: '错误'
        }), { headers: { 'content-type': 'application/json' } });
      }
    }

    // === API 状态 ===
    if (path === '/api/status') {
      const feeds = await getFeeds(env); // 用我们自己的订阅列表
      return new Response(JSON.stringify({
        status: 'running',
        feeds,
        timestamp: new Date().toISOString()
      }), { headers: { 'Content-Type': 'application/json' } });
    }

    // === 默认响应 ===
    return new Response(JSON.stringify({
      message: 'Site Bot API - 智能批次监控系统',
      endpoints: [
        '/admin - 可视化管理面板',
        '/health - 健康检查',
        '/webhook/telegram - Telegram Webhook',
        '/webhook/discord - Discord Webhook',
        '/api/status - API 状态',
        '/admin/rss/add?url=...&token=... (POST) - 添加订阅',
        '/admin/rss/del?url=...&token=... (POST) - 删除订阅',
        '/admin/rss/list?token=... (GET) - 查看订阅',
        '/admin/rss/last24h?token=... (GET) - 查看24h新增',
        '/admin/test-email?token=... (POST) - 测试邮件',
        '/admin/send-daily-report?token=... (POST) - 发送每日报告',
        '/admin/test-batch?batch=1&token=... (POST) - 测试批次处理'
      ],
      monitoringInfo: {
        batchSize: 5,
        totalBatches: 6,
        scheduleInterval: '2小时轮询',
        maxWebsites: 30
      },
      timestamp: new Date().toISOString()
    }), { headers: { 'Content-Type': 'application/json' } });

  } catch (error) {
    console.error('处理请求失败:', error);
    return new Response(JSON.stringify({
      error: 'Internal Server Error',
      message: error.message,
      timestamp: new Date().toISOString()
    }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
}

// Cloudflare Workers 事件处理器
export default {
  // 处理 HTTP 请求
  async fetch(request, env, ctx) {
    if (!rssManager) {
      try {
        initializeApp(env);
      } catch (error) {
        return new Response(JSON.stringify({
          error: 'Initialization Failed',
          message: error.message
        }), { status: 500, headers: { 'Content-Type': 'application/json' } });
      }
    }
    return await handleRequest(request, env, ctx);
  },

  // 定时任务触发器
  async scheduled(event, env, ctx) {
    console.log('⏰ 收到定时任务触发', event.cron);

    if (!rssManager) {
      try {
        initializeApp(env);
      } catch (error) {
        console.error('❌ 初始化失败:', error);
        return;
      }
    }

    // 确定批次号
    const batchNumber = getCronBatchNumber(event.cron);
    
    if (batchNumber >= 1 && batchNumber <= 6) {
      // 执行批次监控
      await performBatchMonitoring(env, batchNumber);
      return;
    }

    // 每天 20:00 UTC（北京时间 04:00）：仅生成报告数据，不自动发送邮件  
    if (batchNumber === 0) {
      try {
        console.log('🕐 开始生成每日报告数据...');
        const reportData = await rssManager.generateDailyReport();
        
        console.log('✅ 每日报告数据生成完成，不自动发送邮件（需手动触发）');
        console.log(`📈 统计概览: ${reportData.feedsWithUpdates}/${reportData.totalFeeds} 个网站有更新，共 ${reportData.totalNewUrls} 个新URL`);
        
        // 清理旧的 24h 缓冲数据
        await env.SITEMAP_STORAGE.delete(DAILY_KEY);
        
      } catch (error) {
        console.error('❌ 生成每日报告数据失败:', error);
      }
    } else {
      console.warn(`⚠️ 未识别的定时任务: ${event.cron}`);
    }
  }
};
