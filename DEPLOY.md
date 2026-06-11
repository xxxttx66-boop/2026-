# 部署与调试

## 是否需要付费

三个人使用时，推荐 `Vercel + Supabase`，通常免费额度就够。

- Vercel：部署静态网页，免费额度足够。
- Supabase：共享数据库，免费额度足够。
- 可能付费的情况：访问量明显变大、长期存很多历史数据、自定义高级域名或更强权限方案。

## 本地调试

默认使用本地模式，不依赖云端。

```js
// config.js
window.APP_CONFIG = {
  storageMode: "local",
  debug: true
};
```

启动本地服务：

```powershell
python -m http.server 4173
```

访问：

```text
http://localhost:4173/
```

## Supabase 配置

1. 新建 Supabase 项目。
2. 打开 SQL Editor。
3. 执行 `supabase/schema.sql`。
4. 在 Project Settings > API 复制：
   - Project URL
   - anon public key
5. 修改 `config.js`：

```js
window.APP_CONFIG = {
  storageMode: "supabase",
  supabaseUrl: "https://your-project.supabase.co",
  supabaseAnonKey: "your-anon-public-key",
  supabaseTable: "app_state",
  supabaseRowId: "main",
  debug: true
};
```

## Vercel 部署

1. 把项目推到 GitHub。
2. Vercel 导入这个仓库。
3. Framework Preset 选择 Other。
4. Build Command 留空。
5. Output Directory 留空或填 `.`。
6. 部署完成后，把网址发给三个人。

## 调试点

页面顶部会显示同步状态：

- `本地调试`：当前没有连接 Supabase。
- `云端已同步`：正在使用 Supabase 共享数据。
- `云端保存中`：刚刚修改，正在上传。
- `云端异常`：配置、网络或数据库权限有问题。

浏览器控制台也会输出 `[WorldCup]` 调试日志，前提是 `debug: true`。

## 权限说明

当前版本是三人小游戏 MVP：前端有管理员口令，Supabase 规则允许匿名读写同一份状态，方便快速上线和调试。

这可以防止日常误操作，但不是强安全方案。后续如果要严格防篡改，应升级到 Supabase Auth 或后端 API：

- 三个玩家使用独立登录。
- 玩家只能改自己的竞猜。
- 管理员才能改赛果、截止时间、积分记录。
- 截止时间在后端再次校验，不能只靠前端。
