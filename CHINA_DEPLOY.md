# 国内部署方案

推荐方案：国内轻量服务器 + Node.js。

优点：

- 前端和数据接口都在国内服务器，访问稳定性比 Vercel/Supabase 更适合国内网络。
- 不需要外部数据库，数据保存在 `storage/app-state.json`。
- 页面每 5 秒自动同步一次，别人修改后不用手动刷新。
- 后期调试简单，访问 `/debug.html` 就能看接口状态。

## 费用

通常需要一台国内轻量服务器，会有费用。

- 腾讯云轻量应用服务器、阿里云轻量应用服务器都可以。
- 三个人使用，最低配置就够。
- 如果使用活动价，成本通常不高；具体以云厂商页面为准。

## 服务器要求

- 操作系统：Ubuntu 22.04 / Debian 12 / CentOS 均可
- Node.js：建议 20+
- 开放端口：`80`，如直接测试也可先开放 `4173`

## 本地运行

```powershell
npm run check
npm run dev
```

访问：

```text
http://localhost:4173/
http://localhost:4173/debug.html
```

## 上传到服务器

把整个项目目录上传到服务器，例如：

```bash
/opt/worldcup
```

进入目录：

```bash
cd /opt/worldcup
npm run check
npm start
```

测试：

```text
http://服务器IP:4173/
http://服务器IP:4173/debug.html
```

## 后台常驻

推荐用 `pm2`：

```bash
npm install -g pm2
cd /opt/worldcup
pm2 start server.js --name worldcup
pm2 save
pm2 startup
```

查看日志：

```bash
pm2 logs worldcup
```

重启：

```bash
pm2 restart worldcup
```

## 绑定域名和 HTTPS

正式给三个人使用时，建议：

1. 买一个国内域名。
2. 完成 ICP 备案。
3. 用 Nginx 反向代理到 `127.0.0.1:4173`。
4. 配置 HTTPS 证书。

如果暂时没有域名，可以先用：

```text
http://服务器IP:4173/
```

## 数据备份

共享数据文件在：

```text
storage/app-state.json
```

定期备份这个文件即可。

## 后续发布更新

本地改完代码后，生成部署包：

```powershell
npm run package
```

上传新的 `worldcup-deploy.zip` 到服务器：

```powershell
scp C:\Users\唐封兵\Documents\WorldCup\worldcup-deploy.zip admin@服务器IP:/opt/worldcup/
```

如果不能用 `scp`，就用阿里云网页终端的文件上传，把 zip 放到 `/opt/worldcup/`。

服务器执行：

```bash
cd /opt/worldcup
bash scripts/deploy-server.sh
```

这个脚本会：

- 解压覆盖代码
- 检查 `app.js` 和 `server.js` 语法
- 如果安装了 pm2，就自动重启 `worldcup`
- 不会覆盖 `storage/app-state.json`

## 当前配置

`config.js` 已切换为国内 API 模式：

```js
storageMode: "api"
apiBaseUrl: ""
```

`apiBaseUrl` 留空表示使用同源接口，也就是网页和 API 在同一台服务器上。
