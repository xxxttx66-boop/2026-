# 2026 世界杯竞猜联赛

一个给小圈子朋友使用的 2026 世界杯竞猜与积分管理工具。项目支持赛前预测、球队经理人、射手经理人、单场竞猜、黑马签、实时排行榜、奖金池和管理员赛果录入，适合 3 人或更多玩家一起玩。

![产品概览](assets/product-overview.svg)

![数据与部署结构](assets/architecture.svg)

## 功能亮点

- 实时总榜：按总积分排序，支持查看各模块积分明细。
- 赛前预测：冠军、亚军、四强、金靴、金球奖等长期预测。
- 球队经理人：选择国家队组合，根据小组赛和淘汰赛进程自动计分。
- 射手经理人：选择球员组合，根据进球和最终奖项计分。
- 单场竞猜：支持小组赛焦点战和淘汰赛胜平负竞猜。
- 黑马签：选择非种子队，晋级后获得额外积分。
- 管理后台：录入赛果、设置晋级、管理玩家、配置奖金和截止时间。
- 多种存储方式：本地浏览器、Node API 文件存储、Supabase 云端同步。

## 技术栈

- 前端：原生 HTML、CSS、JavaScript
- 后端：Node.js 内置 HTTP 服务
- 数据：本地 JSON 文件或 Supabase
- 部署：普通 Node 服务器、Vercel、Supabase

## 本地运行

确保已经安装 Node.js 20 或更高版本。

```bash
npm run check
npm run dev
```

启动后访问：

```text
http://localhost:4173/
```

调试接口：

```text
http://localhost:4173/debug.html
```

## 配置说明

项目默认读取 `config.js` 中的配置。当前仓库中的配置使用同源 API 模式：

```js
window.APP_CONFIG = {
  storageMode: "api",
  apiBaseUrl: "",
  supabaseUrl: "",
  supabaseAnonKey: "",
  supabaseTable: "app_state",
  supabaseRowId: "main",
  pollIntervalMs: 5000,
  debug: true
};
```

常见模式：

- `local`：只保存在当前浏览器，适合单机演示。
- `api`：通过 `server.js` 读写 `storage/app-state.json`，适合部署到自己的服务器。
- `supabase`：通过 Supabase 同步，适合静态站点配合云数据库。

如果使用 Supabase，可以参考 `config.example.js` 和 `supabase/schema.sql`。

## 管理员口令

默认管理员口令是 `2026`。Node API 模式下可通过环境变量覆盖：

```bash
ADMIN_PASSWORD=your-password npm start
```

正式部署时建议修改默认口令，并限制管理页面访问范围。

## 目录结构

```text
.
├── app.js                 # 前端交互和计分逻辑
├── data.js                # 世界杯基础数据、球队、赛程、规则
├── server.js              # Node 静态服务和状态 API
├── styles.css             # 页面样式
├── config.js              # 本地运行配置
├── config.example.js      # Supabase 配置示例
├── scripts/               # 数据生成、赛果抓取和部署脚本
├── supabase/schema.sql    # Supabase 表结构
└── assets/                # README 截图
```

## 部署方式

### 方式一：Node 服务器

```bash
npm run check
npm start
```

默认端口为 `4173`，可通过环境变量覆盖：

```bash
PORT=8080 npm start
```

### 方式二：Vercel + Supabase

1. 在 Supabase 创建项目并执行 `supabase/schema.sql`。
2. 复制 Supabase Project URL 和 anon public key。
3. 修改 `config.js` 为 `storageMode: "supabase"`。
4. 将仓库导入 Vercel，Framework Preset 选择 `Other`。

### 方式三：国内轻量服务器

推荐使用 Node API 模式，把页面和 API 部署在同一台服务器上。数据会保存在 `storage/app-state.json`，便于备份和迁移。

## 发布前检查

```bash
npm run check
git status --short
```

`storage/` 和 `worldcup-deploy.zip` 是运行或打包产物，默认不会提交到 Git。

## 说明

这是一个面向小范围朋友竞猜的工具，不是强安全的公开博彩系统。当前权限设计以轻量、好用、方便管理为主；如果要开放给大量用户，建议补充登录、权限控制、后端校验和审计日志。
