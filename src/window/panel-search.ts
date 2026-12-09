import { groupDisplayHits, seriesMediaHit } from '../domain/series-display';
import { parseTitleYear } from '../domain/tmdb';
import { seriesSeasonSummaries, seasonLabel, type SeriesSummary } from '../domain/series-seasons';
/** 聚合搜索面板：关键词 + 多选下拉筛选（站点/分辨率/来源/字幕/制作组）。 */

import { facetOptions, filterHits, isFilterEmpty } from '../domain/search-filter';
import {
  displayCount,
  sortLedgerHits,
  type LedgerSortKey,
  type SearchResultGroup,
} from '../domain/search-groups';
import { cleanSubtitle, type SearchHit } from '../domain/site-query';
import type { DoubanInfo } from '../domain/douban';
import { lacksMediaInfo } from '../domain/media-info';
import { mediaSource, mediaTitleHref, preciseMediaQuery } from '../domain/media-selection';
import { selectedSearchSites, type SiteSortKey, type WindowState } from './state';
import { siteIconUrl, siteOrigin, siteTagLabels, type StoredSite } from '../domain/site-store';
import { siteTagDisplayName } from '../domain/site-tags';
import { attr, escapeHtml } from './html';
import { icon } from './icons';
import { isEmpResult } from '../domain/search-download';
import { downloadDirectories } from '../domain/downloaders';

const TRANSPARENT_IMAGE = 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';
import { siteTypeLabel } from './site-label';

interface ChipOption {
  value: string;
  label: string;
}

function multiFilter(state: WindowState, name: string, label: string, options: ChipOption[], selected: string[]): string {
  const open = state.searchFilterMenu === name;
  const selectedSet = new Set(selected);
  const disabled = options.length === 0;
  const value = selected.length > 0 ? `已选 ${selected.length}` : '全部';
  return `<div class="filter-dropdown${open ? ' open' : ''}">
    <button type="button" class="filter-select" data-action="toggle-filter-menu" data-menu="${attr(name)}" aria-expanded="${open}" ${disabled ? 'disabled' : ''}>
      <span class="filter-select-label">${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong><span class="filter-caret" aria-hidden="true">▾</span>
    </button>
    ${open && !disabled ? `<div class="filter-menu">
      <div class="filter-menu-head"><span>${escapeHtml(label)}（可多选）</span><button type="button" class="link" data-action="clear-search-filter" data-filter-name="${attr(name)}">清除</button></div>
      <div class="filter-options">${options.map((option) => {
        const on = selectedSet.has(option.value);
        return `<button type="button" class="filter-option${on ? ' on' : ''}" data-filter-chip="${attr(name)}" data-value="${attr(option.value)}" aria-pressed="${on}"><span>${escapeHtml(option.label)}</span><em>${on ? '✓' : ''}</em></button>`;
      }).join('')}</div>
    </div>` : ''}
  </div>`;
}

/** 当前激活的筛选条件数量（用于折叠栏角标） */
function activeFilterCount(state: WindowState): number {
  const f = state.filters;
  return f.siteIds.length + f.resolution.length + f.source.length + f.subtitle.length
    + f.group.length;
}

/** 卡片顶部海报位：网站海报优先；加载失败依次降级到豆瓣海报、占位图 */
function posterBox(hit: SearchHit, loading: boolean): string {
  const placeholder = `<span class="media-poster-ph">${icon('film')}<span>暂无海报</span></span>`;
  if (hit.posterUrl) {
    const fallback = hit.posterFallbackUrl ? ` data-fallback="${attr(hit.posterFallbackUrl)}"` : '';
    // 加载失败交给 pocketPosterFallback（main.ts）：先用 background 代理补 Referer 重试，
    // 解决豆瓣图床 418；仍失败换豆瓣备用图，最后移除 img 露出占位
    return `<div class="media-poster has">${placeholder}<img src="${TRANSPARENT_IMAGE}" data-media-src="${attr(hit.posterUrl)}" alt="" data-poster-src="${attr(hit.posterUrl)}"${fallback}></div>`;
  }
  if (loading) {
    return `<div class="media-poster loading">${icon('film')}<span>海报读取中…</span></div>`;
  }
  return `<div class="media-poster empty">${icon('film')}<span>暂无海报</span></div>`;
}

/** 票数紧凑制：>=1万 记「x.x万」、>=1亿 记「x.x亿」，免得卡片里出现一长串数字 */
function compactVotes(votes: string): string {
  if (/[万亿kKmM+]/.test(votes)) return votes;
  const n = Number(String(votes).replace(/[^\d]/g, ''));
  if (!Number.isFinite(n) || n <= 0) return votes;
  const trim = (value: number, unit: string): string => `${value.toFixed(1).replace(/\.0$/, '')}${unit}`;
  if (n >= 1e8) return trim(n / 1e8, '亿');
  if (n >= 1e4) return trim(n / 1e4, '万');
  return String(n);
}

/** 评分跳转链接：豆瓣影片页 / IMDb 标题页（缺影片 id 时不可点，退化为普通标签） */
function ratingHref(kind: 'douban' | 'imdb', hit: SearchHit): string | undefined {
  if (kind === 'douban') return hit.doubanId ? `https://movie.douban.com/subject/${hit.doubanId}/` : undefined;
  return hit.imdbId ? `https://www.imdb.com/title/${hit.imdbId}/` : undefined;
}

/** 评分标签：来源用彩色 .src 块区分（豆瓣绿 / IMDb 黄）；评分人数直接显示在分数下方。
 *  有影片 id 时整块可点，跳转豆瓣/IMDb 对应影片页 */
