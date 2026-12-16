// Mark JS-enabled browsers so non-JS AI crawlers always see full static SSR panels
document.documentElement.classList.add('js-ready');

// 1. OS detection for smart primary CTA & download card highlight
(function detectOsHighlight() {
  const ua = navigator.userAgent || '';
  const isWin = /Windows/i.test(ua);
  const isMac = /Macintosh|Mac OS X/i.test(ua);
  const labelEl = document.getElementById('heroDownloadLabel');
  let targetOs = 'mac-arm64';
  if (isWin) {
    targetOs = 'win-x64';
    if (labelEl) labelEl.textContent = '免费下载 Windows 绿色版 (v1.0.0)';
  } else if (isMac) {
    targetOs = 'mac-arm64';
    if (labelEl) labelEl.textContent = '免费下载 macOS 绿色版 (v1.0.0)';
  }
  const card = document.querySelector(`.dl-card[data-os="${targetOs}"]`);
  if (card) {
    card.classList.add('recommended');
    const btn = card.querySelector('.btn');
    if (btn) {
      btn.classList.remove('btn-outline', 'btn-dark');
      btn.classList.add('btn-primary');
    }
  }
})();

// 2. Interactive Hero Demo (progressive enhancement over static buttons)
const DEMO_META = {
  weixin: { name: '微信公众号', color: '#07C160', mode: '草稿已保存', type: 'ok' },
  zhihu: { name: '知乎专栏', color: '#0066FF', mode: '草稿已保存', type: 'ok' },
  juejin: { name: '稀土掘金', color: '#1E80FF', mode: '草稿已保存', type: 'ok' },
  csdn: { name: 'CSDN 博客', color: '#FC5531', mode: '已安全兜底存草稿', type: 'safe' },
  xiaohongshu: { name: '小红书图文', color: '#FF2442', mode: '3:4 卡片已填草稿', type: 'safe' },
  bilibili: { name: 'B站专栏', color: '#FB7299', mode: '草稿已保存', type: 'ok' },
  toutiao: { name: '今日头条', color: '#F85959', mode: '真实页面已填草稿', type: 'safe' },
  douyin_note: { name: '抖音图文', color: '#111827', mode: '3:4 卡片已填草稿', type: 'safe' },
  cnblogs: { name: '博客园', color: '#2B6CB0', mode: '草稿已保存', type: 'ok' },
};

const demoPlatWrap = document.getElementById('demoPlatforms');
const demoCountEl = document.getElementById('demoSelectedCount');
const demoLogEl = document.getElementById('demoSyncLog');
const demoSyncBtn = document.getElementById('demoSyncBtn');

function updateDemoCount() {
  if (!demoPlatWrap || !demoCountEl) return;
  const selected = demoPlatWrap.querySelectorAll('.demo-plat-pill.selected').length;
  demoCountEl.textContent = `已选 ${selected} 个`;
}

if (demoPlatWrap) {
  demoPlatWrap.querySelectorAll('.demo-plat-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      btn.classList.toggle('selected');
      updateDemoCount();
    });
  });
}

