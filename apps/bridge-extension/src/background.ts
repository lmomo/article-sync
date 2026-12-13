const DEFAULT_SERVER_URL = 'ws://127.0.0.1:3456/ws/bridge'
const DEFAULT_TOKEN = 'article-sync-local'
const ALARM_NAME = 'article-sync-keepalive'

interface BridgeConfig {
  serverUrl: string
  token: string
  webUrl: string
}

interface BridgeHeaderRule {
  urlFilter: string
  headers: Record<string, string>
  resourceTypes?: string[]
}

interface BridgeFetchParams {
  url: string
  method?: string
  headers?: Record<string, string>
  body?: string
  bodyBase64?: string
  multipart?: Array<
    | { name: string; value: string }
    | { name: string; base64: string; filename: string; contentType: string }
  >
  headerRules?: BridgeHeaderRule[]
  responseType?: 'text' | 'base64'
}

interface XhsFillParams {
  title: string
  content: string
  tags: string[]
  images: Array<{ filename: string; base64: string; contentType: string }>
  autoSaveDraft: boolean
}

interface PageFillParams {
  platform: 'toutiao' | 'douyin_note' | 'douyin_article'
  url: string
  title: string
  content: string
  html?: string
  tags?: string[]
  images?: Array<{ filename: string; base64: string; contentType: string }>
  autoSaveDraft: boolean
}

let ws: WebSocket | null = null
let isConnected = false
let reconnectTimer: ReturnType<typeof setTimeout> | null = null
let nextDnrRuleId = 50000

async function getConfig(): Promise<BridgeConfig> {
  const stored = await chrome.storage.local.get(['serverUrl', 'token', 'webUrl'])
  return {
    serverUrl: (stored.serverUrl as string) || DEFAULT_SERVER_URL,
    token: (stored.token as string) || DEFAULT_TOKEN,
    webUrl: (stored.webUrl as string) || 'http://127.0.0.1:3456',
  }
}

function updateBadge(connected: boolean) {
  isConnected = connected
  chrome.action.setBadgeText({ text: connected ? 'ON' : '' })
  chrome.action.setBadgeBackgroundColor({ color: connected ? '#10B981' : '#EF4444' })
}

async function connect() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return
  }

  const cfg = await getConfig()
  const sep = cfg.serverUrl.includes('?') ? '&' : '?'
  const url = `${cfg.serverUrl}${sep}token=${encodeURIComponent(cfg.token)}&version=${encodeURIComponent(chrome.runtime.getManifest().version)}`

  try {
    const socket = new WebSocket(url)
    ws = socket

    socket.onopen = () => {
      updateBadge(true)
      if (reconnectTimer) {
        clearTimeout(reconnectTimer)
        reconnectTimer = null
      }
      socket.send(
        JSON.stringify({
          type: 'hello',
          version: chrome.runtime.getManifest().version,
        })
      )
    }

    socket.onmessage = async (event) => {
      try {
        const msg = JSON.parse(String(event.data))
        if (msg.type === 'ping') {
          socket.send(JSON.stringify({ type: 'pong', time: Date.now() }))
          return
        }
        if (msg.id && msg.method) {
          await handleRpc(socket, msg.id, msg.method, msg.params)
        }
      } catch (err) {
        console.error('[Bridge] Message handling error:', err)
      }
    }

    socket.onclose = () => {
      if (ws === socket) {
        ws = null
      }
      updateBadge(false)
      scheduleReconnect()
    }

    socket.onerror = () => {
      updateBadge(false)
    }
  } catch {
    updateBadge(false)
    scheduleReconnect()
  }
}

function scheduleReconnect() {
  if (reconnectTimer) return
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null
    connect()
  }, 3000)
}

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/^data:[^;]+;base64,/, '')
  const binary = atob(clean)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf)
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary)
}

async function addTempHeaderRules(rules?: BridgeHeaderRule[]): Promise<number[]> {
  if (!rules || rules.length === 0) return []
  const ids: number[] = []
  const dnrRules: chrome.declarativeNetRequest.Rule[] = []

  for (const r of rules) {
    const id = nextDnrRuleId++
    if (nextDnrRuleId > 90000) nextDnrRuleId = 50000
    ids.push(id)
    dnrRules.push({
      id,
      priority: 1,
      action: {
        type: chrome.declarativeNetRequest.RuleActionType.MODIFY_HEADERS,
        requestHeaders: Object.entries(r.headers).map(([header, value]) => ({
          header,
          operation: chrome.declarativeNetRequest.HeaderOperation.SET,
          value,
        })),
      },
      condition: {
        urlFilter: r.urlFilter,
        resourceTypes: [
          chrome.declarativeNetRequest.ResourceType.XMLHTTPREQUEST,
          chrome.declarativeNetRequest.ResourceType.OTHER,
        ],
      },
    })
  }

  await chrome.declarativeNetRequest.updateSessionRules({
    addRules: dnrRules,
    removeRuleIds: ids,
  })
  return ids
}

