// 注意：Safari 不支持 module service worker，本文件需保持无 import（构建产物为经典脚本）
// pocket-evo-page 页面代理允许的主机：仅三家影评聚合站（烂番茄 / Metacritic / Letterboxd），
// 用于给搜索结果补外部评分；收口白名单防止 content script 等其它上下文借道抓任意页面
const PAGE_PROXY_HOSTS = ['www.rottentomatoes.com', 'www.metacritic.com', 'letterboxd.com'];
function enableActionSidePanel(): void {
  // Safari 等不支持 sidePanel 的浏览器：点击工具栏图标直接打开弹窗（Safari manifest 已配 action.default_popup）
  if (typeof chrome === 'undefined' || typeof chrome.sidePanel?.setPanelBehavior !== 'function') return;
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => undefined);
}

// 清理旧版「content script + 持久化标志」返回按钮方案的残留标志。
// 即使 Safari 仍缓存旧 visit.js，启动/安装时清掉标志也能让它读不到、不再到处注入返回按钮。
function clearLegacyReturnHint(): void {
  try { chrome.storage.local.remove('pocketEvo.returnHint'); } catch { /* ignore */ }
}

const DOWNLOADER_STORAGE_KEY = 'pocketEvo.downloaders';
const DOWNLOADER_DNR_RULE_BASE = 9001;
const DOWNLOADER_DNR_RULE_MAX = 9199;

/** 为已配置的下载器 origin 同步 declarativeNetRequest 规则：移除本扩展发起请求时的 Origin / Referer，避免 qBittorrent 4.3.9 CSRF 校验返回 403 */
async function syncDownloaderDnrRules(): Promise<{ ok: boolean; count: number; error?: string }> {
  if (typeof chrome === 'undefined' || !chrome.declarativeNetRequest?.updateDynamicRules) {
    return { ok: false, count: 0, error: '当前浏览器不支持 declarativeNetRequest' };
  }
  try {
    const stored = await chrome.storage.local.get(DOWNLOADER_STORAGE_KEY);
    const raw = stored[DOWNLOADER_STORAGE_KEY];
    let servers: Array<{ url?: string }> = [];
    if (typeof raw === 'string' && raw.trim()) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) servers = parsed;
      } catch { /* ignore */ }
    } else if (Array.isArray(raw)) {
      servers = raw;
    }
    const origins = Array.from(new Set(servers.map((item) => {
      try {
        const parsed = new URL(String(item?.url ?? '').trim());
        return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.origin : '';
      } catch {
        return '';
      }
    }).filter(Boolean))).slice(0, DOWNLOADER_DNR_RULE_MAX - DOWNLOADER_DNR_RULE_BASE + 1);

    const existing = await chrome.declarativeNetRequest.getDynamicRules();
    const removeRuleIds = existing
      .map((rule) => rule.id)
      .filter((id) => id >= DOWNLOADER_DNR_RULE_BASE && id <= DOWNLOADER_DNR_RULE_MAX);

    const initiator = chrome.runtime?.id;
    const addRules = origins.map((origin, index) => ({
      id: DOWNLOADER_DNR_RULE_BASE + index,
      priority: 1,
      action: {
        type: 'modifyHeaders' as chrome.declarativeNetRequest.RuleActionType,
        requestHeaders: [
          { header: 'origin', operation: 'remove' as chrome.declarativeNetRequest.HeaderOperation },
          { header: 'referer', operation: 'remove' as chrome.declarativeNetRequest.HeaderOperation },
        ],
      },
      condition: {
        urlFilter: `|${origin}/*`,
        ...(initiator ? { initiatorDomains: [initiator] } : {}),
        resourceTypes: ['xmlhttprequest' as chrome.declarativeNetRequest.ResourceType, 'other' as chrome.declarativeNetRequest.ResourceType],
      },
    }));

    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });
    return { ok: true, count: addRules.length };
  } catch (error) {
    return { ok: false, count: 0, error: error instanceof Error ? error.message : String(error) };
  }
}

