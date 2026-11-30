# 狼人杀多端联机样板

本项目用 uni-app、Vue 3 和 TypeScript 编译。Android 与 iOS 共用 App 资源，微信使用普通小程序目标。和仓库根目录的网页客户端共用账号、房间和游戏规则。

## 本地联调

在仓库根目录启动测试后端，使用独立的 SQLite 文件。

```sh
npm ci
DB_PATH=/tmp/werewolf-mobile-dev.db npm start
```

在另一个终端启动样板。

```sh
cd mobile
npm ci
npm run dev
```

打开 Vite 显示的地址。用其中一个账号在原网页创建房间，再用另一个账号在样板输入同一房间号。可以点击座位、按住查看自己的身份，以及在服务端进入投票阶段后点座位并二次确认。切后台或断网后回来，客户端重新登录会话、加入原房间并查上次未确认的动作回执。

新客户端也可创建 9 至 16 人的自动或法官房间。角色数量和规则可在「角色与规则」面板中修改，点「完成」后应用。

## 出包和真机

将 `.env.example` 复制为 `.env.local`，把 `VITE_WW_SERVER` 改为测试环境的 HTTPS 根地址。测试环境需部署包含本次改动的后端，并在反向代理将 `/realtime/v1` 的 WebSocket 升级转发到应用。微信真机需在公众平台配置该 WSS 合法域名。

| 目标 | 命令 | 用法 |
| --- | --- | --- |
| 微信小程序 | `npm run build:wechat` | 用微信开发者工具导入 `dist/build/mp-weixin`，选择主体下的 AppID。普通小程序或小游戏类目需先在公众平台核对。 |
| Android 与 iOS | `npm run build:app` | 生成 `dist/build/app` 资源。在 HBuilderX 导入此 CLI 工程，使用项目的 DCloud AppID 调试和打包，正式分发使用各平台的签名配置。 |
| 浏览器预览 | `npm run build:h5` | 静态托管 `dist/build/h5`。 |

当前用已有邮箱账号验证混玩。首轮真机验证顺序为入座、领身份、确认投票、锁屏恢复、断网恢复。微信登录绑定、语音播报、完整房主和法官配置、投票复盘属于后续迁移。
