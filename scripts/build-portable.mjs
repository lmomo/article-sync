import { execFileSync, execSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build as esbuild } from 'esbuild'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const RELEASE_DIR = path.join(ROOT, 'release')
const CACHE_DIR = path.join(ROOT, '.cache', 'node-dist')
const NODE_PORTABLE_VERSION = process.env.NODE_PORTABLE_VERSION || '24.14.0'

const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const APP_VERSION = process.env.RELEASE_VERSION?.replace(/^v/, '') || rootPkg.version || '1.0.0'

const args = process.argv.slice(2)
const extOnly = args.includes('--ext-only')
const skipBuild = args.includes('--skip-build')
const targetArg = args.find((a) => a.startsWith('--target='))?.split('=')[1]

function detectHostTarget() {
  if (process.platform === 'darwin' && process.arch === 'arm64') return 'mac-arm64'
  if (process.platform === 'darwin' && process.arch === 'x64') return 'mac-x64'
  if (process.platform === 'win32' && process.arch === 'x64') return 'win-x64'
  return null
}

const TARGETS = targetArg === 'all'
  ? ['mac-arm64', 'mac-x64', 'win-x64']
  : targetArg
    ? targetArg.split(',').map((s) => s.trim()).filter(Boolean)
    : [detectHostTarget() || 'mac-arm64']

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true })
}

function copyDir(src, dest) {
  fs.cpSync(src, dest, { recursive: true })
}

function zipFolder(sourceDir, outZipPath, includeRootFolder = true) {
  ensureDir(path.dirname(outZipPath))
  fs.rmSync(outZipPath, { force: true })

  if (process.platform === 'win32') {
    const target = includeRootFolder ? sourceDir : `${sourceDir}\\*`
    execFileSync(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        `Compress-Archive -Path '${target.replace(/'/g, "''")}' -DestinationPath '${outZipPath.replace(/'/g, "''")}' -Force`,
      ],
      { stdio: 'inherit' }
    )
    return
  }

  if (includeRootFolder) {
    execFileSync('zip', ['-r', '-q', outZipPath, path.basename(sourceDir)], {
      cwd: path.dirname(sourceDir),
      stdio: 'inherit',
    })
  } else {
    execFileSync('zip', ['-r', '-q', outZipPath, '.'], {
      cwd: sourceDir,
      stdio: 'inherit',
    })
  }
}

async function resolveNodeBinary(target) {
  const hostTarget = detectHostTarget()
  const hostMajor = Number(process.versions.node.split('.')[0])
  if (hostTarget && target === hostTarget && hostMajor >= 22) {
    console.log(`  ↳ 复用本机 Node v${process.versions.node} 二进制 (${process.execPath})`)
    return process.execPath
  }

  ensureDir(CACHE_DIR)
  const isWin = target.startsWith('win-')
  const nodeArch = target.endsWith('arm64') ? 'arm64' : 'x64'
  const nodePlatform = isWin ? 'win' : 'darwin'
  const ext = isWin ? 'zip' : 'tar.gz'
  const baseName = `node-v${NODE_PORTABLE_VERSION}-${nodePlatform}-${nodeArch}`
  const archivePath = path.join(CACHE_DIR, `${baseName}.${ext}`)
  const extractedDir = path.join(CACHE_DIR, baseName)
  const binPath = isWin
    ? path.join(extractedDir, 'node.exe')
    : path.join(extractedDir, 'bin', 'node')

  if (fs.existsSync(binPath)) {
    console.log(`  ↳ 命中缓存便携 Node: ${baseName}`)
    return binPath
  }

  if (!fs.existsSync(archivePath)) {
    const url = `https://nodejs.org/dist/v${NODE_PORTABLE_VERSION}/${baseName}.${ext}`
    console.log(`  ↳ 正在下载官方便携 Node: ${url}`)
    const resp = await fetch(url)
    if (!resp.ok) {
      throw new Error(`下载便携 Node 失败 (${resp.status}): ${url}`)
    }
    const buf = Buffer.from(await resp.arrayBuffer())
    fs.writeFileSync(archivePath, buf)
  }

  console.log(`  ↳ 解压便携 Node...`)
  if (isWin) {
    if (process.platform === 'win32') {
      execFileSync('powershell', [
        '-NoProfile',
        '-Command',
        `Expand-Archive -Path '${archivePath}' -DestinationPath '${CACHE_DIR}' -Force`,
      ])
    } else {
      execFileSync('unzip', ['-q', '-o', archivePath, '-d', CACHE_DIR])
    }
  } else {
    execFileSync('tar', ['-xzf', archivePath, '-C', CACHE_DIR])
  }

  if (!fs.existsSync(binPath)) {
    throw new Error(`未能在解压目录找到 Node 二进制: ${binPath}`)
  }
  return binPath
}