async function removeTempHeaderRules(ids: number[]): Promise<void> {
  if (ids.length === 0) return
  try {
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: ids,
    })
  } catch {
    // Ignore cleanup errors
  }
}

async function handleHttpFetch(params: BridgeFetchParams) {
  const ruleIds = await addTempHeaderRules(params.headerRules)
  try {
    const init: RequestInit = {
      method: params.method || 'GET',
      credentials: 'include',
    }

    const headers: Record<string, string> = { ...(params.headers || {}) }

    if (params.multipart && params.multipart.length > 0) {
      const form = new FormData()
      for (const field of params.multipart) {
        if ('value' in field) {
          form.append(field.name, field.value)
        } else {
          const bytes = base64ToUint8Array(field.base64)
          const blob = new Blob([bytes.buffer as ArrayBuffer], {
            type: field.contentType || 'application/octet-stream',
          })
          form.append(field.name, blob, field.filename || 'file.bin')
        }
      }
      init.body = form
      // Let browser set multipart boundary header
      delete headers['Content-Type']
      delete headers['content-type']
    } else if (params.bodyBase64) {
      const bytes = base64ToUint8Array(params.bodyBase64)
      init.body = new Blob([bytes.buffer as ArrayBuffer], {
        type: headers['Content-Type'] || headers['content-type'] || 'application/octet-stream',
      })
    } else if (params.body !== undefined) {
      init.body = params.body
    }

    if (Object.keys(headers).length > 0) {
      init.headers = headers
    }

    const response = await fetch(params.url, init)
    const respHeaders: Record<string, string> = {}
    response.headers.forEach((value, key) => {
      respHeaders[key.toLowerCase()] = value
    })

    if (params.responseType === 'base64') {
      const buf = await response.arrayBuffer()
      return {
        ok: response.ok,
        status: response.status,
        statusText: response.statusText,
        url: response.url,
        headers: respHeaders,
        bodyBase64: arrayBufferToBase64(buf),
      }
    }

    const bodyText = await response.text()
    return {
      ok: response.ok,
      status: response.status,
      statusText: response.statusText,
      url: response.url,
      headers: respHeaders,
      bodyText,
    }
  } finally {
    await removeTempHeaderRules(ruleIds)
  }
}

async function waitForTabComplete(tabId: number, timeoutMs = 20000): Promise<chrome.tabs.Tab> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener)
      chrome.tabs.get(tabId).then(resolve).catch(reject)
    }, timeoutMs)

    const listener = (updatedId: number, info: chrome.tabs.TabChangeInfo, tab: chrome.tabs.Tab) => {
      if (updatedId === tabId && info.status === 'complete') {
        clearTimeout(timer)
        chrome.tabs.onUpdated.removeListener(listener)
        resolve(tab)
      }
    }
    chrome.tabs.onUpdated.addListener(listener)
  })
}