chrome.runtime.onInstalled.addListener(enableActionSidePanel);
chrome.runtime.onStartup.addListener(clearLegacyReturnHint);
chrome.runtime.onInstalled.addListener(clearLegacyReturnHint);
chrome.runtime.onStartup.addListener(() => { void syncDownloaderDnrRules(); });
chrome.runtime.onInstalled.addListener(() => { void syncDownloaderDnrRules(); });
if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && DOWNLOADER_STORAGE_KEY in changes) {
      void syncDownloaderDnrRules();
    }
  });
}
enableActionSidePanel();
clearLegacyReturnHint();
void syncDownloaderDnrRules();

// 悬浮窗 content script 请求打开独立窗口（background 无 import，仅做 tabs 跳转）
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message && message.type === 'pocket-evo-sync-dnr') {
    void syncDownloaderDnrRules().then((result) => sendResponse(result));
    return true;
  }
  if (message && message.type === 'pocket-evo-open-window') {
    const section = typeof message.section === 'string' ? message.section : '';
    const hash = section === 'downloader' ? '#settings/downloader'
      : ['sites', 'search', 'settings', 'backup', 'about'].includes(section) ? `#${section}` : '';
    void chrome.tabs.create({ url: chrome.runtime.getURL(`window.html${hash}`) });
    sendResponse({ ok: true });
  }
  if (message && message.type === 'pocket-evo-tmdb') {
    // 代理 TMDB 查询：background fetch 命中 host_permissions，可跨域且不受页面 CORS 限制
    const key = typeof message.key === 'string' ? message.key : '';
    if (message.tmdbId) {
      const id = String(message.tmdbId);
      const mediaType = message.mediaType;
      if (!key || !/^\d+$/.test(id) || !['movie', 'tv'].includes(mediaType)) {
        sendResponse({ ok: false, error: 'TMDB 详情参数不正确' });
        return true;
      }
      const detailUrl = 'https://api.themoviedb.org/3/' + mediaType + '/' + id
        + '?api_key=' + encodeURIComponent(key) + '&language=zh-CN&append_to_response=credits,translations';
      fetch(detailUrl, { signal: AbortSignal.timeout(15000) })
        .then((response) => response.ok ? response.json() : Promise.reject(new Error('HTTP ' + response.status)))
        .then((payload) => sendResponse({ ok: true, payload }))
        .catch((error) => sendResponse({ ok: false, error: String(error) }));
      return true;
    }
    const externalId = typeof message.externalId === 'string' ? message.externalId : '';
    // IMDb 编号 → /find：把 tt 编号换成「片名 + 年份」再交给各站做标题文本检索
    if (externalId) {
      if (!key || !/^tt\d{6,9}$/i.test(externalId)) {
        sendResponse({ ok: false, error: !key ? '缺少 TMDB Key' : 'IMDb 编号格式不正确' });
        return true;
      }
      const findUrl = 'https://api.themoviedb.org/3/find/' + encodeURIComponent(externalId)
        + '?api_key=' + encodeURIComponent(key) + '&language=zh-CN&external_source=imdb_id';
      fetch(findUrl)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
        .then((data) => sendResponse({ ok: true, payload: data ?? null }))
        .catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
      return true; // 异步 sendResponse，保持通道打开
    }
    const query = typeof message.query === 'string' ? message.query : '';
    if (!key || !query) { sendResponse({ ok: false, error: '缺少 TMDB Key 或关键词' }); return true; }
    const url = 'https://api.themoviedb.org/3/search/multi?api_key=' + encodeURIComponent(key)
      + '&language=zh-CN&include_adult=false&query=' + encodeURIComponent(query);
    fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
      .then((data) => sendResponse({ ok: true, results: data && Array.isArray(data.results) ? data.results : [] }))
      .catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
    return true; // 异步 sendResponse，保持通道打开
  }
  if (message && message.type === 'pocket-evo-imdb') {
    // 代理 IMDb（OMDb）查询：按编号直查或按「片名 + 年份 + 类型」检索，补搜索结果缺的 IMDb 评分
    const key = typeof message.key === 'string' ? message.key : '';
    const imdbId = typeof message.imdbId === 'string' ? message.imdbId : '';
    const title = typeof message.title === 'string' ? message.title : '';
    const year = typeof message.year === 'string' ? message.year : '';
    const type = typeof message.mediaType === 'string' ? message.mediaType : '';
    if (!key) { sendResponse({ ok: false, error: '缺少 OMDb API Key' }); return true; }
    if (!imdbId && !title) { sendResponse({ ok: false, error: '缺少 IMDb 编号或片名' }); return true; }
    let url = 'https://www.omdbapi.com/?apikey=' + encodeURIComponent(key);
    if (imdbId) url += '&i=' + encodeURIComponent(imdbId);
    else {
      url += '&t=' + encodeURIComponent(title) + '&type=' + encodeURIComponent(type || 'movie');
      if (year) url += '&y=' + encodeURIComponent(year);
    }
    fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
      .then((data) => sendResponse({ ok: true, payload: data ?? null }))
      .catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
    return true; // 异步 sendResponse，保持通道打开
  }
  if (message && message.type === 'pocket-evo-page') {
    // 代理外部影评聚合站页面（烂番茄 / Metacritic / Letterboxd）：扩展窗口直连这些站会被
    // CORS / 地区限制挡下，background fetch 命中 host_permissions 可拿到完整 HTML，
    // 再由窗口侧正则提分（评分解析逻辑在 domain/ratings.ts，便于单测）
    const url = typeof message.url === 'string' ? message.url : '';
    let host = '';
    try { host = new URL(url).host; } catch { /* 非法地址走拒绝分支 */ }
    if (!host || PAGE_PROXY_HOSTS.indexOf(host) < 0) {
      sendResponse({ ok: false, error: '不允许的页面地址' });
      return true;
    }
    fetch(url, { credentials: 'omit', headers: { 'Accept-Language': 'en-US,en;q=0.9' } })
      .then((r) => r.text().then((html) => sendResponse({ ok: r.ok, status: r.status, url: r.url || url, html })))
      .catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
    return true; // 异步 sendResponse，保持通道打开
  }
  if (message && message.type === 'pocket-evo-douban') {
    // 代理豆瓣请求：suggest 检索 + v2 API 详情；background fetch 命中 host_permissions，不受页面 CORS 限制
    const kind = message.kind === 'api' ? 'api' : 'suggest';
    const path = typeof message.path === 'string' ? message.path : '';
    const q = typeof message.q === 'string' ? message.q : '';
    if (kind === 'api' && !path) { sendResponse({ ok: false, error: '缺少豆瓣接口路径' }); return true; }
    if (kind === 'suggest' && !q) { sendResponse({ ok: false, error: '缺少豆瓣检索关键词' }); return true; }
    const request = kind === 'api'
      ? fetch('https://api.douban.com/v2/movie' + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'apikey=0ab215a8b1977939201640fa14c66bab',
      })
      : fetch('https://movie.douban.com/j/subject_suggest?q=' + encodeURIComponent(q));
    request
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))))
      .then((data) => sendResponse(kind === 'api' ? { ok: true, entry: data } : { ok: true, results: data }))
      .catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
    return true;
  }
  if (message && message.type === 'pocket-evo-poster') {
    // 代理海报图片：豆瓣等图床要求请求带 Referer，否则返回 418；扩展页面直载拿不到，这里补上
    const url = typeof message.url === 'string' ? message.url : '';
    if (!url || !/^https?:\/\//i.test(url)) { sendResponse({ ok: false, error: '非法海报地址' }); return true; }
    fetch(url, { referrer: 'https://movie.douban.com/', credentials: 'omit', signal: AbortSignal.timeout(10000) })
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error('HTTP ' + r.status))))
      .then((blob) => {
        if (!blob.type.startsWith('image/') || blob.size > 5_000_000) throw new Error('无效图片响应');
        const reader = new FileReader();
        reader.onload = () => sendResponse({ ok: true, dataUrl: String(reader.result || '') });
        reader.onerror = () => sendResponse({ ok: false, error: '海报读取失败' });
        reader.readAsDataURL(blob);
      })
      .catch((err) => sendResponse({ ok: false, error: String((err && err.message) || err) }));
    return true;
  }
  return false;
});
