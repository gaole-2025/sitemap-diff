/**
 * XML 解析器
 * 用于解析 sitemap XML 文件
 */

/**
 * 解析 XML 字符串
 * @param {string} xmlString - XML 字符串
 * @returns {Document} DOM 文档对象
 */
export function parseXML(xmlString) {
  const parser = new DOMParser();
  return parser.parseFromString(xmlString, 'text/xml');
}

/**
 * 从 sitemap XML 中提取所有 URL
 * @param {string} xmlContent - sitemap XML 内容
 * @param {boolean} isSubSitemap - 是否为子sitemap（避免无限递归）
 * @param {boolean} enableFullMerge - 是否启用完整合并（调试用）
 * @returns {Promise<string[]>} URL 列表
 */
export async function extractURLs(xmlContent, isSubSitemap = false, enableFullMerge = false) {
  try {
    console.log(`===== 开始解析XML内容 =====`);
    console.log(`内容长度: ${xmlContent.length} 字符`);
    console.log(`前500字符: ${xmlContent.substring(0, 500)}`);
    
    // 检查是否是sitemap索引文件
    const isSitemapIndex = xmlContent.includes('<sitemapindex') || xmlContent.includes('<sitemap>');
    console.log(`是否为索引文件: ${isSitemapIndex}`);
    
    if (isSitemapIndex && !isSubSitemap && enableFullMerge) {
      console.log('🔍 检测到sitemap索引文件，开始完整合并模式');
      const sitemapRegex = /<sitemap>[\s\S]*?<loc>\s*([^<]+)\s*<\/loc>[\s\S]*?<\/sitemap>/gi;
      const subSitemaps = [];
      let match;
      
      while ((match = sitemapRegex.exec(xmlContent)) !== null) {
        const url = match[1].trim();
        console.log(`找到子sitemap: ${url}`);
        if (url && url.startsWith('http')) {
          subSitemaps.push(url);
        }
      }
      
      console.log(`✅ sitemap索引包含 ${subSitemaps.length} 个子sitemap，开始下载合并`);
      
      // 处理所有子sitemap，获取完整数据
      const maxSubSitemaps = subSitemaps.length;
      console.log(`处理所有 ${maxSubSitemaps} 个子sitemap`);
      
      const allUrls = [];
      
      for (let i = 0; i < maxSubSitemaps; i++) {
        const subUrl = subSitemaps[i];
        try {
          console.log(`📥 下载子sitemap ${i+1}/${maxSubSitemaps}: ${subUrl}`);
          
          const response = await fetch(subUrl, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
            },
            cf: { cacheTtl: 300 }
          });
          
          if (!response.ok) {
            console.warn(`⚠️ 子sitemap下载失败 ${subUrl}: ${response.status}`);
            continue;
          }
          
          let subContent;
          if (subUrl.endsWith('.gz')) {
            console.log(`🗜️ 解压gzip文件: ${subUrl}`);
            const decompressionStream = new DecompressionStream('gzip');
            const decompressedStream = response.body.pipeThrough(decompressionStream);
            subContent = await new Response(decompressedStream).text();
          } else {
            subContent = await response.text();
          }
          
          // 递归解析子sitemap（标记为子sitemap避免无限递归）
          const subUrls = await extractURLs(subContent, true);
          allUrls.push(...subUrls);
          
          console.log(`✅ 子sitemap ${i+1} 解析完成，获得 ${subUrls.length} 个URL`);
          console.log(`📊 当前总计: ${allUrls.length} 个URL`);
          
          // 减少延时，提高处理速度
          await new Promise(resolve => setTimeout(resolve, 100));
          
        } catch (error) {
          console.error(`❌ 处理子sitemap失败 ${subUrl}:`, error);
          continue;
        }
      }
      
      console.log(`🎯 索引文件合并完成，总共获得 ${allUrls.length} 个URL`);
      return allUrls;
    } else if (isSitemapIndex && !isSubSitemap && !enableFullMerge) {
      // 采样模式：下载第一个子sitemap，估算其余的
      console.log('📊 检测到sitemap索引文件，使用采样模式');
      const sitemapRegex = /<sitemap>[\s\S]*?<loc>\s*([^<]+)\s*<\/loc>[\s\S]*?<\/sitemap>/gi;
      const subSitemaps = [];
      let match;
      
      while ((match = sitemapRegex.exec(xmlContent)) !== null) {
        const url = match[1].trim();
        if (url && url.startsWith('http')) {
          subSitemaps.push(url);
        }
      }
      
      console.log(`📊 发现${subSitemaps.length}个子sitemap，开始采样第一个`);
      
      if (subSitemaps.length === 0) {
        console.log('⚠️ 没有找到子sitemap');
        return [];
      }
      
      try {
        // 下载第一个子sitemap进行采样
        const firstSubUrl = subSitemaps[0];
        console.log(`📥 采样下载: ${firstSubUrl}`);
        
        const response = await fetch(firstSubUrl, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
          },
          cf: { cacheTtl: 300 }
        });
        
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        
        let subContent;
        if (firstSubUrl.endsWith('.gz')) {
          const decompressionStream = new DecompressionStream('gzip');
          const decompressedStream = response.body.pipeThrough(decompressionStream);
          subContent = await new Response(decompressedStream).text();
        } else {
          subContent = await response.text();
        }
        
        // 解析第一个子sitemap的URL
        const firstSubUrls = await extractURLs(subContent, true);
        const sampleUrlCount = firstSubUrls.length;
        
        console.log(`✅ 第一个子sitemap包含 ${sampleUrlCount} 个URL`);
        
        // 基于采样估算总数
        const totalEstimated = sampleUrlCount * subSitemaps.length;
        console.log(`📊 基于采样估算总计：${totalEstimated} 个URL`);
        
        // 返回采样的真实URL + 估算标记
        const result = [...firstSubUrls];
        result.push(`[SAMPLED:${totalEstimated}_estimated_from_${subSitemaps.length}_sitemaps_sample_${sampleUrlCount}]`);
        
        return result;
        
      } catch (error) {
        console.error('❌ 采样失败，回退到固定估算:', error);
        // 回退到固定估算
        const estimatedUrls = subSitemaps.length * 3000;
        return [`[ESTIMATED:${estimatedUrls}_URLs_from_${subSitemaps.length}_sitemaps]`];
      }
    } else if (isSitemapIndex && isSubSitemap) {
      console.log('⚠️ 跳过子sitemap中的索引文件，避免无限递归');
      return [];
    }
    
    // 处理普通的sitemap文件
    console.log('🔍 处理普通sitemap文件');
    
    // 首先尝试使用DOMParser（如果可用）
    console.log(`DOMParser可用性: ${typeof DOMParser !== 'undefined'}`);
    if (typeof DOMParser !== 'undefined') {
      console.log('💻 使用DOMParser解析');
      try {
        const doc = parseXML(xmlContent);
        const urls = [];
        const locElements = doc.querySelectorAll('loc');
        console.log(`DOMParser找到 ${locElements.length} 个loc元素`);
        
        for (const element of locElements) {
          const url = element.textContent.trim();
          if (url && url.startsWith('http')) {
            urls.push(url);
          }
        }
        
        if (urls.length > 0) {
          console.log(`✅ DOMParser解析成功: 找到 ${urls.length} 个URL`);
          console.log(`前3个URL: ${urls.slice(0, 3).join(', ')}`);
          return urls;
        } else {
          console.log('⚠️ DOMParser没有找到有效URL');
        }
      } catch (domError) {
        console.error('❌ DOMParser解析失败:', domError);
      }
    }
    
    // 如果DOMParser不可用或没有找到URL，使用正则表达式
    console.log('🔍 使用正则表达式解析sitemap...');
    const urls = [];
    
    // 匹配 <url><loc>URL</loc></url> 格式
    console.log('🔍 尝试匹配 <url><loc> 格式');
    const urlLocRegex = /<url>[\s\S]*?<loc>\s*([^<]+)\s*<\/loc>[\s\S]*?<\/url>/gi;
    let match;
    let urlMatches = 0;
    
    while ((match = urlLocRegex.exec(xmlContent)) !== null) {
      urlMatches++;
      const url = match[1].trim();
      console.log(`找到URL匹配 #${urlMatches}: ${url}`);
      if (url && url.startsWith('http')) {
        urls.push(url);
      }
    }
    console.log(`<url><loc>格式匹配到 ${urlMatches} 个，有效URL ${urls.length} 个`);
    
    // 如果没找到url标签，试试直接的loc标签
    if (urls.length === 0) {
      console.log('🔍 尝试匹配直接的 <loc> 格式');
      const locRegex = /<loc>\s*([^<]+)\s*<\/loc>/gi;
      let locMatches = 0;
      
      while ((match = locRegex.exec(xmlContent)) !== null) {
        locMatches++;
        const url = match[1].trim();
        console.log(`找到LOC匹配 #${locMatches}: ${url}`);
        if (url && url.startsWith('http')) {
          urls.push(url);
        }
      }
      console.log(`<loc>格式匹配到 ${locMatches} 个，有效URL ${urls.length} 个`);
    }
    
    // 检查是否是文本格式sitemap
    if (urls.length === 0 && xmlContent.includes('http')) {
      console.log('🔍 尝试文本格式解析');
      const lines = xmlContent.split('\n');
      let textUrls = 0;
      
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith('http')) {
          textUrls++;
          urls.push(trimmed);
          if (textUrls <= 3) {
            console.log(`文本URL #${textUrls}: ${trimmed}`);
          }
        }
      }
      
      if (urls.length > 0) {
        console.log(`✅ 检测到文本格式sitemap，包含 ${urls.length} 个URL`);
      }
    }
    
    console.log(`✅ 正则表达式解析完成: 总共找到 ${urls.length} 个URL`);
    return urls;
    
  } catch (error) {
    console.error('解析 XML 失败:', error);
    
    // 最后的备用方案：简单的字符串匹配
    try {
      const urls = [];
      const matches = xmlContent.match(/https?:\/\/[^\s<>"]+/gi);
      if (matches) {
        for (const match of matches) {
          const cleanUrl = match.replace(/[<>"']+$/, ''); // 清理末尾的符号
          if (cleanUrl.length > 10) { // 基本的URL长度检查
            urls.push(cleanUrl);
          }
        }
      }
      console.log(`备用解析方案: 找到 ${urls.length} 个URL`);
      return urls;
    } catch (backupError) {
      console.error('备用解析也失败:', backupError);
      return [];
    }
  }
}

/**
 * 从 sitemap XML 中提取 URL 和最后修改时间
 * @param {string} xmlContent - sitemap XML 内容
 * @returns {Array<{url: string, lastmod?: string}>} URL 和修改时间列表
 */
export function extractURLsWithLastMod(xmlContent) {
  try {
    const doc = parseXML(xmlContent);
    const results = [];

    // 查找所有 <url> 标签
    const urlElements = doc.querySelectorAll('url');

    for (const urlElement of urlElements) {
      const locElement = urlElement.querySelector('loc');
      const lastmodElement = urlElement.querySelector('lastmod');

      if (locElement) {
        const url = locElement.textContent.trim();
        const lastmod = lastmodElement ? lastmodElement.textContent.trim() : undefined;

        if (url) {
          results.push({ url, lastmod });
        }
      }
    }

    return results;
  } catch (error) {
    console.error('解析 XML 失败:', error);
    return [];
  }
}

/**
 * 验证 XML 是否为有效的 sitemap
 * @param {string} xmlContent - XML 内容
 * @returns {boolean} 是否为有效的 sitemap
 */
export function isValidSitemap(xmlContent) {
  try {
    const doc = parseXML(xmlContent);

    // 检查根元素是否为 urlset
    const rootElement = doc.documentElement;
    if (!rootElement || rootElement.tagName !== 'urlset') {
      return false;
    }

    // 检查是否包含 sitemap 命名空间
    const namespace = rootElement.getAttribute('xmlns');
    if (!namespace || !namespace.includes('sitemaps.org')) {
      return false;
    }

    // 检查是否至少有一个 url 元素
    const urlElements = doc.querySelectorAll('url');
    return urlElements.length > 0;

  } catch (error) {
    console.error('验证 sitemap 失败:', error);
    return false;
  }
} 