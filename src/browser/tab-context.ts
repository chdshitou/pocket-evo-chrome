import { hasHostPermission } from './chrome-gateway';
import { isPtdSiteHost } from '../domain/pt-depiler-data';
import { isReadProfileHost } from '../domain/site-read-profile';
import type { ActivePageContext } from './chrome-gateway';

/** 由任意标签页构造读取上下文（独立窗口里按 tabId 读取指定站点用） */
export async function contextForTab(tab: chrome.tabs.Tab): Promise<ActivePageContext> {
  if (!tab.id || !tab.url) throw new Error('该标签页不可读取');
  const url = new URL(tab.url);
  const hasPermission = await hasHostPermission(url);
  return { tabId: tab.id, url: tab.url, origin: url.origin, hasPermission };
}

export interface SiteTab {
  tabId: number;
  url: string;
  title: string;
  host: string;
}

/**
 * 列出当前窗口里可读取的 http(s) 标签页（排除扩展自身页面），且只保留
 * 命中 PT-depiler 站点目录、或插件已按站适配（读取档案）的标签页——
 * 「读取站点」服务从 ptd 移植归来的 PT 站，以及 inTheShadow 这类目录外已适配站。
 */
export async function listSiteTabs(): Promise<SiteTab[]> {
  const tabs = await chrome.tabs.query({});
  const self = chrome.runtime.getURL('');
  return tabs
    .filter((tab) => tab.id && tab.url && /^https?:/.test(tab.url) && !tab.url.startsWith(self))
    .map((tab) => {
      let host = tab.url!;
      try { host = new URL(tab.url!).host; } catch { /* keep raw */ }
      return { tabId: tab.id!, url: tab.url!, title: tab.title ?? host, host };
    })
    .filter((tab) => isPtdSiteHost(tab.host) || isReadProfileHost(tab.host));
}
