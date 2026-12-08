# 局域网联机码与远程联机

## 最终流程

网页玩家统一打开：

```text
https://8810558ygh.github.io/fps/
```

然后：

```text
点击“局域网联机”
→ 输入房主 IP 或短联机码
→ 跳转到房主游戏大厅
→ 再次点击“局域网联机”
→ 输入房间码
→ 进入房间
```

跳转后不带 `lanRoom` 或 `join` 参数。

## 局域网联机码规则

同一局域网不需要 Cloudflare、心跳或房主注册服务。

Electron 房主把当前局域网 IP 和端口直接编码到短联机码中：

```text
L<IPv4的base36编码>[-<端口的base36编码>]
```

例如：

```text
房主 IP：192.168.1.100
房主端口：8090

IPv4 编码：1hge15w
端口为默认 8090，可省略

最终联机码：
L1hge15w
```

静态网页解码后得到：

```text
http://192.168.1.100:8090/
```

然后直接跳转。

联机码不需要 DNS，也不是网址。静态入口页面直接解码后跳转。

如果端口不是 `8090`，会附加端口编码：

```text
L3010ai-sjb
```

## 直接输入 IP

同一局域网也可以直接输入：

```text
192.168.1.100
192.168.1.100:8090
10.208.163.186:36983
```

没有写端口时默认使用 `8090`。入口会自动补全为 HTTP 地址并跳转。

## 配置

编辑 `lan-config.json`：

```json
{
  "staticEntryHosts": [
    "8810558ygh.github.io"
  ],
  "staticEntryPathPrefixes": [
    "/fps/"
  ],
  "allowedRemoteSuffixes": [
    "natfrp.com",
    "sakurafrp.com"
  ],
  "allowAnyHttpsRemoteDomain": true
}
```

- `staticEntryHosts`：显示联机入口的静态网站主机。
- `staticEntryPathPrefixes`：显示联机入口的路径。
- `allowedRemoteSuffixes`：远程域名白名单。
- `allowAnyHttpsRemoteDomain`：是否接受任意 HTTPS 远程域名。

## 编码限制

- 只编码 IPv4 私有地址。
- 支持 `10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`。
- 只编码 `1024-65535` 端口。
- 不使用域名连接公共 IP。
- 房主更换局域网 IP 或服务器端口后，联机码会变化。
- 多网卡时使用 Electron 排序后的第一个有效局域网地址。

## Sakura 远程联机

不同网络不使用联机码。房主在 Sakura 优先创建 TCP 隧道：

```text
本地地址：127.0.0.1
本地端口：房间页显示的端口，通常为 8090
协议：TCP
```

如果使用 Sakura HTTP 隧道，必须开启自动 HTTPS。Sakura 会直接拦截明文 HTTP
访问并返回 `501 Not Implemented`，这种情况下页面无法到达游戏服务器。

TCP 隧道或自动 HTTPS 隧道必须支持：

- HTTPS/WSS。
- WebSocket Upgrade。
- `/lan` 长连接。

启动顺序：

```text
启动 Electron
→ 创建房间
→ 启动 Sakura
→ 把 Sakura 域名保存到房间页
→ 分享域名和房间码
```

网页玩家输入 Sakura 域名后，会直接访问：

```text
https://<Sakura域名>/
```

游戏 WebSocket 自动使用：

```text
wss://<Sakura域名>/lan
```

## 网页版语音

普通网页版不显示语音按钮，也不会请求麦克风或加入语音通道。

只有 Electron 客户端可以使用现有局域网语音：

```text
window.electronAPI.isElectron === true
```

PeerJS 远程 1v1 对战保持不变，不经过这套编码域名流程。

## 测试

```powershell
npm run test:domain-lan
```

测试会启动：

- 本地静态网页入口。
- Electron 房主。
- 无头 Edge 网页玩家。

验证内容：

- 房主地址正确编码为域名。
- 静态入口正确将域名解码为局域网地址。
- 网页玩家跳转到房主大厅。
- 房间码加入成功。
- 双方准备并能够开始比赛。
- 网页版语音按钮隐藏且未加入语音。

## 安全限制

- 静态入口只解码私有 IPv4。
- 不允许编码任意 URL、路径或公网地址。
- 远程域名必须使用 HTTPS。
- Sakura 暴露公网后，不玩时应关闭隧道。
- `/api/rooms` 只允许本机访问。
- 公网化前建议增加房间码尝试限流和房间密码。
