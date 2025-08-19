/**
 * RSS 管理器
 * 对应原 Python 项目的 services/rss/manager.py
 * 使用 Cloudflare KV 存储替代文件系统
 */

import { parseXML, extractURLs } from './xml-parser.js';

export class RSSManager {
  constructor(kvStorage) {
    this.kv = kvStorage;
    this.feedsKey = 'ADMIN_FEEDS'; // 与前端保持一致
  }

  /**
   * 获取所有监控的 feeds
   * @returns {Promise<string[]>} feeds 列表
   */
  async getFeeds() {
    try {
      const feedsJson = await this.kv.get(this.feedsKey);
      return feedsJson ? JSON.parse(feedsJson) : [];
    } catch (error) {
      console.error('读取 feeds 失败:', error);
      return [];
    }
  }

  /**
   * 下载并保存 sitemap 文件
   * @param {string} url - sitemap 的 URL
   * @returns {Promise<Object>} 结果对象
   */
  async downloadSitemap(url) {
    try {
      console.log(`尝试下载 sitemap: ${url}`);

      const domain = new URL(url).hostname;
      const today = new Date().toISOString().split('T')[0].replace(/-/g, '');

      // 检查今天是否已经更新过
      const lastUpdateKey = `last_update_${domain}`;
      const lastUpdate = await this.kv.get(lastUpdateKey);

      if (lastUpdate === today) {
        // 今天已经更新过，比较现有文件
        const currentContent = await this.kv.get(`sitemap_current_${domain}`);
        const latestContent = await this.kv.get(`sitemap_latest_${domain}`);

        if (currentContent && latestContent) {
          const newUrls = await this.compareSitemaps(currentContent, latestContent);
          return {
            success: true,
            errorMsg: "今天已经更新过此sitemap, 但没发送",
            datedFile: null,
            newUrls
          };
        }

        return {
          success: true,
          errorMsg: "今天已经更新过此sitemap",
          datedFile: null,
          newUrls: []
        };
      }

      // 下载新文件
      const headers = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
      };

      const response = await fetch(url, {
        method: 'GET',
        headers,
        cf: { cacheTtl: 300 } // 缓存5分钟
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      let newContent;
      if (url.endsWith('.gz')) {
        console.log(`解压 gzipped sitemap: ${url}`);
        if (!response.body) {
          throw new Error('Response body is null, cannot decompress.');
        }
        const decompressionStream = new DecompressionStream('gzip');
        const decompressedStream = response.body.pipeThrough(decompressionStream);
        newContent = await new Response(decompressedStream).text();
      } else {
        newContent = await response.text();
      }

      let newUrls = [];

      // 如果存在 current 文件，比较差异
      const currentContent = await this.kv.get(`sitemap_current_${domain}`);
      if (currentContent) {
        newUrls = await this.compareSitemaps(newContent, currentContent);
        // 将 current 移动到 latest
        await this.kv.put(`sitemap_latest_${domain}`, currentContent);
      }

      // 保存新文件
      await this.kv.put(`sitemap_current_${domain}`, newContent);
      await this.kv.put(`sitemap_dated_${domain}_${today}`, newContent);

      // 解析URL并保存每日快照（使用采样模式，节省资源）
      console.log(`开始解析sitemap内容，长度: ${newContent.length} 字符`);
      const currentUrls = await extractURLs(newContent, false, false); // 使用采样模式，避免完整合并
      console.log(`解析完成，提取到 ${currentUrls.length} 个URL`);
      console.log(`前3个URL示例: ${currentUrls.slice(0, 3).join(', ')}`);
      console.log(`URL类型检查: ${typeof currentUrls}, 是否为数组: ${Array.isArray(currentUrls)}`);
      
      // 过滤掉特殊标记，只保留真实的HTTP URL
      const realUrls = currentUrls.filter(url => url && typeof url === 'string' && url.startsWith('http'));
      console.log(`过滤后的真实URL数量: ${realUrls.length}`);
      
      await this.saveDailySnapshot(domain, realUrls, today);

      // 更新最后更新日期
      await this.kv.put(lastUpdateKey, today);

      console.log(`sitemap 已保存到 KV: ${domain}`);
      return {
        success: true,
        errorMsg: "",
        datedFile: `sitemap_dated_${domain}_${today}`,
        newUrls
      };

    } catch (error) {
      console.error(`下载 sitemap 失败: ${url}`, error);
      return {
        success: false,
        errorMsg: `下载失败: ${error.message}`,
        datedFile: null,
        newUrls: []
      };
    }
  }

  /**
   * 添加 sitemap 监控
   * @param {string} url - sitemap 的 URL
   * @returns {Promise<Object>} 结果对象
   */
  async addFeed(url) {
    try {
      console.log(`尝试添加 sitemap 监控: ${url}`);

      // 验证是否已存在
      const feeds = await this.getFeeds();
      if (!feeds.includes(url)) {
        // 如果是新的 feed，先尝试下载
        const result = await this.downloadSitemap(url);
        if (!result.success) {
          return result;
        }

        // 添加到监控列表
        feeds.push(url);
        await this.kv.put(this.feedsKey, JSON.stringify(feeds));
        console.log(`成功添加 sitemap 监控: ${url}`);
        return {
          ...result,
          errorMsg: result.errorMsg || "成功添加"
        };
      } else {
        // 如果 feed 已存在，仍然尝试下载（可能是新的一天）
        const result = await this.downloadSitemap(url);
        if (!result.success) {
          return result;
        }
        return {
          ...result,
          errorMsg: "已存在的feed更新成功"
        };
      }

    } catch (error) {
      console.error(`添加 sitemap 监控失败: ${url}`, error);
      return {
        success: false,
        errorMsg: `添加失败: ${error.message}`,
        datedFile: null,
        newUrls: []
      };
    }
  }

  /**
   * 删除 RSS 订阅
   * @param {string} url - RSS 订阅链接
   * @returns {Promise<Object>} 结果对象
   */
  async removeFeed(url) {
    try {
      console.log(`尝试删除 RSS 订阅: ${url}`);
      const feeds = await this.getFeeds();

      if (!feeds.includes(url)) {
        console.warn(`RSS 订阅不存在: ${url}`);
        return {
          success: false,
          errorMsg: "该RSS订阅不存在"
        };
      }

      // 从订阅列表中移除
      feeds.splice(feeds.indexOf(url), 1);
      await this.kv.put(this.feedsKey, JSON.stringify(feeds));

      // 清理相关的KV数据
      const domain = new URL(url).hostname;
      await this.cleanupFeedData(domain);

      console.log(`成功删除 RSS 订阅和相关数据: ${url}`);
      return {
        success: true,
        errorMsg: ""
      };

    } catch (error) {
      console.error(`删除 RSS 订阅失败: ${url}`, error);
      return {
        success: false,
        errorMsg: `删除失败: ${error.message}`
      };
    }
  }

  /**
   * 清理指定域名的所有相关数据
   * @param {string} domain - 域名
   */
  async cleanupFeedData(domain) {
    try {
      const keysToDelete = [
        `sitemap_current_${domain}`,
        `last_update_${domain}`,
        `sitemap_latest_${domain}`
      ];

      // 删除基础数据
      for (const key of keysToDelete) {
        await this.kv.delete(key);
        console.log(`删除KV数据: ${key}`);
      }

      // 删除历史快照数据 - 获取所有相关的dated和daily_snapshot keys
      const allKeys = await this.kv.list();
      const relatedKeys = allKeys.keys
        .filter(keyObj => {
          const keyName = keyObj.name;
          return keyName.includes(`_${domain}_`) && 
                 (keyName.startsWith('sitemap_dated_') || keyName.startsWith('daily_snapshot_'));
        })
        .map(keyObj => keyObj.name);

      // 批量删除历史数据
      for (const key of relatedKeys) {
        await this.kv.delete(key);
        console.log(`删除历史KV数据: ${key}`);
      }

      console.log(`完成清理域名 ${domain} 的所有数据，共删除 ${keysToDelete.length + relatedKeys.length} 个KV记录`);
    } catch (error) {
      console.error(`清理域名数据失败: ${domain}`, error);
    }
  }

  /**
   * 比较新旧 sitemap，返回新增的 URL 列表
   * @param {string} currentContent - 当前 sitemap 内容
   * @param {string} oldContent - 旧的 sitemap 内容
   * @returns {string[]} 新增的 URL 列表
   */
  async compareSitemaps(currentContent, oldContent) {
    try {
      const currentUrls = await extractURLs(currentContent, false, false); // 使用采样模式
      const oldUrls = await extractURLs(oldContent, false, false); // 使用采样模式

      const newUrls = currentUrls.filter(url => !oldUrls.includes(url));
      console.log(`发现 ${newUrls.length} 个新 URL`);
      return newUrls;

    } catch (error) {
      console.error(`比较 sitemap 失败:`, error);
      return [];
    }
  }

  /**
   * 获取 sitemap 内容
   * @param {string} domain - 域名
   * @param {string} type - 类型 (current, latest, dated)
   * @param {string} date - 日期 (可选，用于 dated 类型)
   * @returns {Promise<string|null>} sitemap 内容
   */
  async getSitemapContent(domain, type = 'current', date = null) {
    try {
      let key;
      switch (type) {
        case 'current':
          key = `sitemap_current_${domain}`;
          break;
        case 'latest':
          key = `sitemap_latest_${domain}`;
          break;
        case 'dated':
          if (!date) {
            date = new Date().toISOString().split('T')[0].replace(/-/g, '');
          }
          key = `sitemap_dated_${domain}_${date}`;
          break;
        default:
          throw new Error(`未知的 sitemap 类型: ${type}`);
      }

      return await this.kv.get(key);
    } catch (error) {
      console.error(`获取 sitemap 内容失败:`, error);
      return null;
    }
  }

  /**
   * 保存每日快照数据
   * @param {string} domain - 域名
   * @param {string[]} urls - URL列表
   * @param {string} date - 日期 (YYYYMMDD格式)
   * @returns {Promise<void>}
   */
  async saveDailySnapshot(domain, urls, date = null) {
    try {
      if (!date) {
        date = new Date().toISOString().split('T')[0].replace(/-/g, '');
      }
      
      const snapshotData = {
        urls: urls,
        count: urls.length,
        timestamp: new Date().toISOString(),
        domain: domain
      };
      
      const key = `daily_snapshot_${domain}_${date}`;
      await this.kv.put(key, JSON.stringify(snapshotData), {
        expirationTtl: 30 * 24 * 60 * 60 // 30天过期
      });
      
      console.log(`已保存每日快照: ${key}, 包含 ${urls.length} 个URL`);
    } catch (error) {
      console.error(`保存每日快照失败:`, error);
    }
  }

  /**
   * 获取每日快照数据
   * @param {string} domain - 域名
   * @param {string} date - 日期 (YYYYMMDD格式)
   * @returns {Promise<Object|null>} 快照数据
   */
  async getDailySnapshot(domain, date) {
    try {
      const key = `daily_snapshot_${domain}_${date}`;
      const data = await this.kv.get(key);
      return data ? JSON.parse(data) : null;
    } catch (error) {
      console.error(`获取每日快照失败:`, error);
      return null;
    }
  }

  /**
   * 获取昨天的日期字符串
   * @returns {string} YYYYMMDD格式的昨天日期
   */
  getYesterdayDate() {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    return yesterday.toISOString().split('T')[0].replace(/-/g, '');
  }

  /**
   * 获取今天的日期字符串
   * @returns {string} YYYYMMDD格式的今天日期
   */
  getTodayDate() {
    return new Date().toISOString().split('T')[0].replace(/-/g, '');
  }

  /**
   * 生成每日报告数据（优化版 - 仅使用已有快照，无实时解析）
   * @returns {Promise<Object>} 报告数据
   */
  async generateDailyReport() {
    try {
      console.log('📊 开始生成每日报告（仅使用快照数据）...');
      
      const feeds = await this.getFeeds();
      const todayDate = this.getTodayDate();
      const yesterdayDate = this.getYesterdayDate();
      
      console.log(`📅 报告日期: ${todayDate}, 对比基准: ${yesterdayDate}`);
      console.log(`📋 处理 ${feeds.length} 个网站的快照数据`);
      
      const reportData = {
        reportDate: todayDate,
        totalFeeds: feeds.length,
        feedsWithUpdates: 0,
        totalNewUrls: 0,
        feedReports: []
      };

      for (const feedUrl of feeds) {
        try {
          const domain = new URL(feedUrl).hostname;
          console.log(`📊 处理域名: ${domain}`);
          
          // 获取今天和昨天的快照（仅读取，不生成）
          const todaySnapshot = await this.getDailySnapshot(domain, todayDate);
          const yesterdaySnapshot = await this.getDailySnapshot(domain, yesterdayDate);
          
          const todayUrls = todaySnapshot ? (todaySnapshot.urls || []) : [];
          const yesterdayUrls = yesterdaySnapshot ? (yesterdaySnapshot.urls || []) : [];
          
          console.log(`${domain}: 今天快照${todayUrls.length}个URL, 昨天快照${yesterdayUrls.length}个URL`);
          
          // 使用Set优化URL对比性能 (O(n) vs O(n²))
          const yesterdayUrlSet = new Set(yesterdayUrls);
          const newUrls = todayUrls.filter(url => !yesterdayUrlSet.has(url));
          
          const feedReport = {
            domain: domain,
            feedUrl: feedUrl,
            yesterdayCount: yesterdayUrls.length,
            todayCount: todayUrls.length,
            yesterdayUrls: yesterdayUrls,
            todayUrls: todayUrls,
            newUrlsCount: newUrls.length,
            newUrls: newUrls,
            hasUpdates: newUrls.length > 0,
            hasValidSnapshot: todaySnapshot !== null
          };
          
          if (feedReport.hasUpdates) {
            reportData.feedsWithUpdates++;
            reportData.totalNewUrls += newUrls.length;
          }
          
          reportData.feedReports.push(feedReport);
          console.log(`${domain}: 昨天${yesterdayUrls.length}, 今天${todayUrls.length}, 新增${newUrls.length}`);
          
        } catch (error) {
          console.error(`处理订阅源失败: ${feedUrl}`, error);
          // 添加错误报告
          reportData.feedReports.push({
            domain: new URL(feedUrl).hostname,
            feedUrl: feedUrl,
            error: error.message,
            hasUpdates: false,
            hasValidSnapshot: false
          });
        }
      }
      
      // 统计快照状态
      const validSnapshots = reportData.feedReports.filter(r => r.hasValidSnapshot).length;
      const missingSnapshots = reportData.totalFeeds - validSnapshots;
      
      console.log(`📊 每日报告生成完成:`);
      console.log(`   - 有效快照: ${validSnapshots}/${reportData.totalFeeds} 个网站`);
      console.log(`   - 缺失快照: ${missingSnapshots} 个网站`);
      console.log(`   - 有更新: ${reportData.feedsWithUpdates} 个网站`);
      console.log(`   - 总新增: ${reportData.totalNewUrls} 个URL`);
      
      return reportData;
      
    } catch (error) {
      console.error('生成每日报告失败:', error);
      throw error;
    }
  }

  /**
   * 清理过期的每日快照数据 (保留30天)
   * @returns {Promise<void>}
   */
  async cleanupOldSnapshots() {
    try {
      console.log('开始清理过期的每日快照...');
      
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - 30);
      const cutoffDateStr = cutoffDate.toISOString().split('T')[0].replace(/-/g, '');
      
      // 获取所有 keys，但由于 KV 的限制，我们只能通过 TTL 自动清理
      // 或者在每次保存时设置过期时间（已经在 saveDailySnapshot 中实现）
      
      console.log(`清理基准日期: ${cutoffDateStr} (30天前)`);
      console.log('✅ 快照数据自动过期已设置为30天，无需手动清理');
      
    } catch (error) {
      console.error('清理过期快照失败:', error);
    }
  }
} 