function ratingTag(kind: 'douban' | 'imdb', hit: SearchHit): string {
  const rating = kind === 'douban' ? hit.doubanRating : hit.imdbRating;
  if (!rating) return '';
  const votes = kind === 'douban' ? hit.doubanVotes : hit.imdbVotes;
  const label = kind === 'douban' ? '豆瓣' : 'IMDb';
  const tip = [votes ? `${compactVotes(votes)}人评价` : '', `点击跳转${label}影片页`].filter(Boolean).join(' · ');
  const inner = `<span class="src ${kind}">${label}</span><span class="rating-detail"><span class="score">${escapeHtml(rating)}</span>${votes ? `<span class="votes">${escapeHtml(compactVotes(votes))}人</span>` : ''}</span>`;
  const href = ratingHref(kind, hit);
  return href
    ? `<a class="tag rating ${kind}" data-ext-link href="${attr(href)}" target="_blank" rel="noreferrer" title="${attr(tip)}">${inner}</a>`
    : `<span class="tag rating ${kind}" title="${attr(tip)}">${inner}</span>`;
}

/**
 * 外部影评站评分标签：与豆瓣 / IMDb 同一外壳（.tag.rating + 彩色 .src 块），平台色做识别。
 * RT 与 LBX 显示主分及可用人数；MTC 分两行显示影评人和用户评分，一行放不下时自动换行
 */
function externalTag(kind: 'rt' | 'mtc' | 'lbx', hit: SearchHit): string {
  const ratings = hit.externalRatings;
  if (!ratings) return '';
  const label = kind === 'rt' ? 'RT' : kind === 'mtc' ? 'MTC' : 'LBX';
  let score = '';
  let tip = '';
  let tier = '';
  let url: string | undefined;
  let votes: string | undefined;
  if (kind === 'rt' && ratings.rt) {
    const rt = ratings.rt;
    const main = rt.critics ?? rt.audience;
    if (main == null) return '';
    score = `${main}%`;
    tip = [rt.critics != null ? `影评人 ${rt.critics}%` : '', rt.audience != null ? `爆米花 ${rt.audience}%` : '', '点击跳转烂番茄影片页'].filter(Boolean).join(' · ');
    url = rt.url;
    votes = rt.critics != null ? rt.criticVotes : rt.audienceVotes;
  } else if (kind === 'mtc' && ratings.mtc) {
    const mtc = ratings.mtc;
    if (mtc.critic == null && mtc.user == null) return '';
    tier = mtc.critic == null ? '' : mtc.critic <= 39 ? 'low' : mtc.critic <= 60 ? 'mid' : '';
    const line = (label: string, score: number, max: number, count?: string) => `<span class="mtc-score-line"><span class="rating-kind">${label}</span><span class="score">${max === 10 ? score.toFixed(1) : score}</span><span class="rating-scale">/${max}</span>${count ? `<span class="votes">${escapeHtml(compactVotes(count))}人</span>` : ''}</span>`;
    const inner = `<span class="src mtc${tier ? ` ${tier}` : ''}">MTC</span><span class="mtc-scores">${mtc.critic != null ? line('影评人', mtc.critic, 100, mtc.criticVotes) : ''}${mtc.user != null ? line('用户', mtc.user, 10, mtc.userVotes) : ''}</span>`;
    return `<a class="tag rating mtc" data-ext-link href="${attr(mtc.url)}" target="_blank" rel="noreferrer" title="${attr([mtc.critic != null ? `影评人 ${mtc.critic}/100` : '', mtc.user != null ? `用户 ${mtc.user}/10` : ''].filter(Boolean).join(' · '))}">${inner}</a>`;
  } else if (kind === 'lbx' && ratings.lbx) {
    score = ratings.lbx.rating.toFixed(1);
    tip = 'Letterboxd 平均分 · 满分 5 · 点击跳转影片页';
    url = ratings.lbx.url;
    votes = ratings.lbx.votes;
  } else {
    return '';
  }
  const cls = `tag rating ${kind}`;
  const inner = `<span class="src ${kind}${tier ? ` ${tier}` : ''}">${label}</span><span class="rating-detail"><span class="score">${escapeHtml(score)}</span>${votes ? `<span class="votes">${escapeHtml(compactVotes(votes))}人</span>` : ''}</span>`;
  return url
    ? `<a class="${cls}" data-ext-link href="${attr(url)}" target="_blank" rel="noreferrer" title="${attr(tip)}">${inner}</a>`
    : `<span class="${cls}" title="${attr(tip)}">${inner}</span>`;
}

/** 卡片左列评分区：豆瓣 / IMDb / 烂番茄 / Metacritic / Letterboxd 五个标签同一行，
 *  放不下自动换行（评分是横向并列信息，不该被裁掉） */
function ratingBox(hit: SearchHit): string {
  const tags = [
    ratingTag('douban', hit),
    ratingTag('imdb', hit),
    externalTag('rt', hit),
    externalTag('mtc', hit),
    externalTag('lbx', hit),
  ].filter(Boolean);
  if (!tags.length) return '';
  return `<div class="tag-row ratings">${tags.join('')}</div>`;
}

/** 影片类别：豆瓣 > TMDB > 网站 优先级已在水合时合并。
 *  类别词长短不一，按内容尺寸排布、放不下自动换行，不搞等分列免得满行留白 */
function genreBox(hit: SearchHit): string {
  if (!hit.genres) return '';
  const items = hit.genres.split(/[\/｜|]/).map((genre) => genre.trim()).filter(Boolean);
  if (!items.length) return '';
  const tags = items.map((genre) => `<span class="tag"><span class="tag-label">${escapeHtml(genre)}</span></span>`).join('');
  return `<div class="tag-row genres">${tags}</div>`;
}

/** 影片条目标题行：中文片名（水合前回退发布名）+ 上映年份 + 季集信息，
 *  中文片名下方是原片名——参考 GPW 详情页的 MovieInfo-title / MovieInfo-year /
 *  MovieInfo-subTitle 三层结构，原片名用小一号的弱色文字挂在第二行 */