const DEMO_AI_STATES = {
  clean: {
    editor: `## 为什么不建议手动逐个平台粘贴？\n\n过去用大模型写完一篇技术文章后，在微信公众号、知乎、掘金、CSDN、小红书、B站之间反复调整排版、转存图片和选择分类，通常耗时 30~60 分钟。\n\n- **痛点 1**：外链图片受防盗链限制，跨平台复制后容易裂图\n- **痛点 2**：各平台标题字数上限、摘要长度与必填标签互不兼容\n- **痛点 3**：大模型开场套话与高危引流词未排查时容易被限流`,
    summary: '拆解大模型时代多平台发文的三大低效问题，说明如何通过本地聚合工作台自动清洗 Markdown、转存图床，并以草稿优先机制安全分发至 16 个主流平台。',
    len: '74 字 · 符合掘金直发要求',
  },
  summary: {
    editor: `【AI 已生成 3 套平台风格摘要，点击即可一键切换】\n\n1. 精炼干货（掘金/CSDN · 72字）：\n针对多平台手动排版耗时与防盗链裂图问题，本文演示本地聚合工作台如何完成 Markdown 清洗、去 AI 味润色与 16 平台草稿兜底分发。\n\n2. 导读吸睛（公众号/知乎 · 68字）：\n写完一篇文章还要花 40 分钟逐平台搬运？用这套纯本地多平台分发工作流，10 秒完成 16 平台草稿同步，兼顾排版质量与账号安全。`,
    summary: '针对多平台手动排版耗时与防盗链裂图问题，本文演示本地聚合工作台如何完成 Markdown 清洗、去 AI 味润色与 16 平台草稿兜底分发。',
    len: '72 字 · 已由 AI 提炼',
  },
  risk: {
    editor: `【多平台发布前风控合规自检完成 · 评分：安全】\n\n✓ 未发现站外引流高危词（微信/vx/私信领资料等）\n✓ 未发现广告法绝对化承诺表述（100%必过/无条件包过等）\n✓ 标题字数均已按各平台限制校验（小红书自动截断 ≤20 字）\n✓ 图片资源已全部本地化，无外链防盗链风险`,
    summary: '拆解大模型时代多平台发文的三大低效问题，说明如何通过本地聚合工作台自动清洗 Markdown、转存图床，并以草稿优先机制安全分发至 16 个主流平台。',
    len: '74 字 · 符合掘金直发要求',
  },
  prompts: {
    editor: `【已按不同平台图片比例生成 5 套中英文生图词】\n\n• 微信公众号头图 (2.35:1 · 900×383 · --ar 21:9)：核心主体严格居中，兼容微信转发 1:1 裁切\n• 小红书 / 抖音竖版封面 (3:4 · 1080×1440 · --ar 3:4)：顶部留白便于标题排版\n• 掘金 / 知乎 / B站横版封面 (16:9 · 1920×1080 · --ar 16:9)：极简编辑杂志风\n• 正文插图 (4:3) & 社交方图 (1:1) — 支持一键复制粘贴至即梦/豆包/MJ`,
    summary: '拆解大模型时代多平台发文的三大低效问题，说明如何通过本地聚合工作台自动清洗 Markdown、转存图床，并以草稿优先机制安全分发至 16 个主流平台。',
    len: '74 字 · 符合掘金直发要求',
  },
};

document.querySelectorAll('[data-demo-mode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-demo-mode]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const st = DEMO_AI_STATES[btn.dataset.demoMode];
    if (st) {
      const editorEl = document.getElementById('demoEditor');
      const summaryEl = document.getElementById('demoSummaryText');
      const lenEl = document.getElementById('demoSummaryLen');
      if (editorEl) editorEl.textContent = st.editor;
      if (summaryEl) summaryEl.textContent = st.summary;
      if (lenEl) lenEl.textContent = st.len;
    }
  });
});

let demoRunning = false;
if (demoSyncBtn && demoPlatWrap && demoLogEl) {
  demoSyncBtn.addEventListener('click', async () => {
    if (demoRunning) return;
    const pickedIds = Array.from(demoPlatWrap.querySelectorAll('.demo-plat-pill.selected'))
      .map((el) => el.dataset.pid)
      .filter((id) => DEMO_META[id]);

    if (pickedIds.length === 0) {
      demoLogEl.innerHTML = '<div style="font-size:12px;color:#e11d48;padding:24px 0;text-align:center">请先点击上方勾选至少 1 个目标平台</div>';
      return;
    }

    demoRunning = true;
    demoSyncBtn.textContent = '安全同步中…';
    demoLogEl.innerHTML = pickedIds.map((id) => {
      const p = DEMO_META[id];
      return `
        <div class="demo-log-row" id="log-${id}">
          <span style="display:inline-flex;align-items:center;gap:7px;font-weight:600">
            <span class="plat-dot" style="background:${p.color}"></span>${p.name}
          </span>
          <span class="tag-badge tag-run">等待安全队列…</span>
        </div>
      `;
    }).join('');

    for (const id of pickedIds) {
      const p = DEMO_META[id];
      const row = document.getElementById(`log-${id}`);
      if (!row) continue;
      row.querySelector('.tag-badge').textContent = '正在上传图片 & 保存草稿…';
      await new Promise((r) => setTimeout(r, 380));
      const badge = row.querySelector('.tag-badge');
      badge.className = `tag-badge ${p.type === 'safe' ? 'tag-safe' : 'tag-ok'}`;
      badge.textContent = `✓ ${p.mode}`;
    }
    demoSyncBtn.textContent = '再体验一次模拟同步';
    demoRunning = false;
  });
}

