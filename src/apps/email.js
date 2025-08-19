// src/apps/email.js - Resend 版本（无需 SPF）
export async function sendEmail(env, subject, html) {
  const key = env.RESEND_API_KEY;
  if (!key) throw new Error("Missing RESEND_API_KEY");
  
  // 添加短暂延时，避免速率限制
  await new Promise(resolve => setTimeout(resolve, 100));

  // 如果没有配置你自己的发件人，使用 Resend 的默认发件人（免验证）
  // 想用你自己的域名发件，需要在 Resend 后台验证该域名，并把 EMAIL_FROM 设为该域的地址
  const from = env.EMAIL_FROM || "Site Bot <onboarding@resend.dev>";
  const to = env.EMAIL_TO;
  if (!to) throw new Error("Missing EMAIL_TO");

  const payload = { from, to, subject, html };

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "authorization": `Bearer ${key}`,
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Resend failed: ${res.status} ${text}`);
  }
}

/**
 * 格式化URL数量显示
 * @param {number} count - URL数量
 * @param {string[]} urls - URL列表
 * @returns {string} 格式化后的显示文本
 */
function formatUrlCount(count, urls) {
  return count.toLocaleString();
}

/**
 * 生成每日报告的HTML模板
 * @param {Object} reportData - 报告数据
 * @returns {string} HTML内容
 */
export function generateDailyReportHTML(reportData) {
  const formatDate = (dateStr) => {
    if (dateStr.length === 8) {
      // YYYYMMDD -> YYYY-MM-DD
      return `${dateStr.slice(0,4)}-${dateStr.slice(4,6)}-${dateStr.slice(6,8)}`;
    }
    return dateStr;
  };

  const reportDate = formatDate(reportData.reportDate);
  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const formattedYesterday = yesterdayDate.toISOString().split('T')[0];

  // 分类报告数据
  const updatedFeeds = reportData.feedReports.filter(feed => feed.hasUpdates && !feed.error);
  const unchangedFeeds = reportData.feedReports.filter(feed => !feed.hasUpdates && !feed.error);
  const errorFeeds = reportData.feedReports.filter(feed => feed.error);

  return `
<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>每日Sitemap监控报告</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif;
      line-height: 1.6;
      color: #333;
      max-width: 800px;
      margin: 0 auto;
      padding: 20px;
      background-color: #f8f9fa;
    }
    .container {
      background: white;
      border-radius: 8px;
      padding: 30px;
      box-shadow: 0 2px 4px rgba(0,0,0,0.1);
    }
    h1 {
      color: #2c3e50;
      text-align: center;
      border-bottom: 3px solid #3498db;
      padding-bottom: 10px;
      margin-bottom: 30px;
    }
    .summary {
      background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
      color: white;
      padding: 20px;
      border-radius: 8px;
      margin-bottom: 30px;
    }
    .summary-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 15px;
      margin-top: 15px;
    }
    .summary-item {
      text-align: center;
      background: rgba(255,255,255,0.1);
      padding: 15px;
      border-radius: 6px;
    }
    .summary-number {
      font-size: 24px;
      font-weight: bold;
      display: block;
    }
    .section {
      margin: 30px 0;
    }
    .section-title {
      color: #2c3e50;
      font-size: 20px;
      margin-bottom: 15px;
      padding-left: 15px;
      border-left: 4px solid #3498db;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 15px;
      border-radius: 8px;
      overflow: hidden;
      box-shadow: 0 2px 4px rgba(0,0,0,0.1);
    }
    th, td {
      padding: 12px 15px;
      text-align: left;
      border-bottom: 1px solid #ddd;
    }
    th {
      background: #34495e;
      color: white;
      font-weight: 600;
    }
    tr:hover {
      background-color: #f5f5f5;
    }
    .status-updated {
      color: #27ae60;
      font-weight: bold;
    }
    .status-unchanged {
      color: #7f8c8d;
    }
    .status-error {
      color: #e74c3c;
    }
    .new-urls {
      margin-top: 10px;
      padding: 15px;
      background: #f8f9fa;
      border-radius: 6px;
      font-size: 11px;
      max-height: 400px;
      overflow-y: auto;
      border: 1px solid #dee2e6;
    }
    .new-urls a {
      color: #2563eb;
      text-decoration: none;
      display: block;
      padding: 4px 8px;
      margin: 2px 0;
      background: white;
      border-radius: 3px;
      border-left: 3px solid #2563eb;
      word-break: break-all;
      transition: background-color 0.2s;
    }
    .new-urls a:hover {
      background-color: #eff6ff;
      text-decoration: underline;
    }
    .new-urls::-webkit-scrollbar {
      width: 8px;
    }
    .new-urls::-webkit-scrollbar-track {
      background: #f1f1f1;
      border-radius: 4px;
    }
    .new-urls::-webkit-scrollbar-thumb {
      background: #c1c1c1;
      border-radius: 4px;
    }
    .new-urls::-webkit-scrollbar-thumb:hover {
      background: #a8a8a8;
    }
    .footer {
      margin-top: 40px;
      text-align: center;
      color: #7f8c8d;
      font-size: 14px;
      border-top: 1px solid #ecf0f1;
      padding-top: 20px;
    }
    .emoji {
      font-size: 18px;
      margin-right: 8px;
    }
  </style>