function movieTitle(hit: SearchHit): string {
  const title = hit.titleZh || hit.titleOriginal || hit.groupTitle || parseTitleYear(hit.title).name || hit.title;
  const href = mediaTitleHref(hit);
  const linked = (text: string): string => href
    ? `<a class="media-title-link" data-ext-link href="${attr(href)}" target="_blank" rel="noreferrer" title="打开影片信息来源页">${escapeHtml(text)}</a>`
    : escapeHtml(text);
  const year = hit.year ? `<span class="media-year">(${escapeHtml(hit.year)})</span>` : '';
  const original = hit.titleOriginal && hit.titleOriginal !== title
    ? `<span class="media-title-original" title="${attr(hit.titleOriginal)}">${escapeHtml(hit.titleOriginal)}</span>`
    : '';
  const english = hit.titleEnglish && ![title, hit.titleOriginal].includes(hit.titleEnglish)
    ? `<span class="media-title-original" lang="en">${linked(hit.titleEnglish)}</span>` : '';
  return `<div class="media-titles">
    <div class="media-title-line"><h3 class="media-title">${linked(title)}</h3>${year}</div>
    ${original}
    ${english}
  </div>`;
}

/** 主要演员行：参考 GPW 详情页的演员区（MovieInfo-artistPhoto / artistName）——
 *  头像 + 中英文名 + 斜体「饰演」+ 角色名。豆瓣给不到头像时用 user 图标占位
 *  （GPW 的 default_photo 同思路），整行横向滚动、不换行，免得十几位演员把卡片撑宽 */
function castRow(hit: SearchHit): string {
  if (!hit.casts?.length) return '';
  const names = hit.casts.map((cast) => `<span class="cast-name" title="${attr([cast.nameEn, cast.role ? `饰演 ${cast.role}` : ''].filter(Boolean).join(' · '))}">${escapeHtml(cast.name)}</span>`);
  return `<div class="media-cast media-fact"><span class="fact-label">${icon('user')}主演</span><div>${names.slice(0, 6).join(' / ')}${names.length > 6 ? `<details class="cast-more"><summary>展开其余 ${names.length - 6} 位</summary>${names.slice(6).join(' / ')}</details>` : ''}</div></div>`;
}

function mediaFacts(hit: SearchHit): string {
  const fields: Array<[string, string, string | undefined]> = [
    ['国家／地区', 'sites', hit.countries?.join(' / ')], ['语言', 'info', hit.languages?.join(' / ')],
    ['片长', 'history', hit.runtime], [hit.mediaType === 'tv' ? '首播日期' : '上映日期', 'calendar', hit.releaseDate],
    ['又名', 'film', hit.aliases?.join(' / ')], ['导演', 'user', hit.directors?.join(' / ')],
    ['编剧', 'edit', hit.writers?.join(' / ')],
  ];
  return `<div class="media-facts">${fields.filter(([, , value]) => value).map(([label, glyph, value]) => `<div class="media-fact"><span class="fact-label">${icon(glyph)}${label}</span><span>${escapeHtml(value!)}</span></div>`).join('')}</div>`;
}

const LEDGER_SORT_LABELS: Record<LedgerSortKey, string> = {
  site: '站点', title: '资源信息', subtitle: '副标题', size: '体积', seeders: '做种数', leechers: '下载中', completed: '完成', publishedAt: '发布时间',
};
const isFree = (hit: SearchHit): boolean => /(?:免费|free(?:leech)?|100%)/i.test(hit.promotion ?? '');

function ledgerHead(sort: WindowState['ledgerSort']): string {
  const columns: Array<[LedgerSortKey | null, string]> = [['title', '资源信息'], ['size', '体积'], ['seeders', '做种'], ['leechers', '下载中'], ['completed', '完成'], ['publishedAt', '发布时间'], [null, '操作']];
  return `<div class="ledger-head">${columns.map(([key, label], index) => key
    ? `<button type="button" class="ledger-sort${index ? ' num' : ''}${sort.key === key ? ' on' : ''}" data-ledger-sort="${key}" aria-sort="${sort.key === key ? (sort.dir === 'desc' ? 'descending' : 'ascending') : 'none'}">${label}${sort.key === key ? `<em>${sort.dir === 'desc' ? '↓' : '↑'}</em>` : ''}</button>`
    : `<span class="ledger-sort static">${label}</span>`).join('')}</div>`;
}

function rowChips(hit: SearchHit): string {
  const hdr = [...new Set(hit.title.match(/HDR(?:10\+?)?|\bDV\b|DoVi/gi) ?? [])];
  const labels = [hit.group, ...hdr, hit.subtitle, hit.official ? '官组' : undefined].filter(Boolean);
  return `<div class="ledger-chips">${labels.map((label) => `<span class="tag"><span class="tag-label">${escapeHtml(label!)}</span></span>`).join('')}</div>`;
}

function ledgerRow(hit: SearchHit, state: WindowState, hideSubtitle: boolean): string {
  const subtitle = !isEmpResult(hit) && hit.subtitleText ? cleanSubtitle(hit.subtitleText) : '';
  const origin = linkOrigin(hit.link);
  const cell = (label: string, value: string | undefined, cls: string) => `<span class="${cls}" data-label="${label}">${escapeHtml(value || '—')}</span>`;
  const date = hit.publishedAt ? hit.publishedAt.slice(0, 10) : undefined;
  return `<div class="ledger-row">
    <div class="ledger-resource">
      <a class="hit-title ledger-title" data-ext-link href="${attr(hit.link)}" title="${attr(hit.title)}">${escapeHtml(hit.title)}</a>
      ${hit.promotion ? `<span class="resource-promotion${isFree(hit) ? ' free' : ''}">${escapeHtml(hit.promotion)}</span>` : ''}
      ${hit.promotionEndsAt ? `<span class="muted">优惠截至 ${escapeHtml(hit.promotionEndsAt)}</span>` : ''}
      ${subtitle && !hideSubtitle ? `<div class="ledger-subtitle">${escapeHtml(subtitle)}</div>` : ''}
      <div class="resource-tags"><a class="ledger-site-link" data-ext-link href="${attr(origin || hit.link)}">${siteBadge(hit.siteId, hit.siteName, origin)}<span class="ledger-site-name">${escapeHtml(hit.siteName)}</span></a>${rowChips(hit)}</div>
    </div>
    ${cell('体积', hit.size, 'col-size')}${cell('做种', hit.seeders, 'col-stat up')}${cell('下载中', hit.leechers, 'col-stat down')}${cell('完成', hit.completed, 'col-stat')}${cell('发布时间', date, 'col-date')}
    <button type="button" class="ledger-download" data-search-download="${attr(hit.link)}" data-download-site="${attr(hit.siteId)}" aria-label="推送 ${attr(hit.title)} 到下载器" ${state.searchPush?.busy ? 'disabled' : ''}>${icon('download')}推送</button>
  </div>`;
}