function buildMacLauncher() {
  return `#!/bin/bash
cd "$(dirname "$0")"
clear
echo "=================================================="
echo "   Article Sync 多平台内容聚合分发台 (免安装版)"
echo "=================================================="
echo ""

PORT=3456
export PORT
export APP_DATA_DIR="$(pwd)/data"
export WEB_DIST_DIR="$(pwd)/app/web"
export EXTENSION_DIR="$(pwd)/chrome-extension"

# 如果端口已在运行，直接打开管理后台
if lsof -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; then
  echo "✅ 检测到本地服务已在运行，正在为你打开浏览器..."
  open "http://127.0.0.1:$PORT"
  exit 0
fi

# 解除 macOS 首次下载的隔离标记（避免 runtime/node 被拦截）
xattr -d com.apple.quarantine "./runtime/node" >/dev/null 2>&1 || true
chmod +x "./runtime/node"

echo "🚀 正在启动本地服务，请保持本窗口打开（关闭窗口即停止服务）..."
echo "🌐 管理后台地址: http://127.0.0.1:$PORT"
echo ""

(sleep 1.5 && open "http://127.0.0.1:$PORT") &
"./runtime/node" --no-warnings=ExperimentalWarning "./app/server.mjs"
`
}

function buildWinLauncher() {
  return `@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Article Sync 多平台内容聚合分发台

set PORT=3456
set APP_DATA_DIR=%~dp0data
set WEB_DIST_DIR=%~dp0app\\web
set EXTENSION_DIR=%~dp0chrome-extension

echo ==================================================
echo    Article Sync 多平台内容聚合分发台 (免安装版)
echo ==================================================
echo.
echo [1/2] 正在启动本地服务，请保持此窗口打开（关闭窗口即停止服务）...
echo [2/2] 正在为你打开管理后台: http://127.0.0.1:%PORT%
echo.

start "" cmd /c "timeout /t 2 /nobreak >nul && start http://127.0.0.1:%PORT%"
"%~dp0runtime\\node.exe" --no-warnings=ExperimentalWarning "%~dp0app\\server.mjs"
pause
`
}

function buildUserGuide(isWin) {
  const launcher = isWin ? 'Start-ArticleSync.bat' : 'Start-ArticleSync.command'
  const macTip = isWin
    ? ''
    : `\n【macOS 首次打开提示】\n如果双击「Start-ArticleSync.command」时系统提示“无法验证开发者”或“无法打开”：\n请右键点击「Start-ArticleSync.command」→ 选择「打开」→ 再点弹窗里的「打开」即可（只需一次）。\n`

  return `==================================================
  Article Sync · 个人多平台内容聚合分发台（小白 3 步上手）
==================================================

无需安装 Node.js，无需配置任何开发环境！

第 1 步：启动软件
  双击本文件夹中的「${launcher}」
  稍等 1~2 秒，浏览器会自动弹出管理后台（http://127.0.0.1:3456）。
  ※ 使用期间请保持弹出的终端窗口打开，不用时直接关掉即可。
${macTip}
第 2 步：安装浏览器桥接扩展（只需操作一次）
  方式 A（推荐·应用商店一键装）：
    在管理后台左下角点击「桥接与设置」→「应用商店一键安装」（Edge 商店免魔法直连）。

  方式 B（离线安装·立即可用）：
    1. 打开 Chrome 地址栏输入 chrome://extensions（或 Edge 输入 edge://extensions）
    2. 打开右上角「开发者模式」开关
    3. 点击「加载已解压的扩展程序」，选择本压缩包里的「chrome-extension」文件夹
       （也可以在管理后台「桥接与设置」里点「打开本地扩展文件夹」直接拖进浏览器！）

第 3 步：开始一键分发
  1. 在管理后台左下角看到绿灯「Chrome 桥接在线」
  2. 去「平台与账号」点「一键检测全部登录态」（哪个平台没登录点一下「去 Chrome 登录」）
  3. 回到「创作与分发」，粘贴大模型生成的文章 → 选择平台分类/标签 → 一键同步！

数据安全说明：
  你的所有文章、草稿记录和本地图片都保存在本目录的 data/ 文件夹下，
  完全本地运行，不上传任何第三方服务器。更新软件时只需保留 data/ 文件夹即可。
`
}

