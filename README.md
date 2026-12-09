# Pocket Evo Chrome / Edge

一个用于 Pocket Evo App 快速添加与管理 PT 站点的浏览器扩展（Chrome / Safari）。它可以从已登录的站点读取导入所需的配置并生成扫码导入的二维码，也提供独立的管理窗口：站点库、多站聚合搜索、用户信息与做种统计、下载器推送、备份恢复。


当前 Chrome / Edge 版本：**v1.0.16**。下载见 [Releases](https://github.com/chdshitou/pocket-evo-chrome/releases/latest)。Safari 使用独立仓库，版本号保持一致：[Pocket Evo Safari](https://github.com/chdshitou/pocket-evo-safari)。

Chrome / Edge 由本仓库独立维护，与 pocket-qt-extension 项目无关。

## 安装 Chrome / Edge 版本

1. 下载 Release 中的 `pocket-evo-chrome-edge-v1.0.16.zip` 并解压到固定目录。
2. 打开 Chrome 的 `chrome://extensions` 或 Edge 的 `edge://extensions`，开启开发者模式。
3. 选择「加载已解压的扩展程序」，选中包含 `manifest.json` 的目录。
4. 更新时替换原目录中的文件，再在扩展管理页点击重新加载。

Chrome 清单要求版本 132 或更高；Edge 使用同一份 Chromium 扩展包。GitHub ZIP 为开发者模式安装包，不会像浏览器商店扩展一样自动更新。


## 界面

- **弹窗（看板）**：展示站点数量、总上传量、总下载量、总做种数、总做种体积；「更多设置」打开独立窗口。
- **管理页面**（`window.html`，在浏览器标签页打开）：左侧功能菜单 + 右侧内容；站点跳转直接打开标签页，不再注入返回插件按钮。
  - **站点管理**：带表头的站点清单（启停 / 类型 / 状态 / 标签 / 统计 / 删除 / 单站读取 / 重新生成二维码）；标签统一英文（中文分类在 `normalizeSiteTags` 归一，PT-depiler 的「电影 / 剧集 / 学习 …」映射到 `MOVIE / TV / LEARNING …`，书签导入只写中文分类的站也按英文统计）、聚合搜索（搜索前勾选参与查询的站点，勾选结果会记住，刷新/重开窗口仍是上次那批；跨站相同资源合并为一张影片卡片，默认展示种子数最多的来源，可展开全部站点；筛选条件为站点、分辨率、资源来源、字幕、制作组五个多选下拉）、一键导入（扫描浏览器历史与收藏夹，比对 PT-depiler 站点目录后勾选入库）、一键读取（并发读取所有启用站点的用户信息与做种统计，结果写入弹窗看板；列表支持按名称/地址查找、按导入顺序/名称/地址/类型/状态/添加时间排序、按标签筛选、勾选「只看待补读」，全选/清空只作用于当前可见站点）、扫码 / 手动添加（读取已打开标签页生成二维码，或保存到站点库）。
  - **系统设置**：包含「下载器管理」「API 设置」「搜索性能」「外观」等子面板。下载器支持 qBittorrent / Transmission / aria2 配置、连接测试与种子推送；「API 设置」集中配置外部影片 API——TMDB Key 为缺失中文信息的国外站点兜底补齐影片类别与简介，OMDb Key（留空用内置共享 Key）为没有 IMDb 评分的站点补评分与票数；「搜索性能」调节聚合搜索的限流参数，时间一律用「秒」（站点请求超时 15 秒 / 站点搜索并发 4 / 详情页请求间隔 0.4 秒 / 影片信息并发 2 / 单批水合数量 40，均有可调范围与说明，可一键恢复默认）。原 `#downloader` 入口兼容跳转到系统设置的下载器面板。
  - **备份恢复**：导出 / 恢复包含全部站点（含登录凭据）、下载器和系统设置的 `.json` 明文备份，可在其它设备直接恢复；文件包含 Cookie、API Key 等凭据，请勿分享。
  - **关于**：版本与数据说明。

### 搜索结果一键推送

- 每条资源标题左侧的 `[DL]` 推送该条资源，不是整组资源或整个搜索结果。
- 在「系统设置 → 下载器管理」点击「设为默认」，全局最多一个默认下载器；可再次取消，编辑与备份保留此设置。
- 只有一个下载器时自动使用它；多个下载器有默认项则使用默认项，否则先选择下载器。
- 下载目录优先使用该下载器配置的默认目录；没有默认目录且只有一个预设时使用该预设；多个预设时必须选择。没有任何目录配置时交给下载器自身的默认目录。
- 只抓取明确的种子下载链接；存在多个版本而无法确认具体版本时提示打开详情选择，不随意取第一条。推送前校验种子格式，防止将登录页或拦截页上传至下载器。推送期间禁用重复操作。
- 下载确认按钮为「下载」。下载器设置中的「用户标签」支持中英文逗号分隔，qBittorrent 使用 `tags`，Transmission 在添加成功后按新增任务 ID 设置 `labels`；Aria2 不支持用户标签，会提示未应用。旧「分类/标签」配置无需重填（为兼容旧备份，存储字段仍为 `category`），今后按用户标签发送，不再写入 qBittorrent 分类；不会修改已经下载的任务。
- FRDS 的新列表布局将中文介绍放在链接中、英文发布名放在下一行，解析时分别提取，避免英文关键词在本地匹配时被误过滤。无匹配、搜索中及失败状态均显示对应提示，不再显示初始搜索说明。
- FRDS 多词查询在站内「与」模式无结果时，自动使用「准确」模式重试一次（例如 `The Odyssey`），最终仍执行本地关键词复核；请求失败和未识别页面单独提示。
- MT 的 `[DL]` 通过 API Key 生成当前种子的下载链接，支持受限下载域跳转，不转发站点 Cookie/API Key。关闭下载弹窗（取消、Escape 或成功）后恢复资源列表滚动位置与原 `[DL]` 焦点。

## 开发

需要 Node.js 24 或兼容版本。

```bash
npm install
npm test
npm run build
```

构建产物位于 `dist/` 目录。

## 安装（Chrome）

1. 运行 `npm run build`；
2. 在 Chrome 中打开 `chrome://extensions`；
3. 开启“开发者模式”；
4. 点击“加载已解压的扩展程序”；
5. 选择构建后的 `dist/` 目录。

插件需要 Chrome 132 或更高版本。打开 PT 站页面后，点击插件图标在侧边栏看统计，点「更多设置」打开独立窗口。

Safari 版的构建与签名见 [SAFARI.md](SAFARI.md)。

## 站点支持范围

### 影片信息水合（聚合搜索）

搜索结果按跨站资源合并展示为影片卡片：左侧为网站海报、豆瓣 / IMDb / 烂番茄 / Metacritic / Letterboxd 评分（徽标 + 分数，副分数悬停展示）与影片类别，右侧为站点标签、资源原始标题、中文片名 + 原片名、中文副标题、影片简介与主要演员行（头像 + 中英文名 + 饰演角色，无头像时用占位图标）。除关键词搜索外还提供「精准匹配」：先按关键词查豆瓣列出候选影片，豆瓣无候选时由 TMDB 补充；选中后读取影片语言与片名，华语使用英文片名，非华语使用原片名，并带年份检索。语言判断优先用 TMDB 原始语言或豆瓣主要语言，不把中文译名当作华语片；缺少目标片名时使用可用片名并显示回退提示。候选片名左侧「豆」/「TMDB」标识独立跳转来源页，不触发搜索。影片信息区的主片名、原片名和英文片名可跳转信息来源页；站点提供的片名回到站点详情页。影片信息按优先级合并：

- 影片类别：豆瓣 > TMDB > 网站（不显示时省略该区）；
- 影片简介：网站中文简介 > 豆瓣 > TMDB > 网站原始简介；
- 中文副标题：网站译名 / 中文副标题 > 豆瓣 > TMDB，按「片名（年份）」「片名 第X季 第Y集（年份）」「片名 第X季 全N集（年份）」拼装，无中文片名则不显示；
- 原片名：豆瓣 `original_title` > TMDB `original_title` > 站点副标题里的英文段，与主片名相同时不显示；
- 主要演员：豆瓣 `casts`（头像取大图 + 中英文名 + 角色），其它来源没有演员数据时不显示整行；
- IMDb 评分与票数：站点详情页 > OMDb 检索（详情页没有时按 IMDb 编号或「片名 + 年份」补，参考 douban-rating-master-lite；OMDb 用内置共享 Key，可在设置里换成个人免费 Key）；
- 烂番茄 / Metacritic / Letterboxd 评分：三家影片页独立抓取（按 OMDb 归一片名拼 slug，页面标题校验），单家失败不影响其余；点击徽标跳转对应影片页。

为降低被风控的风险，水合全程限流：同一资源只抓一次详情页（去重后并发 2、请求间隔 0.4 秒）；豆瓣请求间隔 400ms、失败重试 1500ms；TMDB 间隔 100ms、失败重试 1500ms；OMDb 间隔 200ms；烂番茄 / Metacritic / Letterboxd 页面请求三家共用 300ms 闸门、单源 12s 超时；豆瓣 / TMDB / OMDb / 外部评分结果（含负结果）均缓存 30 天。单次搜索最多自动水合 40 个资源组，更多资源点结果区「继续读取」分批补齐。站点检索本身按并发数（默认 4）分批打出、单站请求超时 15 秒，超时的站记为「该站查询失败」而不拖住整场搜索；以上并发 / 间隔 / 超时 / 批量都可在「系统设置 → 搜索性能」里按站点数量与网络情况调节（时间项以秒为单位，间隔支持 0.1 秒一档的小数）。

完整的逐站读取/搜索清单、PT-depiler 对照与原因见 [站点支持审计](docs/site-support-audit.md)。目录收录与扫码识别不代表已接入账号统计或聚合搜索。现有通用规则也需要已登录页面逐站验证；无法解析的空白页、登录页和 JSON 不会再被统计为“做种 0、读取成功”。

### 已接入的站点架构

搜索与账号统计按 PT-depiler 目录的 `schema` 分流，请求路径取自目录的 `searchPath` / `categoryKey`，不靠猜：

| 架构族 | 代表站点 | 检索方式 | 账号统计 |
| --- | --- | --- | --- |
| NexusPHP | HDChina / 北洋园 / CMCT / PTerClub / HDW / inTheShadow / Audiences | `torrents.php` / `search.php` / `browse.php` | `userdetails.php` + 做种列表 |
| Unit3D | Blutopia / AsianCinema | `torrents?name=`（旧版 `search` 一并带上） | 顶栏统计条 `ratio-bar__*`，回退 `/api/user/<user>`；结果行按表头 `title` + 列 class `torrent-search--list__seeders/__leechers` 取做种/下载 |
| Gazelle / GazelleJSONAPI / Luminance | PTP / Anthelion / HDF / BTN / GPW / AlphaRatio | `torrents.php` 或 `ajax.php?action=browse` | `index.php` + `action=user`，回退 `user.php` |
| XBTIT | HD-Space / HD-Torrents | `index.php?page=torrents` / `torrents.php` | `index.php?page=userdetails` + 做种页 |
| FileList / Cinemageddon | FileList / Cinemageddon | `browse.php?search=` | `userdetails.php` + 做种列表 |
| AbstractPrivateSite / PrivateSite | Bibliotik / IPTorrents / KaraGarga / TorrentLeech / 星空 / HDBits | 各站 `searchPath` | 各站用户页 + 通用「标签→值」提取 |
| mTorrent | M-Team | `POST /api/torrent/search` | `/api/member/profile` + `/api/tracker/myPeerStatistics` |
| F3NIX | BeyondHD | `POST /api/torrents` | `/api/user` |
| AvistazNetwork / SunnyPT / TNode | ExoticaZ / Sunny / 朱雀 | 各站 `searchPath` | 各站用户页 + 通用「标签→值」提取 |
| 公开索引站 | Byrutor / EZTV / Mikan | 各站 `searchPath` | 无（只有检索，读取统计会明确提示） |

mTorrent 与 F3NIX 强依赖 API Key：未在站点编辑里填写时，搜索会直接提示需要 API Key，不会去抓前端路由的空壳页面。

使用本地 PT-depiler 源码重新生成清单：`npm run audit:sites -- /tmp/PT-depiler-fresh`。

## 权限说明

- `tabs` / `scripting` / `cookies` / `storage` + 全量 host 权限：读取已登录站点的页面与 Cookie，用于识别架构、生成导入二维码、聚合搜索与统计。
- `history` / `bookmarks`（**可选权限**，仅在使用「一键导入」时弹窗申请）：在本机比对出你访问过的 PT 站点，不用于任何其它用途。

## 隐私与安全

- 插件不会把站点配置或凭据发送到网络；
- 配置、凭据和统计保存在本机浏览器存储中；导出的备份文件保存在用户选择的下载位置；
- 导出的备份含明文登录凭据，请妥善保管，勿分享或公开上传；
- Cookie、Token、UID 和 Passkey 默认遮挡；
- 二维码包含站点登录凭据，请勿截图或分享；
- 二维码的压缩编码不是加密；
- 历史 / 收藏夹仅在授权后于本机匹配，Safari 等不支持该可选权限的浏览器可改用「扫码 / 手动添加」。

## License

本项目使用 [MIT License](LICENSE) 开源。