async function handleXhsFill(params: XhsFillParams) {
  const publishUrl = 'https://creator.xiaohongshu.com/publish/publish?from=tab_switch&target=image'
  const tab = await chrome.tabs.create({ url: publishUrl, active: true })
  if (!tab.id) {
    throw new Error('无法创建小红书标签页')
  }

  const loadedTab = await waitForTabComplete(tab.id, 20000)
  // Extra settle time for SPA hydration
  await new Promise((r) => setTimeout(r, 2200))

  const currentTab = await chrome.tabs.get(tab.id)
  if (currentTab.url && currentTab.url.includes('/login')) {
    return {
      success: false,
      tabUrl: currentTab.url,
      uploadedCount: 0,
      draftSaved: false,
      message: '小红书尚未登录，已在 Chrome 为你打开登录页，请扫码登录后重新点击同步',
    }
  }

  const execResults = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    args: [params],
    func: async (payload: XhsFillParams) => {
      const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

      const waitForSelector = async <T extends Element>(
        selectors: string[],
        timeoutMs = 15000
      ): Promise<T | null> => {
        const deadline = Date.now() + timeoutMs
        while (Date.now() < deadline) {
          for (const sel of selectors) {
            const el = document.querySelector<T>(sel)
            if (el) return el
          }
          await sleep(300)
        }
        return null
      }

      // 1. Switch to "上传图文" tab if currently on video tab
      const tabCandidates = Array.from(document.querySelectorAll('span, div, button'))
      const imageTab = tabCandidates.find((el) => {
        const txt = (el.textContent || '').trim()
        return txt === '上传图文' && el.children.length === 0
      }) as HTMLElement | undefined
      if (imageTab) {
        imageTab.click()
        await sleep(800)
      }

      // 2. Upload images via file input
      const fileInput = await waitForSelector<HTMLInputElement>(
        [
          'input.upload-input[type="file"]',
          'input[type="file"][accept*="image"]',
          'input[type="file"]',
        ],
        12000
      )

      let uploadedCount = 0
      if (fileInput && payload.images.length > 0) {
        const dt = new DataTransfer()
        for (const img of payload.images) {
          const clean = img.base64.replace(/^data:[^;]+;base64,/, '')
          const bin = atob(clean)
          const bytes = new Uint8Array(bin.length)
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
          const file = new File([bytes], img.filename || 'card.png', {
            type: img.contentType || 'image/png',
          })
          dt.items.add(file)
        }
        fileInput.files = dt.files
        fileInput.dispatchEvent(new Event('change', { bubbles: true }))
        fileInput.dispatchEvent(new Event('input', { bubbles: true }))
        uploadedCount = dt.files.length
        // Wait for XHS editor view to mount after images are selected
        await sleep(2500)
      }

      // 3. Fill title (<=20 chars)
      const titleInput = await waitForSelector<HTMLInputElement>(
        [
          'input[placeholder*="填写标题"]',
          'input.d-text',
          'input.c-input_inner',
          'input[maxlength="20"]',
        ],
        12000
      )
      if (titleInput) {
        const setter = Object.getOwnPropertyDescriptor(
          window.HTMLInputElement.prototype,
          'value'
        )?.set
        if (setter) {
          setter.call(titleInput, payload.title)
        } else {
          titleInput.value = payload.title
        }
        titleInput.dispatchEvent(new Event('input', { bubbles: true }))
        titleInput.dispatchEvent(new Event('change', { bubbles: true }))
      }

      // 4. Fill content editor
      const editor = await waitForSelector<HTMLElement>(
        [
          '.ql-editor[contenteditable="true"]',
          '.tiptap.ProseMirror[contenteditable="true"]',
          '[contenteditable="true"][data-placeholder*="正文"]',
          '[contenteditable="true"]',
          'textarea[placeholder*="正文"]',
        ],
        8000
      )
      if (editor) {
        editor.focus()
        if (editor.tagName === 'TEXTAREA') {
          const ta = editor as HTMLTextAreaElement
          ta.value = payload.content
          ta.dispatchEvent(new Event('input', { bubbles: true }))
        } else {
          const escapedLines = payload.content
            .split('\n')
            .map((line) =>
              line
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
            )
            .map((line) => (line ? `<p>${line}</p>` : '<p><br></p>'))
            .join('')
          editor.innerHTML = escapedLines
          editor.dispatchEvent(new Event('input', { bubbles: true }))
        }
      }

      let draftSaved = false
      if (payload.autoSaveDraft) {
        await sleep(1500)
        const btns = Array.from(document.querySelectorAll('button, span'))
        const draftBtn = btns.find((el) =>
          (el.textContent || '').trim().includes('暂存离开')
        ) as HTMLElement | undefined
        if (draftBtn) {
          draftBtn.click()
          draftSaved = true
        }
      }

      const filledParts: string[] = []
      if (uploadedCount > 0) filledParts.push(`已传 ${uploadedCount} 张卡片图`)
      if (titleInput) filledParts.push('已填标题')
      if (editor) filledParts.push('已填正文与话题')
      if (draftSaved) filledParts.push('已触发暂存草稿')

      return {
        success: uploadedCount > 0 || Boolean(titleInput) || Boolean(editor),
        tabUrl: window.location.href,
        uploadedCount,
        draftSaved,
        message:
          filledParts.length > 0
            ? `小红书安全页面填充完成（${filledParts.join('，')}），请在打开的标签页确认后发布`
            : '已打开小红书发布页，但未定位到表单控件（页面可能改版或仍在加载）',
      }
    },
  })

  const first = execResults?.[0]?.result
  if (!first) {
    return {
      success: false,
      tabUrl: loadedTab.url || publishUrl,
      uploadedCount: 0,
      draftSaved: false,
      message: '未能向小红书页面注入填充脚本',
    }
  }
  return first
}

