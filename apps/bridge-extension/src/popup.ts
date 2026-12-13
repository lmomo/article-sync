const badge = document.getElementById('statusBadge') as HTMLElement
const statusText = document.getElementById('statusText') as HTMLElement
const serverUrlInput = document.getElementById('serverUrl') as HTMLInputElement
const tokenInput = document.getElementById('token') as HTMLInputElement
const webUrlInput = document.getElementById('webUrl') as HTMLInputElement
const saveBtn = document.getElementById('saveBtn') as HTMLButtonElement
const openWebBtn = document.getElementById('openWebBtn') as HTMLButtonElement

function renderStatus(connected: boolean) {
  badge.className = `badge ${connected ? 'ok' : 'off'}`
  statusText.textContent = connected ? '已连接本地服务' : '未连接'
}

function refresh() {
  chrome.runtime.sendMessage({ type: 'get_status' }, (res) => {
    if (!res) return
    renderStatus(Boolean(res.connected))
    if (res.config) {
      serverUrlInput.value = res.config.serverUrl || 'ws://127.0.0.1:3456/ws/bridge'
      tokenInput.value = res.config.token || 'article-sync-local'
      webUrlInput.value = res.config.webUrl || 'http://127.0.0.1:5173'
    }
  })
}

saveBtn.addEventListener('click', () => {
  chrome.runtime.sendMessage(
    {
      type: 'save_config',
      config: {
        serverUrl: serverUrlInput.value.trim() || 'ws://127.0.0.1:3456/ws/bridge',
        token: tokenInput.value.trim() || 'article-sync-local',
        webUrl: webUrlInput.value.trim() || 'http://127.0.0.1:5173',
      },
    },
    () => {
      saveBtn.textContent = '已保存'
      setTimeout(() => {
        saveBtn.textContent = '保存并重连'
        refresh()
      }, 1000)
    }
  )
})

openWebBtn.addEventListener('click', () => {
  const url = webUrlInput.value.trim() || 'http://127.0.0.1:5173'
  chrome.tabs.create({ url })
})

refresh()
