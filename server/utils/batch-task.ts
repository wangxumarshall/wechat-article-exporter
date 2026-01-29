import { normalizeHtml } from '~/shared/utils/html';
import { addLog } from './batch-logger';
import * as cheerio from 'cheerio';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

interface BatchOptions {
  accounts: string[];
  scope: 'all' | 'recent';
  token: string;
  cookie: string;
}

export class BatchTask {
  private options: BatchOptions;
  private isRunning: boolean = false;
  private outputDir: string;

  constructor(options: BatchOptions) {
    this.options = options;
    this.outputDir = path.resolve(process.cwd(), 'downloads');
  }

  async start() {
    if (this.isRunning) return;
    this.isRunning = true;
    addLog('批量任务启动...');

    try {
      await fs.mkdir(this.outputDir, { recursive: true });

      for (const accountName of this.options.accounts) {
        await this.processAccount(accountName);
      }

      addLog('批量任务完成！');
    } catch (e: any) {
      addLog(`任务异常中断: ${e.message}`);
      console.error(e);
    } finally {
      this.isRunning = false;
    }
  }

  private async processAccount(name: string) {
    addLog(`开始处理公众号: ${name}`);

    // 1. Search for fakeid
    const fakeid = await this.searchBiz(name);
    if (!fakeid) {
      addLog(`未找到公众号: ${name}，跳过`);
      return;
    }

    addLog(`获取到 fakeid: ${fakeid}`);

    // 2. Fetch articles
    const articles = await this.fetchArticleList(fakeid);
    addLog(`共获取到 ${articles.length} 篇文章`);

    // 3. Download each
    for (const article of articles) {
      await this.downloadArticle(name, article);
      // Avoid rate limit
      await new Promise(r => setTimeout(r, 2000));
    }
  }

  private async searchBiz(keyword: string): Promise<string | null> {
    const url = 'https://mp.weixin.qq.com/cgi-bin/searchbiz';
    const params = new URLSearchParams({
      action: 'search_biz',
      begin: '0',
      count: '5',
      query: keyword,
      token: this.options.token,
      lang: 'zh_CN',
      f: 'json',
      ajax: '1'
    });

    try {
      const data: any = await this.fetchJson(url, params);
      if (data.base_resp?.ret === 0 && data.list && data.list.length > 0) {
        // Simple match: return the first one
        return data.list[0].fakeid;
      }
    } catch (e: any) {
      addLog(`搜索公众号失败: ${e.message}`);
    }
    return null;
  }

  private async fetchArticleList(fakeid: string) {
    const articles: any[] = [];
    let begin = 0;
    const count = 5; // Page size

    // Safety limit
    const MAX_ARTICLES = this.options.scope === 'recent' ? 10 : 1000;

    while (true) {
      addLog(`正在获取文章列表 (offset: ${begin})...`);
      const url = 'https://mp.weixin.qq.com/cgi-bin/appmsgpublish';
      const params = new URLSearchParams({
        sub: 'list',
        search_field: 'null',
        begin: begin.toString(),
        count: count.toString(),
        fakeid: fakeid,
        type: '101_1',
        free_publish_type: '1',
        sub_action: 'list_ex',
        token: this.options.token,
        lang: 'zh_CN',
        f: 'json',
        ajax: '1'
      });

      try {
        const data: any = await this.fetchJson(url, params);
        if (data.base_resp?.ret !== 0) {
          addLog(`获取文章列表失败: ret=${data.base_resp?.ret}`);
          break;
        }

        const list = data.publish_page ? JSON.parse(data.publish_page).publish_list : [];
        if (!list || list.length === 0) break;

        for (const item of list) {
          const appmsgex = item.publish_info?.appmsgex || [];
          for (const msg of appmsgex) {
             articles.push({
               title: msg.title,
               link: msg.link,
               aid: msg.aid,
               update_time: msg.update_time
             });
             if (articles.length >= MAX_ARTICLES) return articles;
          }
        }

        if (data.total_count <= articles.length) break;
        begin += count;

        // Sleep a bit
        await new Promise(r => setTimeout(r, 1000));

      } catch (e: any) {
        addLog(`获取文章列表异常: ${e.message}`);
        break;
      }
    }

    return articles;
  }

  private async downloadArticle(accountName: string, article: any) {
    const title = article.title.replace(/[\\/:*?"<>|]/g, '_'); // Sanitize filename
    addLog(`正在下载: ${title}`);

    const articleDir = path.join(this.outputDir, accountName, title);
    const assetsDir = path.join(articleDir, 'assets');

    try {
      if (await this.exists(path.join(articleDir, 'index.html'))) {
        addLog(`  -> 已存在，跳过`);
        return;
      }

      await fs.mkdir(assetsDir, { recursive: true });

      const html = await this.fetchText(article.link);

      // Normalize HTML
      let cleanHtml = normalizeHtml(html);

      // Process images using cheerio
      const $ = cheerio.load(cleanHtml);
      const images: { url: string; filename: string }[] = [];

      $('img').each((i, el) => {
        const $img = $(el);
        const src = $img.attr('src') || $img.attr('data-src');
        if (src && !src.startsWith('data:')) {
          const ext = this.getExtension(src) || 'jpg';
          const filename = `img_${i}.${ext}`;
          $img.attr('src', `./assets/${filename}`);
          images.push({ url: src, filename });
        }
      });

      // Handle background images
       cleanHtml = $.html();
       cleanHtml = cleanHtml.replaceAll(
        /((?:background|background-image): url\((?:&quot;)?)((?:https?|\/\/)[^)]+?)((?:&quot;)?\))/gs,
        (_, p1, url, p3) => {
          const ext = this.getExtension(url) || 'jpg';
          const filename = `bg_${Date.now()}_${Math.floor(Math.random()*1000)}.${ext}`;
          images.push({ url, filename });
          return `${p1}./assets/${filename}${p3}`;
        }
      );

      // Save HTML
      await fs.writeFile(path.join(articleDir, 'index.html'), cleanHtml);

      // Download images
      let successCount = 0;
      for (const img of images) {
        try {
          await this.downloadFile(img.url, path.join(assetsDir, img.filename));
          successCount++;
        } catch (e) {
          // ignore image download error
        }
      }
      addLog(`  -> 下载完成 (图片: ${successCount}/${images.length})`);

    } catch (e: any) {
      addLog(`  -> 下载失败: ${e.message}`);
    }
  }

  private async fetchJson(url: string, params: URLSearchParams) {
    const response = await fetch(`${url}?${params.toString()}`, {
      headers: {
        'Cookie': this.options.cookie,
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
      }
    });
    return await response.json();
  }

  private async fetchText(url: string) {
    const response = await fetch(url, {
        headers: {
            'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        }
    });
    return await response.text();
  }

  private async downloadFile(url: string, filepath: string) {
    // Some urls might be protocol-relative
    if (url.startsWith('//')) url = 'https:' + url;

    const response = await fetch(url);
    if (!response.ok) throw new Error(`Status ${response.status}`);
    if (!response.body) throw new Error('No body');

    // @ts-ignore
    await fs.writeFile(filepath, Buffer.from(await response.arrayBuffer()));
  }

  private getExtension(url: string): string | null {
    try {
      const pathname = new URL(url).pathname;
      const ext = path.extname(pathname).slice(1);
      if (ext) return ext;

      // Handle wx_fmt
      const fmt = new URL(url).searchParams.get('wx_fmt');
      if (fmt) return fmt;
    } catch { }
    return null;
  }

  private async exists(path: string) {
    try {
      await fs.access(path);
      return true;
    } catch {
      return false;
    }
  }
}
