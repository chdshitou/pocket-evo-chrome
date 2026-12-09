/**
 * PT 种子悬浮窗：在种子列表/详情页注入「推送到下载器」按钮。
 * 自包含、无 import（作为经典 content script 运行，兼容性最好）。
 * 点击后在页面上下文直接抓取种子转 base64，存入 storage 并通知后台打开独立窗口（下载器管理）。
 */
(() => {
  const SETTING_KEY = 'pocketEvo.floatButton';
  const PENDING_KEY = 'pocketEvo.pendingTorrent';
  const LINK_HINT = /\.torrent(\?|$)|download\.php|down\.php|dl\.php|get_torrent|attachment\.php|torrent_id=|torrents\/\d+|\/download\?|passkey|announce|action=download/i;

  function findLink(): string | null {
    const anchors = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href]'));
    for (const anchor of anchors) {
      const href = anchor.getAttribute('href') ?? '';
      if (href && LINK_HINT.test(href)) {
        try { return new URL(href, location.href).toString(); } catch { /* skip */ }
      }
    }
    return null;
  }

  function toast(message: string): void {
    const existing = document.getElementById('pocket-evo-float-toast');
    if (existing) existing.remove();
    const node = document.createElement('div');
    node.id = 'pocket-evo-float-toast';
    node.textContent = message;
    node.style.cssText = 'position:fixed;left:50%;bottom:80px;transform:translateX(-50%);z-index:2147483647;background:#111827;color:#fff;padding:8px 14px;border-radius:8px;font:13px/1.4 -apple-system,sans-serif;box-shadow:0 6px 18px rgba(0,0,0,.3)';
    document.body.appendChild(node);
    window.setTimeout(() => node.remove(), 1800);
  }

  async function grab(url: string, button: HTMLButtonElement): Promise<void> {
    button.textContent = '抓取中…';
    button.disabled = true;
    try {
      const response = await fetch(url, { credentials: 'include' });
      if (!response.ok) { toast('抓取失败 HTTP ' + response.status); return; }
      const blob = await response.blob();
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => resolve('');
        reader.readAsDataURL(blob);
      });
      if (!dataUrl) { toast('读取种子失败'); return; }
      const base64 = dataUrl.replace(/^data:[^;]+;base64,/, '');
      const raw = url.split('?')[0]!.split('/').pop() || 'torrent';
      const filename = raw.toLowerCase().endsWith('.torrent') ? raw : raw + '.torrent';
      await chrome.storage.local.set({ [PENDING_KEY]: { base64, filename, host: location.host, at: Date.now() } });
      chrome.runtime.sendMessage({ type: 'pocket-evo-open-window', section: 'downloader' });
      button.textContent = '已发送';
    } catch {
      toast('抓取种子失败');
    } finally {
      window.setTimeout(() => { button.disabled = false; button.textContent = '推送到下载器'; }, 1500);
    }
  }

  function inject(url: string): void {
    if (document.getElementById('pocket-evo-float')) return;
    const button = document.createElement('button');
    button.id = 'pocket-evo-float';
    button.type = 'button';
    button.textContent = '推送到下载器';
    button.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:2147483646;padding:10px 16px;border:0;border-radius:999px;background:#e45b4f;color:#fffaf8;font:600 13px/1 -apple-system,PingFang SC,sans-serif;cursor:pointer;box-shadow:0 6px 18px rgba(228,91,79,.32)';
    button.addEventListener('click', () => { void grab(url, button); });
    (document.body ?? document.documentElement).appendChild(button);
  }

  async function init(): Promise<void> {
    const stored = await chrome.storage.local.get(SETTING_KEY);
    if (stored[SETTING_KEY] === false) return;
    const url = findLink();
    if (url) inject(url);
  }

  void init();
})();
