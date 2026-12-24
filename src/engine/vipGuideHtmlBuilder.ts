export interface VipGuideAnnotation {
  id: string;
  num: string;
  label: string;
  title: string;
  desc: string;
  /** X percentage (0..100) on the screenshot */
  x: number;
  /** Y percentage (0..100) on the screenshot */
  y: number;
}

export interface VipGuideExportOptions {
  brandTitle: string;
  badgeLabel: string;
  accessUrl: string;
  quotaSummary: string;
  image1Src: string;
  image2Src: string;
}

export const GUIDE_STEP1_ANNOTATIONS: VipGuideAnnotation[] = [
  {
    id: 's1-1',
    num: '1',
    label: '尊享抬头与号池余量',
    title: '专属席位与平台共享号池',
    desc: '顶部直观展示您的独享算力配额与实时可用账号数（默认已接入 500+ 平台高活跃共享号池，您无需自备账号，登录即用）。',
    x: 18,
    y: 5.5,
  },
  {
    id: 's1-2',
    num: '2',
    label: 'Telegram战报与改密码',
    title: '自动推送战报 & 首次改密',
    desc: '点击「Telegram战报」绑定后，每篇文章完结手机自动收结单战报；首次登录建议点击「改密码」设置您的专属私密密码。',
    x: 72,
    y: 5.2,
  },
  {
    id: 's1-3',
    num: '3',
    label: '近10分钟实时效率曲线',
    title: '每分钟增速与成功率监控',
    desc: '实时追踪阅读增量（次/分）、点赞成功率与评论成功率动态折线，任务跑得稳不稳、速度有多快一目了然。',
    x: 24,
    y: 17.5,
  },
  {
    id: 's1-4',
    num: '4',
    label: '粘贴文章链接（支持多篇）',
    title: '智能识别分享文案 / 批量入列',
    desc: '支持直接粘贴东财 App 复制出来的一整段带标题分享文案，系统自动提纯链接；点击「多篇批量模式」可一次换行粘多篇。',
    x: 38,
    y: 39.2,
  },
  {
    id: 's1-5',
    num: '5',
    label: '四种推广组合模式',
    title: '按场景一键选定推广组合',
    desc: '日常推荐选「全套（阅+赞+评）」一站式同步推进；若仅需冲公开阅读量，可选「只刷阅读」（纯代理流量，零账号消耗）。',
    x: 56,
    y: 48.2,
  },
  {
    id: 's1-6',
    num: '6',
    label: '设定阅读/点赞/评论目标',
    title: '快捷档位与随机间隔防风控',
    desc: '直接点选快捷数字（如阅读 100/500/1000/2000）或手填任意数值；评论默认「≤3分」随机打散发送，自然模拟真实股民互动。',
    x: 42,
    y: 61.5,
  },
];

export const GUIDE_STEP2_ANNOTATIONS: VipGuideAnnotation[] = [
  {
    id: 's2-1',
    num: '1',
    label: '题材语录速填与防重微调',
    title: '没空写评论？一键填入自然股评',
    desc: '粘贴自定义评论时系统自动同步上方评论条数；也可直接点「盘面复盘 / 科技赛道 / 价值长线 / 互动暖场」速填并勾选「防重微调」。',
    x: 34,
    y: 29.8,
  },
  {
    id: 's2-2',
    num: '2',
    label: '智能并发与动态 IP 调度',
    title: '16 核 32G 算力全自动分配',
    desc: '系统按当前在跑篇数自动分配最优线程与代理提取量（单篇最高 16 线程，多篇并行自动平分总槽位），完全免手动调参。',
    x: 32,
    y: 44.8,
  },
  {
    id: 's2-3',
    num: '3',
    label: '投放节奏曲线',
    title: '极速直达 vs 匀速自然投放',
    desc: '冲热点选「极速直达」几分钟达标；想让阅读量像真实自然流量一样在 1~4 小时内缓缓攀升，切到「匀速自然投放」即可。',
    x: 43,
    y: 52.8,
  },
  {
    id: 's2-4',
    num: '4',
    label: '定时预约开跑',
    title: '盘前睡前提前布控，到点自动跑',
    desc: '一键预约「+30分 / +1小时 / 明早09:15」或指定精确时间，任务会安静停留在队列中，到点由云端全自动启动。',
    x: 72,
    y: 53.8,
  },
  {
    id: 's2-5',
    num: '5',
    label: '加入待跑队列 / 立即运行',
    title: '单篇秒发或攒多篇统一发车',
    desc: '点「立即运行」马上执行；若今天有多篇文章，可先逐篇点「+ 加入待跑队列」，最后点下方绿色「开始全部待启动」统一开跑。',
    x: 86,
    y: 62.5,
  },
  {
    id: 's2-6',
    num: '6',
    label: '实时进度核对与一键战报',
    title: '公开阅读净增量透明可查',
    desc: '每篇文章实时展示进度条与「公开阅读（起始 → 当前，净增 +XXX）」；点「复制汇总战报」即可一键复制结单文本用于复盘。',
    x: 73,
    y: 74.2,
  },
];