async function main() {
  ensureDir(RELEASE_DIR)

  if (!skipBuild) {
    console.log('🔨 1. 构建全量工程与 Chrome 桥接扩展...')
    execSync('pnpm build', { cwd: ROOT, stdio: 'inherit' })
  }

  // Always produce standalone extension ZIP (for Edge/Chrome Web Store upload & offline install)
  const extDistDir = path.join(ROOT, 'apps/bridge-extension/dist')
  const extZipPath = path.join(
    RELEASE_DIR,
    `article-sync-bridge-extension-v${APP_VERSION}.zip`
  )
  console.log(`📦 2. 打包独立浏览器扩展 ZIP -> ${path.relative(ROOT, extZipPath)}`)
  zipFolder(extDistDir, extZipPath, false)

  if (extOnly) {
    console.log('✅ 扩展离线/商店上传包已就绪！')
    return
  }

  // Bundle self-contained server.mjs (zero node_modules!)
  const bundleStageDir = path.join(RELEASE_DIR, '_bundle_tmp')
  fs.rmSync(bundleStageDir, { recursive: true, force: true })
  ensureDir(bundleStageDir)

  console.log('⚡ 3. 使用 esbuild 打包单文件纯 JS 服务端 (零 node_modules)...')
  const serverBundlePath = path.join(bundleStageDir, 'server.mjs')
  await esbuild({
    entryPoints: [path.join(ROOT, 'apps/server/src/index.ts')],
    outfile: serverBundlePath,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    external: ['node:*'],
    banner: {
      js: `import { createRequire as __createRequire } from 'node:module';\nconst require = __createRequire(import.meta.url);\n`,
    },
  })

  for (const target of TARGETS) {
    console.log(`\n🎁 4. 组装免环境绿色发行包: ${target}`)
    const isWin = target.startsWith('win-')
    const folderName = `ArticleSync-${target}-v${APP_VERSION}`
    const stagingDir = path.join(RELEASE_DIR, folderName)
    fs.rmSync(stagingDir, { recursive: true, force: true })
    ensureDir(path.join(stagingDir, 'app', 'web'))
    ensureDir(path.join(stagingDir, 'runtime'))
    ensureDir(path.join(stagingDir, 'chrome-extension'))

    // Copy server bundle + built web + built extension
    fs.copyFileSync(serverBundlePath, path.join(stagingDir, 'app', 'server.mjs'))
    copyDir(path.join(ROOT, 'apps/web/dist'), path.join(stagingDir, 'app', 'web'))
    copyDir(extDistDir, path.join(stagingDir, 'chrome-extension'))

    // Copy portable Node binary
    const nodeBinSrc = await resolveNodeBinary(target)
    const nodeBinDest = path.join(stagingDir, 'runtime', isWin ? 'node.exe' : 'node')
    fs.copyFileSync(nodeBinSrc, nodeBinDest)
    if (!isWin) {
      fs.chmodSync(nodeBinDest, 0o755)
    }

    // Write launchers & user guide (ASCII filenames prevent garbled unzip on any OS locale)
    if (isWin) {
      // No BOM for .bat (cmd.exe chokes on UTF-8 BOM before @echo off); chcp 65001 handles UTF-8
      fs.writeFileSync(
        path.join(stagingDir, 'Start-ArticleSync.bat'),
        buildWinLauncher().replace(/\n/g, '\r\n'),
        'utf8'
      )
    } else {
      const cmdPath = path.join(stagingDir, 'Start-ArticleSync.command')
      fs.writeFileSync(cmdPath, buildMacLauncher(), 'utf8')
      fs.chmodSync(cmdPath, 0o755)
    }
    fs.writeFileSync(
      path.join(stagingDir, 'QUICK-START.txt'),
      buildUserGuide(isWin).replace(/\n/g, isWin ? '\r\n' : '\n'),
      'utf8'
    )

    const outZip = path.join(RELEASE_DIR, `${folderName}.zip`)
    console.log(`  ↳ 压缩打包 -> ${path.relative(ROOT, outZip)}`)
    zipFolder(stagingDir, outZip, true)

    const sizeMb = (fs.statSync(outZip).size / (1024 * 1024)).toFixed(1)
    console.log(`  ✅ 完成: ${path.basename(outZip)} (${sizeMb} MB)`)

    // Clean staging folder so release/ only contains clean ZIP artifacts
    fs.rmSync(stagingDir, { recursive: true, force: true })
  }

  fs.rmSync(bundleStageDir, { recursive: true, force: true })
  console.log('\n🎉 全部发行包构建完成！输出目录: release/')
}

main().catch((err) => {
  console.error('❌ 打包失败:', err)
  process.exit(1)
})
