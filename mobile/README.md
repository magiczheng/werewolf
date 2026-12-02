# 狼人杀多端联机样板

本项目用 uni-app、Vue 3 和 TypeScript 编译。Android 与 iOS 共用 App 资源，微信使用普通小程序目标。和仓库根目录的网页客户端共用账号、房间和游戏规则。

## 本地联调

按[根目录说明](../README.md#本地运行)启动后端，连接专用 MySQL 测试库。

```sh
npm ci
MYSQL_SOCKET_PATH=/path/to/mysql.sock MYSQL_DATABASE=werewolf_dev MYSQL_USER=werewolf MYSQL_PASSWORD='测试密码' npm start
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

## 微信快速登录

在微信公众平台的「开发管理 → 开发设置」取得小程序 AppID 和 AppSecret。在后端设置 `WECHAT_APP_ID`、`WECHAT_APP_SECRET` 并重启服务。开发者工具使用同一个 AppID。保留现有游戏服务器的 **socket 合法域名**，客户端通过该连接提交一次性登录凭证，由后端通过 HTTPS 请求微信登录接口。AppSecret 只配置在服务器，构建小程序时只需要 `VITE_WW_SERVER`。

首次登录会按小程序 AppID 和微信 OpenID 创建账号，后续用同一个微信号进入会恢复同一游戏身份。应用不会读取微信头像或昵称，房间昵称可在建房或加入时填写。账号设置支持修改默认昵称。微信登录后可开通一个新邮箱，将邮箱和密码添加到当前账号，也可验证已有邮箱账号的密码后绑定，沿用已有邮箱账号的游戏身份。已有邮箱绑定须先退出房间，每个邮箱账号只关联一个微信身份。 [微信小程序登录文档](https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/login.html)

真机验证时，先用同一微信号退出再登录，确认席位身份一致，再验证入座、领身份、投票、锁屏恢复和断网重连。