function seasonSummary(summary: SeriesSummary | undefined, selected?: string): string {
  if (!summary) return '';
  const button = (key: string, label: string, count: number, sites: number, seeders?: number) => `<button type="button" class="season-stat${(selected ?? '') === key ? ' on' : ''}" data-resource-season="${attr(key)}" aria-pressed="${(selected ?? '') === key}"><strong>${label}</strong><span>${count} 条资源 · ${sites} 站</span>${seeders != null ? `<span>做种 ${seeders.toLocaleString('zh-CN')}</span>` : ''}</button>`;
  return `<section class="season-summary" aria-label="各季资源汇总"><div class="season-summary-heading"><strong>分季列表</strong><span>本次命中 ${summary.seasonCount} 季 · ${summary.count} 条资源 · ${summary.sites} 个站点</span></div><div class="season-summary-list">${button('', '全部季 / 合集', summary.count, summary.sites)}${summary.seasons.map(season => button(season.key, season.label, season.count, season.sites, season.seeders)).join('')}</div><span class="season-summary-note">按季筛选下方资源；跨季合集单列，统计仅包含本次搜索返回的资源。</span></section>`;
}

function resultCard(state: WindowState, group: SearchResultGroup, summary?: SeriesSummary): string {
  const hit = seriesMediaHit(group);
  const loading = state.mediaBusy.includes(hit.link);
  const view = state.resourceViews[group.key] ?? {};
  const sort = view.sort ?? state.ledgerSort;
  const resolutions = [...new Set(group.hits.map((row) => row.resolution).filter((value): value is string => !!value))].sort((a, b) => (parseInt(b) || 0) - (parseInt(a) || 0));
  const shown = group.hits.filter((row) => (!view.season || seasonLabel(row)?.key === view.season) && (!view.resolution || row.resolution === view.resolution) && (!view.free || isFree(row)) && (!view.official || row.official === true));
  const buckets = new Map<string, SearchHit[]>();
  for (const row of sortLedgerHits(shown, sort)) {
    const key = `${row.resolution || '其他画质'} / ${row.source || '其他来源'}`;
    buckets.set(key, [...(buckets.get(key) ?? []), row]);
  }
  const quality = (value: string, label: string) => `<button type="button" class="resource-chip${(view.resolution ?? '') === value ? ' on' : ''}" data-resource-resolution="${attr(value)}" aria-pressed="${(view.resolution ?? '') === value}">${escapeHtml(label)}</button>`;
  const toggle = (key: 'free' | 'official' | 'hideSubtitle', label: string) => `<button type="button" class="resource-chip${view[key] ? ' on' : ''}" data-resource-toggle="${key}" aria-pressed="${!!view[key]}">${label}</button>`;
  const totalSeeds = group.hits.reduce((sum, row) => sum + displayCount(row.seeders), 0);
  return `<li class="result-card media-card" data-result-group="${attr(group.key)}">
    <div class="media-card-main"><div class="media-rail">${posterBox(hit, loading)}</div><div class="media-body">
      <div class="media-kicker">${hit.mediaType === 'tv' ? '剧集' : hit.mediaType === 'movie' ? '电影' : '影视'}${hit.certification ? ` · ${escapeHtml(hit.certification)}` : ''}</div>
      <div class="media-head">${movieTitle(hit)}</div>
      <div class="media-summary"><span>${group.hits.length} 条资源 · ${group.siteCount} 个站点</span><span>做种数合计 ${group.hits.some((row) => row.seeders !== undefined) ? totalSeeds.toLocaleString('zh-CN') : '—'}${group.hits.some((row) => row.seeders === undefined) && group.hits.some((row) => row.seeders !== undefined) ? '（部分资源）' : ''}</span></div>
      <div class="media-info">${ratingBox(hit) || (group.series ? `<span class="muted">${group.hits.every(row => row.seriesInfoChecked) ? '暂未获取到第一季评分' : '第一季评分读取中…'}</span>` : '')}</div>${genreBox(hit)}${mediaFacts(hit)}${castRow(hit)}
    </div>
    <div class="media-synopsis"><div class="overview-heading">剧情简介</div>
      <div class="media-overview" data-overview>${hit.overview ? escapeHtml(hit.overview) : `<span class="muted">${loading ? '影片信息读取中…' : '暂无影片简介'}</span>`}</div><button type="button" class="overview-toggle" data-action="toggle-overview" hidden>展开全文 ▾</button>
    </div></div>
    <div class="resource-toolbar">
      ${seasonSummary(summary, view.season)}
      <div class="resource-filters">${quality('', '全部画质')}${resolutions.map((res) => quality(res, `${res}（${group.hits.filter((row) => row.resolution === res).length}）`)).join('')}${toggle('free', `仅看免费 ${group.hits.filter(isFree).length}`)}${toggle('official', `仅看官组 ${group.hits.filter((row) => row.official).length}`)}<button type="button" class="resource-chip" data-resource-reset>重置</button></div>
      <div class="resource-controls">${toggle('hideSubtitle', view.hideSubtitle ? '显示副标题' : '隐藏副标题')}<button type="button" class="resource-chip" data-resource-collapse>${view.collapsed ? '展开全部分组' : '折叠全部分组'}</button><label>排序 <select data-resource-sort aria-label="资源排序"><option value="default" ${sort.key === 'seeders' && sort.dir === 'desc' ? 'selected' : ''}>默认排序（做种最多）</option><option value="size" ${sort.key === 'size' ? 'selected' : ''}>体积最大</option><option value="publishedAt" ${sort.key === 'publishedAt' ? 'selected' : ''}>最新发布</option></select></label><span class="provider-sort">按${LEDGER_SORT_LABELS[sort.key]}${sort.dir === 'desc' ? '降序' : '升序'} · ${shown.length} 条</span></div>
    </div>
    <div class="result-ledger">${shown.length ? ledgerHead(sort) : '<div class="resource-empty">没有符合当前筛选条件的资源。<button type="button" data-resource-reset>重置筛选</button></div>'}${[...buckets].sort(([a], [b]) => (parseInt(b) || 0) - (parseInt(a) || 0) || a.localeCompare(b)).map(([key, rows]) => `<details class="resource-group" ${view.collapsed ? '' : 'open'}><summary>${escapeHtml(key)}<span>${rows.length} 条</span></summary>${rows.map((row) => ledgerRow(row, state, !!view.hideSubtitle)).join('')}</details>`).join('')}</div>
  </li>`;
}