export const GUIDE_FAQ_ITEMS = [
  {
    q: '点完「立即运行」或「定时预约」后，关掉浏览器或关电脑任务会停吗？',
    a: '完全不会。所有执行引擎都在 24 小时云端独享服务器后台运行，提交任务后您可以随时关闭网页或电脑，任务照常推进并在完结后自动推送 Telegram 战报。',
  },
  {
    q: '一次性批量提交超过 12 篇文章会不会报错？',
    a: '不会报错。您的独享席位支持最高 12 篇同时并发运行；超出的文章会自动进入「待启动」队列排队，前面每完结一篇，系统秒级自动接力下一篇，直到全部完成。',
  },
  {
    q: '「极速直达」和「匀速自然投放」平时怎么选？',
    a: '刚发新稿想快速抢热榜、拉基础数据时选「极速直达」；重磅长文或盘中持续维护热度、希望阅读曲线看起来像真实自然增长时，强烈推荐选「匀速自然投放（1～4小时）」。',
  },
  {
    q: '如何开启手机 Telegram 自动结单战报？',
    a: '点击顶部「Telegram战报」填入机器人 Token、Chat ID 与中继 API 地址保存即可；如需省心代配，直接把您的 Telegram 账号或战报群发给专属客服，1 分钟即可帮您绑定测通。',
  },
];

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderAnnotatedFigureHtml(
  groupKey: string,
  caption: string,
  imgSrc: string,
  annotations: VipGuideAnnotation[]
): string {
  const pins = annotations
    .map(
      (a, idx) => `
      <button type="button" class="pin${idx === 0 ? ' active' : ''}" data-group="${groupKey}" data-id="${a.id}" style="left:${a.x}%;top:${a.y}%;" title="${escapeHtml(a.label)}" aria-label="标注 ${a.num}: ${escapeHtml(a.label)}">${a.num}</button>`
    )
    .join('');

  const cards = annotations
    .map(
      (a, idx) => `
      <button type="button" class="step-item${idx === 0 ? ' active' : ''}" data-group="${groupKey}" data-id="${a.id}">
        <span class="step-num">${a.num}</span>
        <span class="step-body">
          <span class="step-title">${escapeHtml(a.title)}</span>
          <span class="step-desc">${escapeHtml(a.desc)}</span>
        </span>
      </button>`
    )
    .join('');

  return `
    <div class="visual-split" data-group-container="${groupKey}">
      <div class="shot-col">
        <div class="shot-frame">
          <img src="${imgSrc}" alt="${escapeHtml(caption)}" class="shot-img" data-zoom-caption="${escapeHtml(caption)}" />
          ${pins}
          <button type="button" class="zoom-trigger" data-zoom-src="${imgSrc}" data-zoom-caption="${escapeHtml(caption)}">点击放大原图</button>
        </div>
        <p class="shot-caption">${escapeHtml(caption)} · 点击图上数字标注或右侧步骤可联动高亮</p>
      </div>
      <div class="steps-col">
        ${cards}
      </div>
    </div>`;
}