async function handlePageFill(params: PageFillParams) {
  const tab = await chrome.tabs.create({ url: params.url, active: true })
  if (!tab.id) {
    throw new Error('无法创建目标平台标签页')
  }

  const loadedTab = await waitForTabComplete(tab.id, 22000)
  await new Promise((r) => setTimeout(r, 2400))

  const currentTab = await chrome.tabs.get(tab.id)
  if (
    currentTab.url &&
    (currentTab.url.includes('/login') || currentTab.url.includes('/auth/page/login'))
  ) {
    return {
      success: false,
      tabUrl: currentTab.url,
      uploadedCount: 0,
      draftSaved: false,
      message: '目标平台尚未登录，已在 Chrome 为你打开登录页，请登录后重新点击同步',
    }
  }

  const execResults = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    args: [params],
    func: async (payload: PageFillParams) => {
      const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
      const waitForSelector = async <T extends Element>(
        selectors: string[],
        timeoutMs = 12000
      ): Promise<T | null> => {
        const deadline = Date.now() + timeoutMs
        while (Date.now() < deadline) {
          for (const sel of selectors) {
            const el = document.querySelector<T>(sel)
            if (el) return el
          }
          await sleep(300)
        }
        return null
      }

      const clickTabByText = async (keywords: string[]) => {
        const nodes = Array.from(document.querySelectorAll('span, div, button, a'))
        const match = nodes.find((el) => {
          const txt = (el.textContent || '').trim()
          return el.children.length === 0 && keywords.some((kw) => txt === kw)
        }) as HTMLElement | undefined
        if (match) {
          match.click()
          await sleep(1000)
          return true
        }
        return false
      }

      const setInputValue = (el: HTMLInputElement | HTMLTextAreaElement, val: string) => {
        const proto =
          el.tagName === 'TEXTAREA'
            ? window.HTMLTextAreaElement.prototype
            : window.HTMLInputElement.prototype
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
        if (setter) setter.call(el, val)
        else el.value = val
        el.dispatchEvent(new Event('input', { bubbles: true }))
        el.dispatchEvent(new Event('change', { bubbles: true }))
      }

      // 1. Platform-specific tab switch
      if (payload.platform === 'douyin_note') {
        await clickTabByText(['发布图文', '上传图文'])
      } else if (payload.platform === 'douyin_article') {
        const switched = await clickTabByText(['发布文章', '写文章', '发布长文', '长图文'])
        if (!switched) {
          await clickTabByText(['发布图文'])
        }
      }

      // 2. Upload images if provided
      let uploadedCount = 0
      if (payload.images && payload.images.length > 0) {
        const fileInput = await waitForSelector<HTMLInputElement>(
          [
            'input[type="file"][accept*="image"]',
            'input[type="file"]',
          ],
          payload.platform === 'douyin_note' ? 12000 : 4000
        )
        if (fileInput) {
          const dt = new DataTransfer()
          for (const img of payload.images) {
            const clean = img.base64.replace(/^data:[^;]+;base64,/, '')
            const bin = atob(clean)
            const bytes = new Uint8Array(bin.length)
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
            dt.items.add(
              new File([bytes], img.filename || 'image.png', {
                type: img.contentType || 'image/png',
              })
            )
          }
          fileInput.files = dt.files
          fileInput.dispatchEvent(new Event('change', { bubbles: true }))
          fileInput.dispatchEvent(new Event('input', { bubbles: true }))
          uploadedCount = dt.files.length
          await sleep(2400)
        }
      }

      // 3. Fill Title
      const titleInput = await waitForSelector<HTMLInputElement | HTMLTextAreaElement>(
        [
          'textarea[placeholder*="请输入文章标题"]',
          'input[placeholder*="请输入文章标题"]',
          'input[placeholder*="填写标题"]',
          'input[placeholder*="添加作品标题"]',
          'input[placeholder*="标题"]',
          'textarea[placeholder*="标题"]',
        ],
        10000
      )
      if (titleInput) {
        titleInput.focus()
        setInputValue(titleInput, payload.title)
      }

      // 4. Fill Body (ProseMirror / contenteditable / textarea)
      const editor = await waitForSelector<HTMLElement>(
        [
          '.ProseMirror[contenteditable="true"]',
          '.ql-editor[contenteditable="true"]',
          '.zone-container[contenteditable="true"]',
          '[contenteditable="true"][data-placeholder*="正文"]',
          '[contenteditable="true"][data-placeholder*="作品简介"]',
          '[contenteditable="true"]',
          'textarea[placeholder*="作品简介"]',
          'textarea[placeholder*="正文"]',
        ],
        8000
      )

      if (editor) {
        editor.focus()
        if (editor.tagName === 'TEXTAREA') {
          setInputValue(editor as HTMLTextAreaElement, payload.content)
        } else if (payload.html && payload.platform !== 'douyin_note') {
          editor.innerHTML = payload.html
          editor.dispatchEvent(new Event('input', { bubbles: true }))
        } else {
          const escaped = payload.content
            .split('\n')
            .map((l) =>
              l.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            )
            .map((l) => (l ? `<p>${l}</p>` : '<p><br></p>'))
            .join('')
          editor.innerHTML = escaped
          editor.dispatchEvent(new Event('input', { bubbles: true }))
        }
      }

      // 5. Optionally click draft button
      let draftSaved = false
      if (payload.autoSaveDraft) {
        await sleep(1500)
        const btns = Array.from(document.querySelectorAll('button, span'))
        const draftBtn = btns.find((el) => {
          const txt = (el.textContent || '').trim()
          return txt === '存草稿' || txt === '保存草稿' || txt.includes('暂存离开')
        }) as HTMLElement | undefined
        if (draftBtn) {
          draftBtn.click()
          draftSaved = true
        }
      }

      const parts: string[] = []
      if (uploadedCount > 0) parts.push(`已传 ${uploadedCount} 张图`)
      if (titleInput) parts.push('已填标题')
      if (editor) parts.push('已填正文')
      if (draftSaved) parts.push('已触发存草稿')

      return {
        success: uploadedCount > 0 || Boolean(titleInput) || Boolean(editor),
        tabUrl: window.location.href,
        uploadedCount,
        draftSaved,
        message:
          parts.length > 0
            ? `安全页面填充完成（${parts.join('，')}），请在打开的标签页最终确认后发布或存草稿`
            : '已为你打开创作者发文页，但页面仍在加载或入口结构有更新，请在标签页核对',
      }
    },
  })

  const first = execResults?.[0]?.result
  if (!first) {
    return {
      success: false,
      tabUrl: loadedTab.url || params.url,
      uploadedCount: 0,
      draftSaved: false,
      message: '未能向目标页面注入安全填充脚本',
    }
  }
  return first
}