const SEARCH_SITE_SORT_OPTIONS: Array<{ value: SiteSortKey; label: string }> = [
  { value: 'default', label: '导入顺序' },
  { value: 'name', label: '站点名称' },
  { value: 'address', label: '地址' },
  { value: 'type', label: '类型' },
  { value: 'created', label: '添加时间' },
];

/** 资源链接的 origin：绝对 URL 取 origin，相对/异常地址返回空串（不给可点链接） */
function linkOrigin(link: string | undefined): string {
  if (!link) return '';
  try { return new URL(link).origin; } catch { return ''; }
}

/** 站点徽标底色色相：按站点 id 取稳定值，同一站点每次渲染同色，方便肉眼认站 */
function siteBadgeHue(siteId: string): number {
  let hash = 0;
  for (const char of siteId) hash = (hash * 31 + char.codePointAt(0)!) % 360;
  return hash;
}

/** 站点徽标文字：中文站名取前两字，英文站名取首字母缩写（最多两个字符） */
function siteInitials(name: string): string {
  const text = name.trim();
  if (!text) return '?';
  if (/^[\u3400-\u9fff]/.test(text)) return text.slice(0, 2);
  const words = text.split(/[\s._-]+/).map((word) => word.replace(/[^0-9a-zA-Z]/g, '')).filter(Boolean);
  if (words.length === 0) return text.slice(0, 2);
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return (words[0]![0]! + words[1]![0]!).toUpperCase();
}

/** 站点徽标：优先用站点自己的 favicon，一眼认出是哪个站；图标取不到（站上没有
 *  favicon.ico、被拦、或者是个透明空图标）时退回色块 + 缩写，徽标不空着。
 *  <img> 失败走 window.pocketSiteIconFallback（main.ts）切到退化形态。 */
function siteBadge(siteId: string, siteName: string, origin: string): string {
  const hue = siteBadgeHue(siteId);
  const icon = origin ? `<img class="site-badge-img" src="${attr(siteIconUrl(origin))}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="window.pocketSiteIconFallback&&window.pocketSiteIconFallback(this)">` : '';
  return `<span class="site-badge" style="--badge-hue:${hue}">${icon}<span class="site-badge-text">${escapeHtml(siteInitials(siteName))}</span></span>`;
}

