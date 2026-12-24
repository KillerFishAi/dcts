import React, { useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  Crown,
  Download,
  ExternalLink,
  Maximize2,
  Printer,
  Send,
  ShieldCheck,
  Sliders,
  X,
} from 'lucide-react';
import { EastMoneyLogo } from './EastMoneyLogo';
import {
  GUIDE_FAQ_ITEMS,
  GUIDE_STEP1_ANNOTATIONS,
  GUIDE_STEP2_ANNOTATIONS,
  VipGuideAnnotation,
  buildStandaloneVipGuideHtml,
} from '../engine/vipGuideHtmlBuilder';

const GUIDE_SHOT_1 = '/assets/aistudio/image_2eec44a6.png';
const GUIDE_SHOT_2 = '/assets/aistudio/image_f3812e00.png';

interface VipGuideViewProps {
  defaultBrandTitle?: string;
  defaultBadgeLabel?: string;
  defaultAccessUrl?: string;
  defaultQuotaSummary?: string;
  onBack: () => void;
}

async function fetchImageAsDataUrl(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : url);
    reader.onerror = () => reject(new Error('read failed'));
    reader.readAsDataURL(blob);
  });
}

export const VipGuideView: React.FC<VipGuideViewProps> = ({
  defaultBrandTitle = '东财声量 · 独享增效中枢',
  defaultBadgeLabel = '机构独享席位',
  defaultAccessUrl = 'https://vip.zjacai.com',
  defaultQuotaSummary = '16核32G独享算力 · 单篇最高16线程 · 12篇同时并发 · 500+平台共享号池',
  onBack,
}) => {
  const [brandTitle, setBrandTitle] = useState(defaultBrandTitle);
  const [badgeLabel, setBadgeLabel] = useState(defaultBadgeLabel);
  const [accessUrl, setAccessUrl] = useState(defaultAccessUrl);
  const [showCustomizer, setShowCustomizer] = useState(false);

  const [activeStep1Id, setActiveStep1Id] = useState<string>(GUIDE_STEP1_ANNOTATIONS[0].id);
  const [activeStep2Id, setActiveStep2Id] = useState<string>(GUIDE_STEP2_ANNOTATIONS[0].id);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [zoomImage, setZoomImage] = useState<{ src: string; caption: string } | null>(null);
  const [exportStatus, setExportStatus] = useState<'idle' | 'exporting' | 'done'>('idle');

  const safeHref = /^https?:\/\//i.test(accessUrl.trim())
    ? accessUrl.trim()
    : `https://${accessUrl.trim() || 'vip.zjacai.com'}`;

  const handleDownloadStandaloneHtml = async () => {
    if (exportStatus === 'exporting') return;
    setExportStatus('exporting');
    try {
      const [img1Data, img2Data] = await Promise.all([
        fetchImageAsDataUrl(GUIDE_SHOT_1).catch(() => GUIDE_SHOT_1),
        fetchImageAsDataUrl(GUIDE_SHOT_2).catch(() => GUIDE_SHOT_2),
      ]);
      const html = buildStandaloneVipGuideHtml({
        brandTitle: brandTitle.trim() || '东财声量 · 独享增效中枢',
        badgeLabel: badgeLabel.trim() || '机构独享席位',
        accessUrl: accessUrl.trim() || 'https://vip.zjacai.com',
        quotaSummary: defaultQuotaSummary,
        image1Src: img1Data,
        image2Src: img2Data,
      });
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      const safeName = (brandTitle.trim() || 'VIP客户').replace(/[\\/:*?"<>|\s]+/g, '_');
      a.download = `${safeName}_保姆级图文使用手册.html`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
      setExportStatus('done');
      setTimeout(() => setExportStatus('idle'), 3000);
    } catch {
      setExportStatus('idle');
    }
  };

  const renderAnnotatedBlock = (
    imageSrc: string,
    caption: string,
    annotations: VipGuideAnnotation[],
    activeId: string,
    onSelect: (id: string) => void
  ) => (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-7 space-y-2.5">
        <div className="relative rounded-2xl overflow-hidden border border-[#F5C77E]/25 bg-[#0C0809] group">
          <img
            src={imageSrc}
            alt={caption}
            referrerPolicy="no-referrer"
            onClick={() => setZoomImage({ src: imageSrc, caption })}
            className="w-full h-auto block cursor-zoom-in select-none"
          />
          {annotations.map((ann) => {
            const isActive = ann.id === activeId;
            return (
              <button
                key={ann.id}
                type="button"
                onClick={() => onSelect(ann.id)}
                style={{ left: `${ann.x}%`, top: `${ann.y}%` }}
                aria-label={`标注 ${ann.num}: ${ann.label}`}
                title={ann.label}
                className={`absolute -translate-x-1/2 -translate-y-1/2 w-7 h-7 sm:w-8 sm:h-8 rounded-full text-xs font-bold font-mono flex items-center justify-center border-2 transition-transform duration-150 cursor-pointer shadow-[0_4px_14px_rgba(0,0,0,0.75)] ${
                  isActive
                    ? 'scale-125 bg-gradient-to-br from-[#F5C77E] to-[#D97706] text-[#1A1008] border-[#FFF5DE] z-20'
                    : 'bg-gradient-to-br from-[#FF6A1A] to-[#DC2626] text-white border-white/90 hover:scale-115 z-10'
                }`}
              >
                {ann.num}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setZoomImage({ src: imageSrc, caption })}
            className="absolute right-3 bottom-3 px-3 py-1.5 rounded-lg bg-[#090708]/88 hover:bg-[#1E1415] border border-[#F5C77E]/35 text-[11px] font-medium text-[#F5C77E] inline-flex items-center gap-1.5 cursor-pointer backdrop-blur-sm transition-colors"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            放大查看原图
          </button>
        </div>
        <p className="text-xs text-stone-400">
          {caption} · 点击图上数字标注或右侧步骤可联动定位
        </p>
      </div>

      <div className="lg:col-span-5 space-y-2.5">
        {annotations.map((ann) => {
          const isActive = ann.id === activeId;
          return (
            <button
              key={ann.id}
              type="button"
              onClick={() => onSelect(ann.id)}
              className={`w-full text-left flex items-start gap-3 p-3.5 rounded-xl border transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#F5C77E]/[0.09] border-[#F5C77E]/50'
                  : 'bg-[#120D0F] border-white/[0.07] hover:border-[#F5C77E]/25'
              }`}
            >
              <span
                className={`shrink-0 w-6 h-6 rounded-lg text-xs font-bold font-mono flex items-center justify-center mt-0.5 ${
                  isActive
                    ? 'bg-gradient-to-br from-[#F5C77E] to-[#D97706] text-[#1A1008]'
                    : 'bg-orange-500/15 text-[#FF944D]'
                }`}
              >
                {ann.num}
              </span>
              <span className="space-y-1 min-w-0">
                <span className="block text-sm font-semibold text-white leading-snug">
                  {ann.title}
                </span>
                <span className="block text-xs text-stone-400 leading-relaxed">{ann.desc}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div id="vip-guide-root" className="max-w-[1260px] mx-auto space-y-10 pb-12">
      {/* Top Action Bar */}
      <div className="sticky top-0 z-30 -mx-2 px-2 py-3 bg-[#090708]/92 backdrop-blur-md border-b border-[#F5C77E]/20 flex flex-wrap items-center justify-between gap-4 print:hidden">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="px-3 py-1.5 rounded-lg bg-[#161012] hover:bg-[#22171A] border border-white/10 text-xs text-stone-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            返回工作台
          </button>
          <span className="text-sm font-semibold text-[#F5C77E] truncate">
            {brandTitle} · 图文使用手册
          </span>
        </div>

        <nav className="hidden xl:flex items-center gap-6 text-xs text-stone-400">
          <a href="#guide-quick" className="hover:text-[#F5C77E] whitespace-nowrap">
            五步上手
          </a>
          <a href="#guide-part1" className="hover:text-[#F5C77E] whitespace-nowrap">
            上半区图解
          </a>
          <a href="#guide-part2" className="hover:text-[#F5C77E] whitespace-nowrap">
            下半区图解
          </a>
          <a href="#guide-pro" className="hover:text-[#F5C77E] whitespace-nowrap">
            VIP 亮点
          </a>
          <a href="#guide-faq" className="hover:text-[#F5C77E] whitespace-nowrap">
            常见问题
          </a>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            id="guide-customize-btn"
            onClick={() => setShowCustomizer((v) => !v)}
            className={`px-3 py-2 rounded-lg text-xs font-medium border inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
              showCustomizer
                ? 'bg-[#F5C77E]/15 border-[#F5C77E]/50 text-[#F5C77E]'
                : 'bg-[#161012] hover:bg-[#22171A] border-white/10 text-stone-200'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            改抬头/网址
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="px-3 py-2 rounded-lg bg-[#161012] hover:bg-[#22171A] border border-white/10 text-xs font-medium text-stone-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            导出 PDF
          </button>
          <button
            type="button"
            id="guide-download-html-btn"
            onClick={handleDownloadStandaloneHtml}
            className="px-4 py-2 rounded-lg bg-gradient-to-r from-[#FF6A1A] to-[#DC2626] hover:from-[#FF7D33] hover:to-[#EF4444] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-[inset_0_1px_0_0_rgba(255,255,255,0.22)]"
          >
            {exportStatus === 'done' ? (
              <>
                <Check className="w-3.5 h-3.5" />
                已导出带图 HTML
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5" />
                {exportStatus === 'exporting' ? '正在打包图片...' : '一键下载发客户 (.html)'}
              </>
            )}
          </button>
        </div>
      </div>

      {/* Optional Brand / Domain Customizer Bar */}
      {showCustomizer && (
        <div
          id="guide-customizer-panel"
          className="rounded-2xl bg-[#150F11] border border-[#F5C77E]/30 p-4 grid grid-cols-1 md:grid-cols-3 gap-3.5 print:hidden"
        >
          <div className="space-y-1">
            <label htmlFor="guide-brand-input" className="block text-xs text-stone-400">
              客户专属主抬头（导出 HTML 时同步生效）
            </label>
            <input
              id="guide-brand-input"
              type="text"
              value={brandTitle}
              onChange={(e) => setBrandTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0A0708] border border-white/12 focus:border-[#F5C77E] focus:outline-none text-xs text-white"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="guide-badge-input" className="block text-xs text-stone-400">
              金色席位铭牌文案
            </label>
            <input
              id="guide-badge-input"
              type="text"
              value={badgeLabel}
              onChange={(e) => setBadgeLabel(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0A0708] border border-white/12 focus:border-[#F5C77E] focus:outline-none text-xs text-white"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="guide-url-input" className="block text-xs text-stone-400">
              客户专属加密访问网址
            </label>
            <input
              id="guide-url-input"
              type="text"
              value={accessUrl}
              onChange={(e) => setAccessUrl(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#0A0708] border border-white/12 focus:border-[#F5C77E] focus:outline-none text-xs text-[#F5C77E] font-mono"
            />
          </div>
        </div>
      )}

      {/* Editorial Hero Banner */}
      <section className="rounded-2xl bg-gradient-to-br from-[#171012] via-[#120D0F] to-[#0D090A] border border-[#F5C77E]/25 p-7 sm:p-9 space-y-6">
        <div className="flex flex-wrap items-center gap-3 text-xs text-[#F5C77E]">
          <EastMoneyLogo size={26} className="shrink-0" />
          <span className="font-semibold inline-flex items-center gap-1.5">
            <Crown className="w-3.5 h-3.5" />
            {badgeLabel}
          </span>
          <span aria-hidden="true" className="text-stone-600">
            ·
          </span>
          <span className="text-stone-300">保姆级实景图文操作指南</span>
        </div>

        <div className="space-y-3 max-w-3xl">
          <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-white leading-tight [text-wrap:balance]">
            {brandTitle} · 客户使用手册
          </h1>
          <p className="text-sm sm:text-base text-stone-400 leading-relaxed">
            专为企业独享席位打造：30 秒即可完成单篇或多篇批量投放，全面支持「匀速自然释放曲线」「定时预约无人值守」与「手机 Telegram 自动结单战报」。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 print:hidden">
          <a
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#FF6A1A] to-[#DC2626] hover:from-[#FF7D33] hover:to-[#EF4444] text-xs font-semibold text-white inline-flex items-center gap-2 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.25)]"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            打开专属工作台 ({accessUrl})
          </a>
          <button
            type="button"
            onClick={handleDownloadStandaloneHtml}
            className="px-4 py-2.5 rounded-xl bg-[#F5C77E]/10 hover:bg-[#F5C77E]/16 border border-[#F5C77E]/30 text-xs font-medium text-[#F5C77E] inline-flex items-center gap-2 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            导出单文件图文网页（直接拖进 Telegram 发客户）
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 pt-5 border-t border-white/[0.08]">
          <div>
            <div className="text-xs text-stone-500 mb-1">专属 HTTPS 加密网址</div>
            <div className="text-sm font-mono font-semibold text-[#F5C77E]">{accessUrl}</div>
          </div>
          <div>
            <div className="text-xs text-stone-500 mb-1">独享算力与并发保障</div>
            <div className="text-sm font-semibold text-white tabular-nums">{defaultQuotaSummary}</div>
          </div>
          <div>
            <div className="text-xs text-stone-500 mb-1">云端运行与交付保障</div>
            <div className="text-sm font-semibold text-emerald-300 inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              关网页后台照常运行 · 完结自动推送战报
            </div>
          </div>
        </div>
      </section>

      {/* Section 01: 5-Step Quick Flow */}
      <section id="guide-quick" className="space-y-4 scroll-mt-20">
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-white/[0.08]">
          <h2 className="text-xl font-bold text-white">
            <span className="font-mono text-[#F5C77E] mr-2.5">01</span>
            30 秒极速上手五步走
          </h2>
          <p className="text-xs text-stone-400">
            日常投放只需粘贴链接并点运行，其余并发、代理与换号均由云端全自动接管
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          {[
            {
              step: 'STEP 01',
              title: '粘贴文章链接',
              desc: '粘入单篇财富号链接或带标题分享文案；点「多篇批量模式」一次粘多篇。',
            },
            {
              step: 'STEP 02',
              title: '选推广组合',
              desc: '推荐「全套（阅+赞+评）」一站式同步推进；「只刷阅读」纯代理零耗号。',
            },
            {
              step: 'STEP 03',
              title: '设定目标数量',
              desc: '点选快捷档位或手填任意数字；评论随机间隔保持 ≤3 分最自然稳健。',
            },
            {
              step: 'STEP 04',
              title: '速填评论语录',
              desc: '粘贴每行一条，或一键点「盘面复盘 / 科技赛道」生成并勾选「防重微调」。',
            },
            {
              step: 'STEP 05',
              title: '启动或预约',
              desc: '点「立即运行」马上发车，或设好匀速/定时预约后放心关闭网页等战报。',
            },
          ].map((item) => (
            <div
              key={item.step}
              className="rounded-xl bg-[#120D0F] border border-orange-500/[0.14] p-4 space-y-1.5"
            >
              <div className="text-[11px] font-mono font-semibold text-[#F5C77E]">{item.step}</div>
              <h3 className="text-sm font-semibold text-white">{item.title}</h3>
              <p className="text-xs text-stone-400 leading-relaxed">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Section 02: Annotated Screenshot 1 */}
      <section id="guide-part1" className="space-y-4 scroll-mt-20">
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-white/[0.08]">
          <h2 className="text-xl font-bold text-white">
            <span className="font-mono text-[#F5C77E] mr-2.5">02</span>
            上半区实景图解：尊享抬头、效率监控与参数填报
          </h2>
          <p className="text-xs text-stone-400">
            点击实景截图上的红色序号圆点，即可与右侧保姆级说明联动高亮
          </p>
        </div>
        {renderAnnotatedBlock(
          GUIDE_SHOT_1,
          '图 1：专属黑金抬头、近 10 分钟实时效率曲线、链接提取与目标参数区',
          GUIDE_STEP1_ANNOTATIONS,
          activeStep1Id,
          setActiveStep1Id
        )}
      </section>

      {/* Section 03: Annotated Screenshot 2 */}
      <section id="guide-part2" className="space-y-4 scroll-mt-20">
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-white/[0.08]">
          <h2 className="text-xl font-bold text-white">
            <span className="font-mono text-[#F5C77E] mr-2.5">03</span>
            下半区实景图解：语录速填、匀速/定时调度与战报核对
          </h2>
          <p className="text-xs text-stone-400">
            支持匀速平滑释放、预约定时开跑及公开阅读净增量实时核对
          </p>
        </div>
        {renderAnnotatedBlock(
          GUIDE_SHOT_2,
          '图 2：评论题材速填、智能并发调度、投放曲线、定时预约与任务进度表',
          GUIDE_STEP2_ANNOTATIONS,
          activeStep2Id,
          setActiveStep2Id
        )}
      </section>

      {/* Section 04: 3 VIP Highlights */}
      <section id="guide-pro" className="space-y-4 scroll-mt-20">
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-white/[0.08]">
          <h2 className="text-xl font-bold text-white">
            <span className="font-mono text-[#F5C77E] mr-2.5">04</span>
            三大 VIP 专属提效亮点
          </h2>
          <p className="text-xs text-stone-400">
            充分发挥 16 核 32G 独享服务器性能，兼顾爆发力与自然真实度
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="rounded-2xl bg-[#120D0F] border border-[#F5C77E]/20 p-5 space-y-2">
            <h3 className="text-base font-semibold text-[#F5C77E]">匀速自然投放曲线</h3>
            <p className="text-xs text-stone-300 leading-relaxed">
              新稿抢热榜用「极速直达」几分钟达标；深度长文或盘中持续维护热度，切换到「匀速自然投放」并选 1～4 小时释放，系统会自动缩容线程并插入自然随机停顿，阅读曲线如真实股民浏览般平滑攀升。
            </p>
          </div>
          <div className="rounded-2xl bg-[#120D0F] border border-[#F5C77E]/20 p-5 space-y-2">
            <h3 className="text-base font-semibold text-[#F5C77E]">定时预约无人值守</h3>
            <p className="text-xs text-stone-300 leading-relaxed">
              睡前或盘前提前排好次日推文，一键点击「+30分 / +1小时 / 明早09:15」或指定精确时间后点「确认定时预约」，到点由云端独享机自动开跑，彻底解放人工盯盘时间。
            </p>
          </div>
          <div className="rounded-2xl bg-[#120D0F] border border-[#F5C77E]/20 p-5 space-y-2">
            <h3 className="text-base font-semibold text-[#F5C77E]">Telegram 自动结单战报</h3>
            <p className="text-xs text-stone-300 leading-relaxed">
              点击顶部「Telegram战报」完成一次绑定后，每篇文章达标完结，手机 Telegram 立刻自动弹出含「公开阅读起始 → 当前、净增 +XXX、原文链接」的精美结单卡片，零账号隐私外泄。
            </p>
          </div>
        </div>
      </section>

      {/* Section 05: FAQ Accordion */}
      <section id="guide-faq" className="space-y-4 scroll-mt-20">
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-3 border-b border-white/[0.08]">
          <h2 className="text-xl font-bold text-white">
            <span className="font-mono text-[#F5C77E] mr-2.5">05</span>
            常见问题速查
          </h2>
          <p className="text-xs text-stone-400">
            如需协助绑定 Telegram 战报群或调整并发配额，随时联系专属顾问
          </p>
        </div>

        <div className="space-y-2.5">
          {GUIDE_FAQ_ITEMS.map((item, idx) => {
            const isOpen = openFaqIdx === idx;
            return (
              <div
                key={item.q}
                className="rounded-xl bg-[#120D0F] border border-white/[0.08] overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                  aria-expanded={isOpen}
                  className="w-full text-left px-5 py-4 flex items-center justify-between gap-4 text-sm font-semibold text-white hover:text-[#F5C77E] transition-colors cursor-pointer"
                >
                  <span>{item.q}</span>
                  <BookOpen
                    className={`w-4 h-4 shrink-0 transition-colors ${
                      isOpen ? 'text-[#F5C77E]' : 'text-stone-500'
                    }`}
                  />
                </button>
                {isOpen && (
                  <div className="px-5 pb-4 text-xs text-stone-400 leading-relaxed border-t border-white/[0.05] pt-3">
                    {item.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Fullscreen Zoom Lightbox */}
      {zoomImage && (
        <div
          id="guide-zoom-modal"
          role="dialog"
          aria-modal="true"
          onClick={() => setZoomImage(null)}
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-sm flex items-center justify-center p-4 sm:p-8"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-[1320px] w-full max-h-[92vh] flex flex-col gap-3"
          >
            <div className="flex items-center justify-between gap-4 text-xs text-[#F5C77E]">
              <span className="font-medium truncate">{zoomImage.caption}</span>
              <button
                type="button"
                onClick={() => setZoomImage(null)}
                className="px-3 py-1.5 rounded-lg bg-[#1C1416] hover:bg-[#2A1D20] border border-[#F5C77E]/30 text-white inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                关闭预览
              </button>
            </div>
            <img
              src={zoomImage.src}
              alt={zoomImage.caption}
              referrerPolicy="no-referrer"
              className="w-full max-h-[82vh] object-contain rounded-xl border border-[#F5C77E]/25 bg-[#090708]"
            />
          </div>
        </div>
      )}
    </div>
  );
};