export function buildStandaloneVipGuideHtml(options: VipGuideExportOptions): string {
  const brand = escapeHtml(options.brandTitle || '东财声量 · 独享增效中枢');
  const badge = escapeHtml(options.badgeLabel || '机构独享席位');
  const accessUrl = escapeHtml(options.accessUrl || 'https://vip.zjacai.com');
  const safeHref = /^https?:\/\//i.test(options.accessUrl || '')
    ? escapeHtml(options.accessUrl)
    : `https://${accessUrl}`;
  const quota = escapeHtml(
    options.quotaSummary || '16核32G独享算力 · 单篇最高16线程 · 12篇同时并发 · 500+高活跃号池'
  );

  const fig1 = renderAnnotatedFigureHtml(
    'g1',
    '图 1：登录抬头、实时效率曲线、文章链接与目标参数设置区',
    options.image1Src,
    GUIDE_STEP1_ANNOTATIONS
  );

  const fig2 = renderAnnotatedFigureHtml(
    'g2',
    '图 2：评论语录速填、匀速投放、定时预约开跑与实时进度战报区',
    options.image2Src,
    GUIDE_STEP2_ANNOTATIONS
  );

  const faqHtml = GUIDE_FAQ_ITEMS.map(
    (item, idx) => `
      <details class="faq-item"${idx === 0 ? ' open' : ''}>
        <summary>${escapeHtml(item.q)}</summary>
        <p>${escapeHtml(item.a)}</p>
      </details>`
  ).join('');

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${brand} · VIP 客户保姆级图文操作指南</title>
<style>
  :root {
    --bg: #090708;
    --surface: #120D0F;
    --surface-2: #181114;
    --border: rgba(245, 199, 126, 0.18);
    --border-soft: rgba(255, 106, 26, 0.14);
    --gold: #F5C77E;
    --gold-dim: #C99B58;
    --accent: #FF6A1A;
    --crimson: #DC2626;
    --text: #F5F2F0;
    --muted: #A8A09C;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html { scroll-behavior: smooth; }
  body {
    font-family: "PingFang SC", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    background: radial-gradient(circle at 12% 0%, rgba(245, 199, 126, 0.08), transparent 36%),
                radial-gradient(circle at 88% 8%, rgba(220, 38, 38, 0.09), transparent 34%),
                var(--bg);
    color: var(--text);
    line-height: 1.65;
    -webkit-font-smoothing: antialiased;
  }
  a { color: inherit; text-decoration: none; }
  .topbar {
    position: sticky;
    top: 0;
    z-index: 40;
    background: rgba(12, 8, 9, 0.92);
    backdrop-filter: blur(12px);
    border-bottom: 1px solid var(--border);
  }
  .topbar-inner {
    max-width: 1240px;
    margin: 0 auto;
    padding: 14px 24px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 24px;
  }
  .brand-wordmark {
    font-size: 16px;
    font-weight: 700;
    color: var(--gold);
    letter-spacing: 0.02em;
    white-space: nowrap;
  }
  .topnav {
    display: flex;
    align-items: center;
    gap: 24px;
    font-size: 13px;
    color: var(--muted);
  }
  .topnav a { white-space: nowrap; transition: color 0.15s; }
  .topnav a:hover { color: var(--gold); }
  .btn-primary {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 9px 18px;
    border-radius: 9px;
    border: none;
    background: linear-gradient(135deg, var(--accent), var(--crimson));
    color: #fff;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
    box-shadow: inset 0 1px 0 rgba(255,255,255,0.22);
  }
  .btn-primary:hover { filter: brightness(1.08); }
  .btn-ghost {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 9px 16px;
    border-radius: 9px;
    border: 1px solid var(--border);
    background: rgba(245, 199, 126, 0.06);
    color: var(--gold);
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
  }
  .btn-ghost:hover { background: rgba(245, 199, 126, 0.12); }
  .wrap {
    max-width: 1240px;
    margin: 0 auto;
    padding: 36px 24px 72px;
  }
  .hero {
    background: linear-gradient(145deg, #161012 0%, #100B0D 100%);
    border: 1px solid var(--border);
    border-radius: 20px;
    padding: 36px 40px;
    margin-bottom: 36px;
  }
  .hero-kicker {
    font-size: 13px;
    color: var(--gold);
    letter-spacing: 0.04em;
    margin-bottom: 12px;
  }
  .hero h1 {
    font-size: clamp(26px, 3.2vw, 38px);
    font-weight: 700;
    color: #fff;
    line-height: 1.25;
    margin-bottom: 14px;
    text-wrap: balance;
  }
  .hero-sub {
    color: var(--muted);
    font-size: 15px;
    max-width: 760px;
    margin-bottom: 24px;
  }
  .hero-meta-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 16px;
    padding-top: 22px;
    border-top: 1px solid rgba(255,255,255,0.08);
  }
  .meta-box-label { font-size: 12px; color: var(--muted); margin-bottom: 4px; }
  .meta-box-val { font-size: 14px; font-weight: 600; color: #fff; font-variant-numeric: tabular-nums; }
  .meta-box-val.gold { color: var(--gold); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  .hero-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    margin-bottom: 24px;
  }
  .section {
    margin-bottom: 48px;
    scroll-margin-top: 76px;
  }
  .section-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 18px;
    padding-bottom: 12px;
    border-bottom: 1px solid rgba(255,255,255,0.08);
  }
  .section-head h2 {
    font-size: 22px;
    font-weight: 700;
    color: #fff;
  }
  .section-head h2 span { color: var(--gold); font-family: ui-monospace, monospace; margin-right: 10px; }
  .section-head p { font-size: 13px; color: var(--muted); }
  .visual-split {
    display: grid;
    grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
    gap: 24px;
    align-items: start;
  }
  .shot-frame {
    position: relative;
    border-radius: 16px;
    overflow: hidden;
    border: 1px solid var(--border);
    background: #0D090A;
  }
  .shot-img {
    display: block;
    width: 100%;
    height: auto;
    cursor: zoom-in;
  }
  .pin {
    position: absolute;
    transform: translate(-50%, -50%);
    width: 30px;
    height: 30px;
    border-radius: 999px;
    border: 2px solid #fff;
    background: linear-gradient(135deg, #FF6A1A, #DC2626);
    color: #fff;
    font-size: 13px;
    font-weight: 700;
    font-family: ui-monospace, monospace;
    cursor: pointer;
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.7);
    transition: transform 0.16s ease, background 0.16s ease;
    z-index: 5;
  }
  .pin:hover, .pin.active {
    transform: translate(-50%, -50%) scale(1.22);
    background: linear-gradient(135deg, #F5C77E, #D97706);
    color: #1A1008;
    border-color: #FFF4DC;
    z-index: 8;
  }
  .zoom-trigger {
    position: absolute;
    right: 12px;
    bottom: 12px;
    padding: 6px 12px;
    border-radius: 8px;
    border: 1px solid rgba(245, 199, 126, 0.35);
    background: rgba(9, 7, 8, 0.86);
    color: var(--gold);
    font-size: 12px;
    cursor: pointer;
  }
  .zoom-trigger:hover { background: rgba(245, 199, 126, 0.18); }
  .shot-caption {
    margin-top: 10px;
    font-size: 12px;
    color: var(--muted);
  }
  .steps-col {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .step-item {
    width: 100%;
    text-align: left;
    display: flex;
    align-items: flex-start;
    gap: 12px;
    padding: 14px 16px;
    border-radius: 14px;
    border: 1px solid rgba(255,255,255,0.07);
    background: var(--surface);
    color: var(--text);
    cursor: pointer;
    transition: border-color 0.15s ease, background 0.15s ease;
  }
  .step-item:hover { border-color: rgba(245, 199, 126, 0.32); }
  .step-item.active {
    border-color: rgba(245, 199, 126, 0.55);
    background: rgba(245, 199, 126, 0.08);
  }
  .step-num {
    flex-shrink: 0;
    width: 26px;
    height: 26px;
    border-radius: 8px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 12px;
    font-weight: 700;
    font-family: ui-monospace, monospace;
    background: rgba(255, 106, 26, 0.18);
    color: #FF944D;
  }
  .step-item.active .step-num {
    background: linear-gradient(135deg, #F5C77E, #D97706);
    color: #1A1008;
  }
  .step-body { display: flex; flex-direction: column; gap: 3px; }
  .step-title { font-size: 14px; font-weight: 600; color: #fff; }
  .step-desc { font-size: 13px; color: var(--muted); line-height: 1.55; }
  .quick-flow {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 14px;
  }
  .flow-card {
    background: var(--surface);
    border: 1px solid var(--border-soft);
    border-radius: 14px;
    padding: 18px 16px;
  }
  .flow-step { font-size: 12px; font-family: ui-monospace, monospace; color: var(--gold); margin-bottom: 6px; }
  .flow-card h3 { font-size: 15px; font-weight: 600; color: #fff; margin-bottom: 6px; }
  .flow-card p { font-size: 13px; color: var(--muted); line-height: 1.55; }
  .pro-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 18px;
  }
  .pro-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 16px;
    padding: 22px;
  }
  .pro-card h3 { font-size: 16px; font-weight: 600; color: var(--gold); margin-bottom: 8px; }
  .pro-card p { font-size: 13.5px; color: #D4CEC9; line-height: 1.65; }
  .faq-list { display: flex; flex-direction: column; gap: 10px; }
  .faq-item {
    background: var(--surface);
    border: 1px solid rgba(255,255,255,0.08);
    border-radius: 14px;
    padding: 16px 20px;
  }
  .faq-item summary {
    font-size: 14.5px;
    font-weight: 600;
    color: #fff;
    cursor: pointer;
    list-style: none;
  }
  .faq-item summary::-webkit-details-marker { display: none; }
  .faq-item p {
    margin-top: 10px;
    font-size: 13.5px;
    color: var(--muted);
    line-height: 1.65;
  }
  .footer {
    border-top: 1px solid rgba(255,255,255,0.08);
    padding-top: 24px;
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 12px;
    font-size: 12.5px;
    color: var(--muted);
  }
  .lightbox {
    position: fixed;
    inset: 0;
    z-index: 100;
    background: rgba(5, 3, 4, 0.92);
    display: none;
    align-items: center;
    justify-content: center;
    padding: 24px;
  }
  .lightbox.open { display: flex; }
  .lightbox-inner {
    max-width: 1280px;
    width: 100%;
    max-height: 92vh;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .lightbox-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    color: var(--gold);
    font-size: 13px;
  }
  .lightbox img {
    width: 100%;
    max-height: 82vh;
    object-fit: contain;
    border-radius: 12px;
    border: 1px solid var(--border);
  }
  @media (max-width: 980px) {
    .visual-split { grid-template-columns: 1fr; }
    .quick-flow { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .pro-grid, .hero-meta-grid { grid-template-columns: 1fr; }
    .topnav { display: none; }
    .hero { padding: 24px 20px; }
  }
  @media print {
    .topbar, .hero-actions, .zoom-trigger { display: none !important; }
    body { background: #090708 !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
</style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <div class="brand-wordmark">${brand}</div>
      <nav class="topnav">
        <a href="#quick">五步上手</a>
        <a href="#part1">界面总览图解</a>
        <a href="#part2">进阶调度图解</a>
        <a href="#pro">VIP 专属功能</a>
        <a href="#faq">常见问题</a>
      </nav>
      <a class="btn-primary" href="${safeHref}" target="_blank" rel="noopener noreferrer">打开专属工作台</a>
    </div>
  </header>

  <main class="wrap">
    <section class="hero">
      <div class="hero-kicker">${badge} · 保姆级图文操作手册</div>
      <h1>${brand} · 客户使用指南</h1>
      <p class="hero-sub">专为高净值机构与VIP独享席位打造：30 秒完成单篇或多篇批量投放，支持匀速自然曲线、定时预约开跑与手机 Telegram 自动结单战报。</p>
      <div class="hero-actions">
        <a class="btn-primary" href="${safeHref}" target="_blank" rel="noopener noreferrer">立即登录工作台</a>
        <button type="button" class="btn-ghost" onclick="window.print()">打印 / 另存为 PDF</button>
      </div>
      <div class="hero-meta-grid">
        <div>
          <div class="meta-box-label">专属加密访问网址</div>
          <div class="meta-box-val gold">${accessUrl}</div>
        </div>
        <div>
          <div class="meta-box-label">独享算力与并发保障</div>
          <div class="meta-box-val">${quota}</div>
        </div>
        <div>
          <div class="meta-box-label">云端无人值守特性</div>
          <div class="meta-box-val">关网页后台照常运行 · 达标自动推送战报</div>
        </div>
      </div>
    </section>

    <section id="quick" class="section">
      <div class="section-head">
        <h2><span>01</span>30 秒极速上手五步走</h2>
        <p>日常投放只需粘贴链接并点运行，其余并发、代理与换号均由系统全自动接管</p>
      </div>
      <div class="quick-flow">
        <div class="flow-card">
          <div class="flow-step">STEP 01</div>
          <h3>粘贴文章链接</h3>
          <p>直接粘入财富号链接或带标题分享文案；点「多篇批量模式」可一次换行粘入多篇。</p>
        </div>
        <div class="flow-card">
          <div class="flow-step">STEP 02</div>
          <h3>选推广组合</h3>
          <p>日常推荐「全套（阅+赞+评）」；只拉公开阅读量选「只刷阅读」，完全不耗账号。</p>
        </div>
        <div class="flow-card">
          <div class="flow-step">STEP 03</div>
          <h3>点选目标数量</h3>
          <p>直接点选快捷数字或手动输入；评论随机间隔保持 ≤3 分钟最自然稳健。</p>
        </div>
        <div class="flow-card">
          <div class="flow-step">STEP 04</div>
          <h3>速填评论语录</h3>
          <p>粘贴每行一条，或一键点选「盘面复盘 / 科技赛道」自动生成并勾选「防重微调」。</p>
        </div>
        <div class="flow-card">
          <div class="flow-step">STEP 05</div>
          <h3>启动或预约</h3>
          <p>点「立即运行」马上发车，或选「匀速自然投放 / 定时预约」后放心关闭网页等战报。</p>
        </div>
      </div>
    </section>

    <section id="part1" class="section">
      <div class="section-head">
        <h2><span>02</span>界面上半区图解：登录抬头、监控曲线与任务填报</h2>
        <p>点击图片上的红色数字圆点，可与右侧保姆级步骤一一联动对照</p>
      </div>
      ${fig1}
    </section>

    <section id="part2" class="section">
      <div class="section-head">
        <h2><span>03</span>界面下半区图解：匀速投放、定时预约与战报核对</h2>
        <p>点击图片上的数字标注或点击「放大原图」查看高清界面细节</p>
      </div>
      ${fig2}
    </section>

    <section id="pro" class="section">
      <div class="section-head">
        <h2><span>04</span>三大 VIP 专属提效亮点</h2>
        <p>充分利用高配独享资源，让数据曲线更真实、日常管理更省心</p>
      </div>
      <div class="pro-grid">
        <div class="pro-card">
          <h3>匀速自然投放曲线</h3>
          <p>急冲热榜用「极速直达」；重磅长文建议切换到「匀速自然投放」并选 1~4 小时释放，系统会自动缩容线程并插入自然停顿，让公开阅读量像真实股民浏览般平滑攀升。</p>
        </div>
        <div class="pro-card">
          <h3>定时预约无人值守</h3>
          <p>盘前或睡前提前把稿子排好，点「+30分 / +1小时 / 明早09:15」或指定精确时间点「确认定时预约」，到点由杭州云端独享机自动开跑，无需早起守电脑。</p>
        </div>
        <div class="pro-card">
          <h3>Telegram 结单自动推</h3>
          <p>在顶部「Telegram战报」绑定专属机器人或战报群后，每篇文章一达标，手机立刻自动收到含「公开阅读起始 → 当前与净增量」的精美结单卡片。</p>
        </div>
      </div>
    </section>

    <section id="faq" class="section">
      <div class="section-head">
        <h2><span>05</span>常见问题速查</h2>
        <p>如有定制需求或需协助绑定 Telegram 战报群，随时联系您的专属技术顾问</p>
      </div>
      <div class="faq-list">${faqHtml}</div>
    </section>

    <footer class="footer">
      <div>${brand} · ${badge}</div>
      <div>专属加密入口：${accessUrl} · 建议收藏至浏览器书签</div>
    </footer>
  </main>

  <div class="lightbox" id="lightbox" role="dialog" aria-modal="true">
    <div class="lightbox-inner">
      <div class="lightbox-bar">
        <span id="lbCaption"></span>
        <button type="button" class="btn-ghost" id="lbClose">关闭预览 (ESC)</button>
      </div>
      <img id="lbImg" src="" alt="放大预览" />
    </div>
  </div>

  <script>
    (function () {
      function activate(group, id) {
        var box = document.querySelector('[data-group-container="' + group + '"]');
        if (!box) return;
        var items = box.querySelectorAll('[data-group="' + group + '"]');
        for (var i = 0; i < items.length; i++) {
          if (items[i].getAttribute('data-id') === id) {
            items[i].classList.add('active');
          } else {
            items[i].classList.remove('active');
          }
        }
      }
      document.addEventListener('click', function (e) {
        var el = e.target.closest('[data-group][data-id]');
        if (el) {
          activate(el.getAttribute('data-group'), el.getAttribute('data-id'));
          return;
        }
        var z = e.target.closest('[data-zoom-src], .shot-img');
        if (z) {
          var src = z.getAttribute('data-zoom-src') || z.getAttribute('src');
          var cap = z.getAttribute('data-zoom-caption') || '';
          var lb = document.getElementById('lightbox');
          document.getElementById('lbImg').setAttribute('src', src);
          document.getElementById('lbCaption').textContent = cap;
          lb.classList.add('open');
        }
      });
      var lb = document.getElementById('lightbox');
      document.getElementById('lbClose').addEventListener('click', function () {
        lb.classList.remove('open');
      });
      lb.addEventListener('click', function (e) {
        if (e.target === lb) lb.classList.remove('open');
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape') lb.classList.remove('open');
      });
    })();
  </script>
</body>
</html>`;
}