/** 站点地址的 host 部分（排序键：按域名比按完整 URL 更符合直觉） */
function pickerHost(address: string): string {
  return address.replace(/^https?:\/\//, '').split('/')[0] ?? address;
}

/**
 * 搜索站点选择器的可见站点：按过滤词（名称 / 地址 / 简称）过滤，再按排序字段输出。
 * 渲染与「全选 / 清空」共用这一份——按钮作用范围必须和眼前看到的列表一致，
 * 否则带过滤词时全选会静默改到一堆看不见的站点。
 */
export function visibleSearchSites(state: WindowState): StoredSite[] {
  const enabled = state.sites.filter((site) => site.enabled);
  const tagged = state.searchSiteTag
    ? enabled.filter((site) => siteTagLabels(site).includes(state.searchSiteTag))
    : enabled;
  const keyword = state.searchSiteQuery.trim().toLowerCase();
  const matched = keyword
    ? tagged.filter((site) => site.name.toLowerCase().includes(keyword)
      || site.address.toLowerCase().includes(keyword)
      || (site.meta?.aka ?? []).some((aka) => aka.toLowerCase().includes(keyword)))
    : tagged;
  if (state.searchSiteSort === 'default') return matched;
  const direction = state.searchSiteSortDesc ? -1 : 1;
  const value = (site: StoredSite): string | number => {
    switch (state.searchSiteSort) {
      case 'name': return site.name;
      case 'address': return pickerHost(site.address);
      case 'type': return siteTypeLabel(site);
      case 'created': return site.createdAt;
      default: return 0;
    }
  };
  return [...matched].sort((a, b) => {
    const left = value(a);
    const right = value(b);
    const result = typeof left === 'number' && typeof right === 'number'
      ? left - right
      : String(left).localeCompare(String(right), 'zh-CN');
    return result * direction;
  });
}

/** 搜索前站点选择器：默认全部启用站点，勾选结果直接作为本次聚合搜索的目标。 */
function searchSitePicker(state: WindowState): string {
  const enabled = state.sites.filter((site) => site.enabled);
  if (enabled.length === 0) {
    return '<p class="search-site-empty">没有启用的站点，请先在「站点管理」启用站点。</p>';
  }
  const visible = visibleSearchSites(state);
  const selected = selectedSearchSites(state);
  const selectedIds = new Set(selected.map((site) => site.id));
  const allSelected = selected.length === enabled.length;
  const searchTags = [...new Set(enabled.flatMap((site) => siteTagLabels(site)))].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  return `<div class="search-site-picker">
    <button type="button" class="search-site-toggle" data-action="toggle-search-sites" aria-expanded="${state.searchSitesOpen}">
      ${icon('sites')}<span>搜索站点</span><strong>${allSelected ? `全部 ${enabled.length}` : `${selected.length} / ${enabled.length}`}</strong>
      <span class="search-site-hint">${allSelected ? '点击取消不想查询的站点' : '仅查询已勾选站点'}</span><span class="search-site-caret" aria-hidden="true">▾</span>
    </button>
    ${state.searchSitesOpen ? `<div class="search-site-body">
      <div class="search-site-actions">
        <button type="button" class="link" data-action="search-sites-all" title="勾选下面列表中的站点">全选</button>
        <button type="button" class="link" data-action="search-sites-none" title="取消勾选下面列表中的站点">清空</button>
        <span class="muted">聚合搜索只请求已勾选且启用的站点</span>
        <span class="site-list-count">列表 ${visible.length} / ${enabled.length} 个</span>
      </div>
      <div class="toolbar search-site-toolbar">
        <label class="search-field grow search-site-query-field">${icon('search')}<input type="search" data-search-site-query data-focus-key="search-site-query" placeholder="查找站点名称 / 地址" value="${attr(state.searchSiteQuery)}"></label>
        <label class="search-site-tag-field"><span>标签</span><select data-search-site-tag aria-label="按标签筛选并勾选站点"><option value="">全部</option>${searchTags.map((tag) => `<option value="${attr(tag)}"${state.searchSiteTag === tag ? ' selected' : ''}>${escapeHtml(siteTagDisplayName(tag))}</option>`).join('')}</select></label>
        <label class="site-sort-field"><span>排序</span><select data-search-site-sort>${SEARCH_SITE_SORT_OPTIONS.map((option) => `<option value="${option.value}"${state.searchSiteSort === option.value ? ' selected' : ''}>${escapeHtml(option.label)}</option>`).join('')}</select></label>
        <button type="button" class="ghost site-sort-dir" data-action="toggle-search-site-sort-dir" title="切换升序/降序" ${state.searchSiteSort === 'default' ? 'disabled' : ''}>${state.searchSiteSortDesc ? '降序 ↓' : '升序 ↑'}</button>
      </div>
      ${visible.length > 0 ? `<div class="search-site-grid" data-scroll-key="search-site-grid">${visible.map((site) => `<div class="search-site-option">
        <input type="checkbox" data-search-site="${site.id}" ${selectedIds.has(site.id) ? 'checked' : ''} data-focus-key="search-site-${site.id}">
        <a class="search-site-open" data-ext-link href="${attr(siteOrigin(site))}" title="在新标签页打开 ${attr(site.name)}"><span><strong>${escapeHtml(site.name)}</strong><small>${escapeHtml(siteTypeLabel(site))} · ${escapeHtml(pickerHost(site.address))}</small></span>${icon('expand')}</a>
      </div>`).join('')}</div>` : '<p class="empty-hint">没有匹配的站点，换个关键词或清除筛选。</p>'}
    </div>` : ''}
  </div>`;
}

/** 查询概况条：逐站展示本次检索的命中数 / 失败原因。
 *  某站零结果时用户能分清是「站点没有」还是「查询失败」，而不是整站从结果里悄悄消失；
 *  失败原因直接露出来，排查检索适配问题时不用再去展开折叠的错误框。
 *  有命中的站同时是站点筛选开关：点一下只看该站（与筛选栏「站点」多选同一份 state，
 *  两边状态联动），再点一下取消；零结果 / 失败的站没东西可筛，保持纯展示。 */
function outcomeStrip(state: WindowState): string {
  if (state.searchOutcomes.length === 0) return '';
  const pills = state.searchOutcomes.map((outcome) => {
    const site = state.sites.find((item) => item.id === outcome.siteId);
    const name = site?.name ?? outcome.siteId;
    if (outcome.error) {
      return `<span class="outcome fail" title="${attr(`${name}：${outcome.error}`)}">${escapeHtml(name)}<em>✕</em></span>`;
    }
    if (outcome.hits === 0) {
      return `<span class="outcome zero" title="${attr(`${name}：检索成功，但没有匹配结果`)}">${escapeHtml(name)}<em>0</em></span>`;
    }
    const on = state.filters.siteIds.includes(outcome.siteId);
    const tip = `${name}：命中 ${outcome.hits} 条 · 点击${on ? '取消只看该站' : '只看该站'}`;
    return `<button type="button" class="outcome ok${on ? ' on' : ''}" data-action="toggle-site-filter" data-site-id="${attr(outcome.siteId)}" aria-pressed="${on}" title="${attr(tip)}">${escapeHtml(name)}<em>${outcome.hits}</em></button>`;
  }).join('');
  return `<div class="outcome-strip" aria-label="各站检索概况">${pills}</div>`;
}

/**
 * 精准匹配的候选影片面板：两段式搜索的第一阶段。
 * 关键词先查豆瓣拿到候选影片（海报 / 片名 / 原片名 / 年份 / 评分），用户选中某一条后
 * 再由系统按「片名 + 年份」精确检索各站——比直接把用户输入的关键词下发站点靠谱，
 * 也不会取代原来的关键词搜索（两者并存，用户自己选）。
 */
function mediaCandidatePanel(state: WindowState): string {
  if (state.mediaCandidates.length === 0) return '';
  const cards = state.mediaCandidates.map((info, index) => {
    const source = mediaSource(info);
    const badge = source ? `<a class="media-source-badge ${source.kind}" data-ext-link href="${attr(source.url)}" target="_blank" rel="noreferrer" aria-label="在${source.kind === 'douban' ? '豆瓣' : 'TMDB'}查看${attr(info.title)}">${source.label}</a>` : '';
    const term = preciseMediaQuery(info, state.mediaSearchAllSeasons);
    // 海报底下垫 film 图标：代理补图也失败移除 <img> 时露出占位，避免空白方块
    const poster = info.posterUrl
      ? `<span class="candidate-poster has">${icon('film')}<img src="${TRANSPARENT_IMAGE}" data-media-src="${attr(info.posterUrl)}" data-fallback="${attr(info.posterFallbackUrl ?? '')}" alt=""></span>`
      : `<span class="candidate-poster">${icon('film')}</span>`;
    const original = info.originalTitle ? `<span class="candidate-original">${escapeHtml(info.originalTitle)}</span>` : '';
    const meta = [info.year ? `(${escapeHtml(info.year)})` : '', info.rating ? `${escapeHtml(info.rating)} 分` : ''].filter(Boolean).join(' · ');
    return `<li class="candidate-card">
      <button type="button" class="candidate-select" data-action="pick-media-candidate" data-index="${index}" ${state.mediaCandidatePicking !== null || state.searchBusy ? 'disabled' : ''} aria-label="选择${attr(info.title)}${info.year ? ` ${attr(info.year)}` : ''}并搜索" title="按「${attr(term)}」检索；选中后补齐影片语言和片名"></button>
        ${poster}
        <span class="candidate-body">
          <span class="candidate-title-line">${badge}<span class="candidate-title">${escapeHtml(info.title)}</span></span>
          ${original}
          <span class="candidate-meta">${state.mediaCandidatePicking === index ? '读取片名中…' : meta}</span>
        </span>
    </li>`;
  }).join('');
  return `<div class="media-candidates">
    <div class="candidate-head">
      <strong>选择影片</strong>
      <button type="button" class="link" data-action="clear-media-candidates">取消</button>
    </div>
    <label class="candidate-search-scope">搜索范围 <select data-media-search-scope ${state.mediaCandidatePicking !== null || state.searchBusy ? 'disabled' : ''}><option value="entry" ${state.mediaSearchAllSeasons ? '' : 'selected'}>按条目（片名＋年份）</option><option value="all" ${state.mediaSearchAllSeasons ? 'selected' : ''}>剧集全部季（仅剧名）</option></select><span>${state.mediaSearchAllSeasons ? '不限定年份或季号，同一剧集汇总展示。' : '搜索整部剧时，请选择“剧集全部季”。'}</span></label>
    <ul class="candidate-list">${cards}</ul>
  </div>`;
}

function searchPushPanel(state: WindowState): string {
  const pending = state.searchPush;
  if (!pending) return '';
  const server = state.downloader.servers.find((item) => item.id === pending.serverId);
  const directories = server ? downloadDirectories(server) : [];
  if (server?.defaultDirectory && !directories.some((directory) => directory.path === server.defaultDirectory)) {
    directories.unshift({ name: '默认目录', path: server.defaultDirectory });
  }
  return `<div class="search-push-shade"><section class="search-push-panel" role="dialog" aria-modal="true" aria-labelledby="search-push-title">
    <h3 id="search-push-title">推送到下载器</h3><p class="search-push-resource">${escapeHtml(pending.hit.title)}</p>
    <label class="field"><span>下载器</span><select data-search-push-server ${pending.busy ? 'disabled' : ''}><option value="">请选择下载器</option>${state.downloader.servers.map((item) => `<option value="${attr(item.id)}" ${item.id === pending.serverId ? 'selected' : ''}>${escapeHtml(item.name)}${item.isDefault ? '（默认）' : ''}</option>`).join('')}</select></label>
    ${server ? `<label class="field"><span>下载目录</span><select data-search-push-directory ${pending.busy ? 'disabled' : ''}>${directories.length ? `<option value="" disabled ${pending.directory === null ? 'selected' : ''}>请选择下载目录</option>${directories.map((directory) => `<option value="${attr(directory.path)}" ${directory.path === pending.directory ? 'selected' : ''}>${escapeHtml(directory.name)} · ${escapeHtml(directory.path)}</option>`).join('')}` : '<option value="">使用下载器自身默认目录</option>'}</select></label>` : ''}
    ${pending.error ? `<p class="page-message" role="alert">${escapeHtml(pending.error)}</p>` : ''}
    <div class="form-actions"><button type="button" class="primary" data-search-push-confirm ${!server || pending.directory === null || pending.busy ? 'disabled' : ''}>${pending.busy ? '正在抓取并推送…' : '下载'}</button><button type="button" class="ghost" data-search-push-cancel ${pending.busy ? 'disabled' : ''}>取消</button></div>
  </section></div>`;
}

export function searchPanel(state: WindowState): string {
  const facets = facetOptions(state.searchHits);
  const visible = filterHits(state.searchHits, state.filters);
  const groups = groupDisplayHits(visible);
  const seasons = seriesSeasonSummaries(groups);
  const allGroups = groupDisplayHits(state.searchHits);
  const merged = state.searchHits.length - allGroups.length;
  const selectedSites = selectedSearchSites(state);
  const errors = state.searchErrors.length > 0
    ? `<details class="error-box"><summary>${state.searchErrors.length} 个站点查询失败</summary><ul>${state.searchErrors.map((error) => {
        const site = state.sites.find((item) => item.id === error.siteId);
        return `<li>${escapeHtml(site?.name ?? error.siteId)}：${escapeHtml(error.message)}</li>`;
      }).join('')}</ul></details>`
    : '';
  const searched = state.searchCompleted || state.searchOutcomes.length > 0 || state.searchErrors.length > 0;
  const emptyMessage = state.searchBusy ? '正在等待首批站点返回结果…'
    : !searched ? '输入关键词后点「搜索」，在多个启用站点同时检索并合并结果。'
      : state.searchErrors.length > 0 ? `本次搜索未获取到资源，${state.searchErrors.length} 个站点查询失败，请查看下方失败原因。`
        : `未找到与「${state.searchKeyword}」匹配的资源，请更换关键词或检查已选站点。`;
  const results = state.searchHits.length === 0
    ? `<p class="empty-hint" role="status">${escapeHtml(emptyMessage)}</p>`
    : groups.length === 0
      ? '<p class="empty-hint">当前筛选条件下没有搜索结果。</p>'
      : `<ul class="result-list">${groups.map((group) => resultCard(state, group, seasons.get(group.key))).join('')}</ul>`;
  // 分批水合提示：未读过影片信息的资源组（超出首批上限的部分）可点「继续读取」
  const pendingMedia = allGroups.filter((group) => lacksMediaInfo(group.primary)).length;
  const mediaMoreBar = pendingMedia > 0 && !state.searchBusy
    ? `<div class="hydrate-more-bar"><span>还有 ${pendingMedia} 个资源未读取影片信息（为限流保护分批读取）</span><button type="button" class="ghost" data-action="hydrate-more">继续读取</button></div>`
    : '';
  const filtered = state.searchHits.length > 0
    ? `<p class="result-count">共 ${state.searchHits.length} 条结果，合并为 ${allGroups.length} 个资源${merged > 0 ? `（隐藏 ${merged} 条跨站重复）` : ''} · 筛选后 ${groups.length} 个${isFilterEmpty(state.filters) ? '' : ' · <button type="button" class="link" data-action="reset-filters">重置筛选</button>'}</p>`
    : '';
  const liveResultCount = state.searchBusy
    ? `<p class="result-count live-result-count">实时预览 · 已找到 ${state.searchHits.length} 条资源，合并为 ${allGroups.length} 个${merged > 0 ? `（${merged} 条跨站重复）` : ''}</p>`
    : '';
  const progress = state.searchBusy && state.searchProgress
    ? (() => {
        const { done, total, lastSiteId } = state.searchProgress;
        const lastSite = lastSiteId ? state.sites.find((site) => site.id === lastSiteId)?.name : null;
        const percent = total > 0 ? Math.round(done / total * 100) : 0;
        return `<section class="search-progress" role="status" aria-live="polite" aria-label="站点搜索进度">
          <div class="search-progress-heading"><strong>${done === 0 ? '正在启动搜索' : '搜索进行中'}</strong><span class="search-progress-count">${done}/${total}</span></div>
          <div class="search-progress-track" role="progressbar" aria-label="已完成站点数" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}"><span style="width:${percent}%"></span></div>
          <p>${lastSite ? `最近完成：${escapeHtml(lastSite)}` : '正在连接所选站点'} · 已找到 ${state.searchHits.length} 条资源</p>
        </section>`;
      })()
    : '';
  const historyBar = state.searchHistory.length > 0
    ? `<div class="search-history-bar"><span class="muted">最近搜索</span>${state.searchHistory.map((keyword) => `<button type="button" class="hchip" data-history="${attr(keyword)}">${escapeHtml(keyword)}</button>`).join('')}</div>`
    : '';
  const activeCount = activeFilterCount(state);
  const filterBody = `
      ${multiFilter(state, 'siteIds', '站点', facets.sites.map((site) => ({ value: site.id, label: `${site.name} (${site.count})` })), state.filters.siteIds)}
      ${multiFilter(state, 'resolution', '分辨率', facets.resolutions.map((value) => ({ value, label: value })), state.filters.resolution)}
      ${multiFilter(state, 'source', '资源来源', facets.sources.map((value) => ({ value, label: value })), state.filters.source)}
      ${multiFilter(state, 'subtitle', '字幕', facets.subtitles.map((value) => ({ value, label: value })), state.filters.subtitle)}
      ${multiFilter(state, 'group', '制作组', facets.groups.map((value) => ({ value, label: value })), state.filters.group)}`;
  return `<div class="subpanel search-panel">
    <div class="search-bar">
      <label class="search-field grow">${icon('search')}<input type="search" data-search-keyword data-focus-key="search-keyword" list="search-history-list" placeholder="关键词：电影名 / 剧集名 / 制作组，或 IMDb 编号（tt 开头）" value="${attr(state.searchKeyword)}"><datalist id="search-history-list">${state.searchHistory.map((keyword) => `<option value="${attr(keyword)}">`).join('')}</datalist></label>
      <button type="button" class="primary" data-action="search" ${state.searchBusy || selectedSites.length === 0 ? 'disabled' : ''}>${state.searchBusy ? '搜索中…' : `搜索 ${selectedSites.length} 站`}${icon('arrow')}</button>
      <button type="button" class="ghost" data-action="search-media" ${state.mediaCandidateBusy || state.searchBusy ? 'disabled' : ''} title="先在豆瓣列出候选影片，选中后按「片名 + 年份」精确检索各站点">${state.mediaCandidateBusy ? '检索中…' : '精准匹配'}${icon('film')}</button>
    </div>
    ${progress}
    ${searchSitePicker(state)}
    ${historyBar}
    ${mediaCandidatePanel(state)}
    ${outcomeStrip(state)}
    ${state.searchBusy ? '' : `<div class="filter-bar" data-filter-bar>
      <button type="button" class="filter-toggle" data-action="toggle-filters" aria-expanded="${state.searchFiltersOpen}">
        ${icon('filter')}<span>筛选条件</span>${activeCount > 0 ? `<em>${activeCount}</em>` : ''}<span class="filter-toggle-hint">${state.searchFiltersOpen ? '收起' : '展开'}</span>
      </button>
      ${state.searchFiltersOpen ? `<div class="filter-body">${filterBody}</div>` : ''}
    </div>`}
    ${state.searchBusy ? liveResultCount : filtered}
    ${results}
    ${mediaMoreBar}
    ${errors}
    ${searchPushPanel(state)}
  </div>`;
}
