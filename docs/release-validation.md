# Chrome / Edge 与 Safari v1.0.16 发布验证

- 发布目录与原开发目录隔离；未读取浏览器用户资料、在线站点或站点配置备份。
- 页面样本中的 AuthKey、TorrentPass、Passkey、nonce 和 token 已替换为固定占位值；邮箱地址已替换为 example.test。
- 对全部 HTML 样本复核了命名凭据字段：仅保留明确的固定测试占位值，没有未分类的长 token/key。Unit3D 原先被识别为 key 的三个值是框架 DOM 行标识，发布样本已移除这些无关属性。
- 源码与两个 ZIP 中未发现私钥、GitHub Token、AWS Access Key、凭据文件或配置备份。
- 发布的 Safari Xcode 工程不包含个人 DEVELOPMENT_TEAM；Chrome 构建脚本仅在显式配置环境变量后注入签名团队。
- Chrome 类型检查及构建通过；Safari 版本检查通过，App / Extension / manifest 均为 1.0.16，资源与源码目录一致。
- 全量测试为 1130 通过、30 失败，剩余失败均属于此前已知失败项，版本号一致后原有一项版本测试已通过。脱敏后的资源字段相关回归测试为 146 项通过。
- Safari ZIP 的 App 是 arm64、最低 macOS 27.2、ad-hoc 签名、未公证；本机安装的开发签名 App 未被修改。
- Release 附带 SHA256SUMS.txt。Chrome / Edge 未进行真机交互验证，资源站点未进行在线验证。