// 3. Static 16 Platforms Filter (toggle hidden attribute without wiping SSR DOM)
const platCards = Array.from(document.querySelectorAll('#platGrid .plat-card'));
document.querySelectorAll('#platFilterTabs button').forEach((btn) => {
  btn.addEventListener('click', () => {
    const group = btn.dataset.group;
    document.querySelectorAll('#platFilterTabs button').forEach((b) => {
      const active = b === btn;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    platCards.forEach((card) => {
      card.hidden = group !== 'all' && card.dataset.group !== group;
    });
  });
});

// 4. Static 8-in-1 AI Suite Tabs (toggle active class over pre-rendered static panels)
const aiTabs = Array.from(document.querySelectorAll('#aiNav .ai-nav-btn'));
const aiPanels = Array.from(document.querySelectorAll('#aiPanels .ai-panel'));
aiTabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    const targetId = `panel-${tab.dataset.aid}`;
    aiTabs.forEach((t) => {
      const active = t === tab;
      t.classList.toggle('active', active);
      t.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    aiPanels.forEach((panel) => {
      panel.classList.toggle('is-active', panel.id === targetId);
    });
  });
});

// 5. Screenshot Lightbox Gallery (lazily mounts <img> on demand so static HTML has zero empty img tags)
const shotButtons = Array.from(document.querySelectorAll('[data-shot-index]'));
const shots = shotButtons.map((btn) => {
  const img = btn.querySelector('img');
  const card = btn.closest('.shot-card');
  const title = card ? card.querySelector('.shot-title')?.textContent || '' : '';
  return {
    src: img ? img.getAttribute('src') : '',
    alt: img ? img.getAttribute('alt') || title : title,
    caption: title,
  };
});

const lightbox = document.getElementById('shotLightbox');
const lightboxStage = document.getElementById('lightboxStage');
const lightboxCaption = document.getElementById('lightboxCaption');
let lightboxImg = null;
let currentShot = 0;

function ensureLightboxImg() {
  if (!lightboxImg && lightboxStage) {
    lightboxImg = document.createElement('img');
    lightboxImg.className = 'lightbox-img';
    lightboxImg.width = 2160;
    lightboxImg.height = 1350;
    lightboxImg.decoding = 'async';
    lightboxStage.appendChild(lightboxImg);
  }
  return lightboxImg;
}

function openLightbox(index) {
  if (!lightbox || !shots.length) return;
  currentShot = (index + shots.length) % shots.length;
  const item = shots[currentShot];
  const img = ensureLightboxImg();
  if (img) {
    img.src = item.src;
    img.alt = item.alt;
  }
  if (lightboxCaption) {
    lightboxCaption.textContent = `${item.caption} (${currentShot + 1} / ${shots.length})`;
  }
  lightbox.classList.add('open');
  document.body.style.overflow = 'hidden';
}

function closeLightbox() {
  if (!lightbox) return;
  lightbox.classList.remove('open');
  document.body.style.overflow = '';
}

shotButtons.forEach((btn) => {
  btn.addEventListener('click', () => openLightbox(Number(btn.dataset.shotIndex)));
});
document.getElementById('lightboxPrev')?.addEventListener('click', () => openLightbox(currentShot - 1));
document.getElementById('lightboxNext')?.addEventListener('click', () => openLightbox(currentShot + 1));
document.getElementById('lightboxClose')?.addEventListener('click', closeLightbox);
lightbox?.addEventListener('click', (e) => {
  if (e.target === lightbox) closeLightbox();
});
document.addEventListener('keydown', (e) => {
  if (!lightbox || !lightbox.classList.contains('open')) return;
  if (e.key === 'Escape') closeLightbox();
  if (e.key === 'ArrowLeft') openLightbox(currentShot - 1);
  if (e.key === 'ArrowRight') openLightbox(currentShot + 1);
});
