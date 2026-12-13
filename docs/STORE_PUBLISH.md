# 浏览器桥接扩展上架指南（Edge 商店 / Chrome 网上应用店）

为了让无开发经验的用户 **免开开发者模式、一键安装并自动更新**，推荐将 `Article Sync 桥接助手` 上架到以下两个商店：

- **Microsoft Edge 外接程序商店（强烈推荐）**：**完全免费**，且国内用户无需魔法即可直接安装！
- **Chrome 网上应用店**：一次性注册费 \$5，支持所有 Chrome 用户一键安装。

---

## 1. 生成商店审核专用 ZIP 包

在项目根目录执行：

```bash
nvm use 24
pnpm package:ext
```

生成的 `release/article-sync-bridge-extension-v1.0.0.zip` 根目录直接包含 `manifest.json`、`background.js`、`popup.html` 与图标，可直接上传到 Edge 和 Chrome 开发者后台。

---

## 2. 商店上架表单参考文案（可直接复制）

### 基本信息
- **扩展名称**：`Article Sync 桥接助手`
- **简短说明**：`为 Article Sync 本地多平台文章管理台安全复用浏览器登录态，数据仅在本机 127.0.0.1 通信。`
- **分类**：效率工具（Productivity）
- **官网 / 支持页**：`https://github.com/lmomo/article-sync`

### 权限使用说明（审核必填）
- `storage`：保存用户自定义的本地 WebSocket 桥接地址与配对 Token。
- `cookies`：在用户主动点击同步时，读取对应内容平台的 CSRF Cookie（如 B站 `bili_jct`、博客园 `XSRF-TOKEN`）。
- `declarativeNetRequest` / `declarativeNetRequestWithHostAccess`：在发起同步请求期间临时设置目标平台官方接口所需的 `Origin`/`Referer` 请求头，请求结束后立即清理。
- `tabs` / `scripting`：在用户主动点击「去登录」「打开草稿页」或同步小红书/抖音/头条时，打开对应创作者页面并辅助填充用户自己的文章与图片。
- `alarms`：维持 Manifest V3 Service Worker 与本机 `127.0.0.1` 服务的 WebSocket 心跳重连。
- `host_permissions` (`https://*/*`, `http://*/*`)：用于向 16 个目标内容平台及图床发起由用户触发的草稿保存与图片上传请求，以及拉取用户文章中引用的图片。

### 隐私声明（Privacy Policy）
> 本扩展不收集、不存储、不向任何第三方服务器传输用户的个人信息、浏览历史、Cookie 或文章内容。所有通信严格限定在用户本机 `127.0.0.1` 回路与用户主动选择发布的目标内容平台之间，全部源代码开源可审计：https://github.com/lmomo/article-sync 。

---

## 3. 上架通过后接入管理后台

审核通过拿到商店 URL 后，填入 [packages/shared/src/extension-store.ts](../packages/shared/src/extension-store.ts)：

```ts
export const EXTENSION_STORE_LINKS = {
  edgeStoreUrl: 'https://microsoftedge.microsoft.com/addons/detail/...',
  chromeStoreUrl: 'https://chromewebstore.google.com/detail/...',
  releasesUrl: 'https://github.com/lmomo/article-sync/releases',
}
```

重新构建或打 Tag 发版后，用户在 Web 后台「桥接与设置」页面会自动优先展示「应用商店一键安装」按钮！
