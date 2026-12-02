# World Bridge v0.3｜云端信箱实验方案与实机检查

状态：**WIP / Draft PR #2 / 仅预览环境**。不影响正式版 Float、不修改 Echo / Memory Gallery / LSF。

## 目标：先去掉 Mac 中转，不强求实时

已验收：`Tavo → Mac MCP → Float → AI 聊天 → Mac MCP → Tavo Outbox → Memory Gallery(consumed) → 正文`。

本次只替换反向传输的 Mac/JSON 段：
`Float 已审核的 NPC 私聊 → 本机 AES-GCM 加密 → Netlify Deploy Preview 信箱 → Tavo 独立云桥插件解密并预览 → 人工确认写入 tavo_social_phone_v1.outbox → Memory Gallery(consumed) → 云端回执可查`。

暂不做：Tavo→Float 自动世界快照、连续自动检测、后台保活、全文嵌入、自动写记忆、正式版持久化。

## 设计

- 仅使用 **Netlify Deploy Preview**，`@netlify/blobs.getDeployStore` 数据在每个部署中隔离，防止预览改动正式版数据；一个预览部署的云收件箱**不是**长期可用的持久信箱。
- Tavo / Float 以 **同一个 HTTPS 预览站点** `/api/tavo-world-mailbox` 进行跨 App 交接。Tavo 插件允许 Authorization CORS 预检；不使用内网 Tavo MCP。
- **秘密配对**：Float 浏览器使用 WebCrypto 生成 32 字节随机密钥（64 位十六进制），本机保存；Tavo 插件单独保存到本剧情会话变量。Float 同时在本机计算 **SHA-256(\`float-tavo-world-auth-v1:\` + 私钥)**，Netlify **Deploy Preview 环境**只配置该单向摘要 \`WORLD_BRIDGE_PAIR_AUTH_DIGEST\`。服务端和请求仅持有摘要、不知道原始密钥；未配置则拒绝访问，防止公网随意申请云端存储。
- 请求必须通过 HTTPS，使用 Bearer **授权摘要（不是配对密钥）**；服务端用定长恒时比较验证摘要。真正的配对密钥只留在 Float 和 Tavo 设备，不进入服务器、URL 或 GitHub。
- 上传前客户端在 Float 本机使用 SHA-256 派生密钥并 AES-256-GCM 加密 JSON；服务端只保存 IV + 密文，不接触明文聊天。
- 仅限事先经玩家确认的单轮 JSON（格式 `float-tavo-outbox-v1`）。聊天必须含 user/assistant；保留唯一 batch_id，服务端重复 ID 不覆盖。
- Tavo 领取前解密，重新检查 Tavo 当前 chatId、batch_id、事件结构，用户确认后只追加到已验证的手机 Outbox，不覆盖记忆回廊主存档。
- 同时存在 Echo pending/processing/error/paused 队列时停止，防止竞态覆盖；Memory Gallery 消费后可向云端发送仅含 ID + `consumed` 的回执。
- 这只是 MVP，小信箱仍有手动交接竞态与网络故障风险；`getDeployStore` 不是事务数据库，生产落地需要进一步处理确认送达、过期回收、配对撤销、可靠重试及强一致性。

## 首次测试前：配置一次预览环境

1. 打开 PR #2 对应 Netlify 预览站点，进入 Float → 设置 → Connections → Tavo 世界同步 → **Float → Tavo 单轮回传测试** → **云端信箱 v0.3**。
2. 点击「生成专属配对密钥」，将生成的 **64 位密钥**临时复制到私人的密码管理器或安全笔记。
3. 点击 Float 页面「复制 Netlify 授权摘要」；在 Netlify → Project configuration / Environment variables 添加 `WORLD_BRIDGE_PAIR_AUTH_DIGEST`，值为**授权摘要**（不是 64 位配对密钥），限定 `Deploy Preview` 环境。原始密钥不允许填到 Netlify 环境变量、GitHub、公开 issue 或聊天附件。配置生效前可能需要重新部署。
4. 使用 Float 原页面的 HTTPS 信箱地址与该密钥配置 Tavo **独立插件** `Tavo_Float_CloudBridge_v0.3_Experimental.tpg`。
5. 先在 Float 点击「测试云信箱连接」，再在 Tavo 点击「测试连接」；两端都成功后才能开始投递。
6. 对 117 会话建立新的单轮聊天/摘要，确认消息不是以前已经归档的 `float_117_1rfol68`；先在 Float 加密投递。
7. 返回 Tavo（Tavo 需在前台），打开侧栏「Float 云桥」→「检查待收批次」→「预览此批」，核对 NPC、chatId、摘要后才点「确认写入 Tavo Outbox」。
8. 记忆回廊消化完成后，按「查询回廊回执」，Float 再点击「检查 Tavo 回执」。通过标准：看到云端 `consumed`，并在记忆回廊上下文日志看到本轮新增事实。
9. **严禁重复提交旧批次，严禁在不同 Tavo 聊天 ID 下写入。**

## 目前尚未证明

- Netlify `@netlify/blobs` 依赖安装及 Next.js build；目前 package.json 增加了依赖，还须核对 lockfile/CI 安装。
- 浏览器 Float → Netlify 预览 API 的完整可访问性。
- Tavo WebView 对此 HTTPS 域名的 CORS / Authorization / WebCrypto 支持。
- 插件 `.tpg` 的 sidebar/HTML fragment 在当前 Tavo 版本上的实际行为。
- Tavo 上批次追加与 Memory Gallery 消费过程中是否有竞争条件。
- 任何长期保存、定时同步、自动后台运行或数据迁移。

**仅构建成功或仅云端上传成功都不能算闭环成功。**

## 2026-12-01｜Netlify 预览配置补记

用户已在新版 Netlify Keys and secrets 设置中创建 `WORLD_BRIDGE_PAIR_AUTH_DIGEST`，勾选 Secret；Live app 仅使用无效占位值 `DISABLED_IN_PRODUCTION`，`feat/tavo-world-mailbox-v0-3` 分支使用独立授权摘要。密钥不写入仓库。

新版 Netlify 部署详情页 `•••` 只有「Copy deploy ID」，不可按旧版菜单寻找 Retry deploy。本次在实验分支更新这份测试记录，利用 GitHub 新提交触发 PR #2 的 Deploy Preview 重建，使刚配置的环境变量参与新部署。需在 Netlify 状态为 Ready 后从 Float 端手动点击「测试云信箱连接」确认，不把构建成功误判为信箱可用。
