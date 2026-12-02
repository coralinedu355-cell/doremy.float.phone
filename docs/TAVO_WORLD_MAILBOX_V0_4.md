# World Bridge v0.4 — Cloudflare 独立信箱

## 实机基础设施证据
用户创建 Worker tavo-world-bridge、私有 R2 bucket tavo-world-bridge，绑定 MAILBOX，配置 Worker Secret WORLD_BRIDGE_PAIR_AUTH_DIGEST（从 Float 现有配对密钥派生的授权摘要，不是原始密钥）。Worker 9f5060c6 的基础测试页面返回 ok=true, auth/write/read/delete=true。未取得匿名拒绝实机截图，暂不标记其通过。Netlify Blobs 旧方案遇到 502/504，现已停用测试分支原信箱接口。

## 本次实现
- Float 仍使用 Draft PR #2 / Preview #2，保留同源 IndexedDB 配对密钥。客户端固定请求 https://tavo-world-bridge.coralinedu355.workers.dev/api/tavo-world-mailbox，15 秒超时、禁止重定向、不带 cookies。回执批次 ID 保存到本地。固定地址只用于本次私人实机实验，避免把授权摘要误发往陌生域名。
- Worker v0.4 单文件由用户在 Cloudflare 编辑器手动部署。API 兼容 health/list/item/receipt/put/ack，使用 R2 conditional put 防覆盖，先落终态 consumed 回执，再删除密文。仅有授权摘要匹配后允许访问存储，CORS 允许携带 Authorization 的跨源请求，不允许 cookie 凭据；实际内容为设备端 AES-GCM 密文，R2 留下批次 ID/时间等元数据与回执。
- Tavo 独立插件 v0.4 沿用旧 ID，固定 HTTPS 地址，检查会话、正式和快速 Outbox、重复批次与容量；独立浮动按钮用于侧栏 API 不兼容时打开。需实机确认插件兼容性，不能证明原子追加。
- 现阶段只做 Float→Tavo 手动回传；世界快照仍使用已验收的手动 JSON 导入。Tavo→Float 云传输、自动同步、多设备并发、长期回执清理等留下一阶段。
- Echo/Memory Gallery/LSF 和 main 未改。不得重复发送已消费的旧批次。

## 验收顺序
1. 更新 Worker 代码（保留 MAILBOX 与 Secret），外部浏览器访问根地址，核对 service=world-bridge-cloudflare/version=0.4；未授权 GET /api/tavo-world-mailbox?action=health 应返回 pairing_required。
2. Preview #2 新版本部署成功后刷新，保留旧密钥，确认 v0.4 页面点击测试连接成功（无需 Tavo/JSON）。
3. 安装 v0.4 Tavo 云桥，填原始配对密钥，测试连接。尚未验证 Tavo WebView 的 WebCrypto/CORS 和插件挂载。
4. 两端连接通过后，使用新聊天批次进行加密投递、领取、记忆回廊消费及回执验证。
5. 不要上传密钥或包含云桥配置的会话备份。Cloudflare Secret 仍有读写授权能力，须保密。

## 验证限制
Worker 与插件 JS 语法检查通过；Node 模拟 R2 通过匿名/错误授权拒绝、OPTIONS、health、put、重复不覆盖、list、item、ack、receipt、密文清理、消费后重发拒绝重新入队。模拟不能替代 Cloudflare 真正的条件写入、跨源请求及 Tavo 实机测试。Worker 需要由用户手动部署；未对 Cloudflare 账号执行任何实际更改。生产级限流/队列并发/保留策略尚未实现。
