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

## 2026-12-01｜反向云同步实机验收

**Float → Cloudflare → Tavo → 记忆回廊 → Cloudflare → Float 消费回执：通过。**
- Worker 版本 a9f3f189 根接口返回 v0.4；匿名 health 请求返回 pairing_required。
- Float Preview #2 构建成功，Cloudflare 鉴权和存储读取通过；Tavo 云桥 v0.4.2 修复 author/localization 后安装成功，插件直接 HTTPS 连接也通过。
- 新批次 `float_117_1s3t1ws`，会话 #117，柳思思。Tavo 成功读取并解密 Float 投递内容，核对目标会话后写入既有手机 Outbox。
- 记忆回廊 API 一度失败，玩家使用记忆回廊自身的失败批次重试机制恢复，无需重复云端投递。玩家核对柳思思的关联经历已写入正确位置。
- Tavo 云桥显示新批次 consumed 并已同步回执；Float 实机显示单条 `consumed • 2026-12-02T02:34:02.505Z`（多伦多当地时间 2026-12-01 21:34:02.505）。这是云端回执时间，不是剧情时间。历史 MCP 批次 `float_117_1rfol68` 不属于云信箱。
- 本次反向传输没有使用 Mac Terminal、MCP 或聊天 JSON 中转。正向世界快照仍是手动导入，尚未完成云同步；本轮新事实进入正文上下文日志尚未另行核验。未独立检查 R2 中对应密文删除、生产并发或长期稳定性。

### 延后的小修
1. Float 投递反馈不明显或切换页面后消失；明确待发送、投递中、已投递、待归档、已消费、失败状态，持久化回执查询入口。按钮禁用状态清晰显示原因。
2. Tavo 查询云回执时仅处理属于该云信箱的批次，历史 MCP 批次不再产生 not_found 干扰。
3. 已消费批次从待收列表移除，禁用重复写入入口；保留必要的历史状态。
4. 回执 UTC ISO 时间按设备本地时区格式化，明确为现实同步时间；剧情时间独立展示，保留原始时间便于诊断。
5. 清理旧 Netlify / Mac MCP 说明，保留手动导出作为应急路径。
6. 正向快照云同步优先于 UI 和提示词细修；保持 Echo、记忆回廊、生活织网现有归档逻辑。

本次仅记录测试证据，不改运行代码、不合并 main。文档提交可能触发 Preview #2 重新构建。