</head>
<body>
  <div class="container">
    <h1><span class="emoji">📊</span>每日Sitemap监控报告</h1>
    
    <div class="summary">
      <h2 style="margin: 0 0 15px 0; text-align: center;">📈 监控概览 - ${reportDate}</h2>
      <div class="summary-grid">
        <div class="summary-item">
          <span class="summary-number">${reportData.totalFeeds}</span>
          <span>监控网站总数</span>
        </div>
        <div class="summary-item">
          <span class="summary-number">${reportData.feedsWithUpdates}</span>
          <span>有更新的网站</span>
        </div>
        <div class="summary-item">
          <span class="summary-number">${reportData.totalNewUrls}</span>
          <span>总新增URL</span>
        </div>
        <div class="summary-item">
          <span class="summary-number">${unchangedFeeds.length}</span>
          <span>无变化网站</span>
        </div>
      </div>
    </div>

    ${updatedFeeds.length > 0 ? `
    <div class="section">
      <h2 class="section-title"><span class="emoji">🔄</span>有更新的网站 (${updatedFeeds.length}个)</h2>
      <table>
        <thead>
          <tr>
            <th>网站域名</th>
            <th>昨天URL数</th>
            <th>今天URL数</th>
            <th>新增数量</th>
            <th>新增URL</th>
          </tr>
        </thead>
        <tbody>
          ${updatedFeeds.map(feed => `
          <tr>
            <td><strong>${feed.domain}</strong></td>
            <td>${formatUrlCount(feed.yesterdayCount, feed.yesterdayUrls)}</td>
            <td class="status-updated">${formatUrlCount(feed.todayCount, feed.todayUrls)}</td>
            <td class="status-updated">+${feed.newUrlsCount}</td>
            <td>
              ${feed.newUrls.length > 0 ? `
              <div class="new-urls">
                ${feed.newUrls.map(url => 
                  `<a href="${url}" target="_blank">${url}</a>`
                ).join('')}
                <div style="color: #2c3e50; margin-top: 15px; font-weight: bold; background: #e3f2fd; padding: 8px; text-align: center; border-radius: 4px; border: 1px solid #bbdefb;">
                  📊 总计 ${feed.newUrls.length} 个新增URL
                </div>
              </div>
              ` : '无新增'}
            </td>
          </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
    ` : ''}

    ${unchangedFeeds.length > 0 ? `
    <div class="section">
      <h2 class="section-title"><span class="emoji">✅</span>无变化的网站 (${unchangedFeeds.length}个)</h2>
      <table>
        <thead>
          <tr>
            <th>网站域名</th>
            <th>昨天URL数</th>
            <th>今天URL数</th>
            <th>状态</th>
          </tr>
        </thead>
        <tbody>
          ${unchangedFeeds.map(feed => `
          <tr>
            <td><strong>${feed.domain}</strong></td>
            <td class="status-unchanged">${formatUrlCount(feed.yesterdayCount, feed.yesterdayUrls)}</td>
            <td class="status-unchanged">${formatUrlCount(feed.todayCount, feed.todayUrls)}</td>
            <td class="status-unchanged">无变化</td>
          </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
    ` : ''}

    ${errorFeeds.length > 0 ? `
    <div class="section">
      <h2 class="section-title"><span class="emoji">❌</span>检查失败的网站 (${errorFeeds.length}个)</h2>
      <table>
        <thead>
          <tr>
            <th>网站域名</th>
            <th>错误信息</th>
          </tr>
        </thead>
        <tbody>
          ${errorFeeds.map(feed => `
          <tr>
            <td><strong>${feed.domain}</strong></td>
            <td class="status-error">${feed.error}</td>
          </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
    ` : ''}

    <div class="footer">
      <p>📅 报告时间：${new Date().toLocaleString('zh-CN', {timeZone: 'Asia/Shanghai'})}</p>
      <p>🤖 Site Bot 自动生成 | 对比周期：${formattedYesterday} vs ${reportDate}</p>
    </div>
  </div>
</body>
</html>`;
}

/**
 * 发送每日报告邮件
 * @param {Object} env - 环境变量
 * @param {Object} reportData - 报告数据
 * @returns {Promise<void>}
 */
export async function sendDailyReport(env, reportData) {
  try {
    const subject = `📊 每日Sitemap监控报告 - ${reportData.feedsWithUpdates}/${reportData.totalFeeds} 个网站有更新`;
    const html = generateDailyReportHTML(reportData);
    
    await sendEmail(env, subject, html);
    console.log('每日报告邮件发送成功');
  } catch (error) {
    console.error('发送每日报告邮件失败:', error);
    throw error;
  }
}