async function handleRpc(socket: WebSocket, id: string, method: string, params: unknown) {
  try {
    let result: unknown
    switch (method) {
      case 'ping':
        result = { pong: true, version: chrome.runtime.getManifest().version }
        break
      case 'http.fetch':
        result = await handleHttpFetch(params as BridgeFetchParams)
        break
      case 'cookies.get': {
        const { domain } = params as { domain: string }
        const cookies = await chrome.cookies.getAll({ domain })
        result = cookies.map((c) => ({
          name: c.name,
          value: c.value,
          domain: c.domain,
          path: c.path,
        }))
        break
      }
      case 'tabs.open': {
        const { url } = params as { url: string }
        await chrome.tabs.create({ url, active: true })
        result = { opened: true }
        break
      }
      case 'xhs.fill':
        result = await handleXhsFill(params as XhsFillParams)
        break
      case 'page.fill':
        result = await handlePageFill(params as PageFillParams)
        break
      default:
        throw new Error(`Unknown RPC method: ${method}`)
    }
    socket.send(JSON.stringify({ id, ok: true, result }))
  } catch (err) {
    socket.send(
      JSON.stringify({
        id,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      })
    )
  }
}

// Popup communication
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'get_status') {
    getConfig().then((cfg) => {
      sendResponse({ connected: isConnected, config: cfg })
    })
    return true
  }
  if (msg?.type === 'save_config') {
    chrome.storage.local.set(msg.config).then(() => {
      if (ws) {
        try {
          ws.close()
        } catch {
          // ignore
        }
        ws = null
      }
      connect()
      sendResponse({ ok: true })
    })
    return true
  }
  if (msg?.type === 'reconnect') {
    connect()
    sendResponse({ ok: true })
    return true
  }
  return false
})

// Keep Service Worker alive & auto-reconnect
chrome.alarms.create(ALARM_NAME, { periodInMinutes: 0.5 })
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      connect()
    } else {
      try {
        ws.send(JSON.stringify({ type: 'heartbeat', time: Date.now() }))
      } catch {
        connect()
      }
    }
  }
})

chrome.runtime.onInstalled.addListener(() => {
  connect()
})

chrome.runtime.onStartup.addListener(() => {
  connect()
})

connect()
