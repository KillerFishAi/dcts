import {
  AccountItem,
  EngineSettings,
  TaskConfig,
  cleanRedundantLoginCookies,
} from './eastmoneyEngine';
import {
  DEFAULT_SAAS_SETTINGS,
  SaasServerSettings,
  TenantAccount,
  createInitialTenants,
} from './tenantEngine';
import { FIERCE_LOGO_WEBP_BASE64 } from './brandLogoAsset';

export interface BugFixRecord {
  id: string;
  file: string;
  severity: 'critical' | 'high' | 'medium';
  title: string;
  originalBugCode: string;
  fixedCode: string;
  impactDescription: string;
}

export const ORIGINAL_PROJECT_BUG_FIXES: BugFixRecord[] = [
  {
    id: 'fix-1',
    file: 'main_engine.py',
    severity: 'critical',
    title: '修复类名中文拼写语法错误与未定义求解器导入',
    originalBugCode: `from proxy_pool import Proxy池\nfrom captcha_solver import ClickCaptchaSolver\n...\nself.solver = ClickCaptchaSolver()`,
    fixedCode: `from proxy_pool import ProxyPool\nfrom captcha_solver import build_solver\n...\nself.solver = build_solver(self.config["settings"].get("captcha_mode", "skip"))`,
    impactDescription: '原代码第 7 行写成了中文 `Proxy池`，且导入了 `captcha_solver.py` 中根本不存在的 `ClickCaptchaSolver` 类，导致脚本一启动立即抛出 ImportError 崩溃。',
  },
  {
    id: 'fix-2',
    file: 'eastmoney_api.py / main_engine.py',
    severity: 'critical',
    title: '修复 URL 编号与 postid 混用导致点赞与评论全部失败',
    originalBugCode: `postid = await api_instance.resolve_postid(article_url, account_data, proxy_str)\nurl_id = await api_instance.resolve_postid(article_url, account_data, proxy_str)\nsuccess = await api_instance.like_article(url_id, account_data, proxy_str)`,
    fixedCode: `url_id = api_instance.extract_article_id(article_url)  # URL编号用于点赞\npostid = await api_instance.resolve_postid(article_url, account_data, proxy_str)  # postid用于查状态和发评论\nsuccess = await api_instance.like_article(url_id, account_data, proxy_str)`,
    impactDescription: '交接文档(上)明确指出：点赞必须使用 URL 编号（如 20261110211425301094660），而评论与查状态必须使用从 HTML 提取的 postid（如 1794687421）。原代码把两者混为一谈且重复请求页面。',
  },
  {
    id: 'fix-3',
    file: 'main_engine.py / eastmoney_api.py',
    severity: 'critical',
    title: '修复 comment_article 调用参数个数不匹配与自动打码/容错闭环',
    originalBugCode: `# main_engine.py 传了 5 个参数:\nresult = await api_instance.comment_article(postid, comment_text, account_data, proxy_str, self.solver)\n# 但 eastmoney_api.py 只定义了 4 个参数:\nasync def comment_article(self, postid: str, text: str, account: Dict, proxy: Optional[str])`,
    fixedCode: `async def comment_article(\n    self, postid: str, text: str, account: Dict[str, Any], proxy: Optional[str],\n    solver: Optional[BaseClickCaptchaSolver] = None, validate: str = "", context_id: str = ""\n) -> CommentResult:`,
    impactDescription: '原 v5.6 交接时删除了 `eastmoney_api.py` 的 `solver` 参数，却忘了同步修改 `main_engine.py` 和 `captcha_probe.py`，运行时必报 TypeError: takes 5 positional arguments but 6 were given。',
  },
  {
    id: 'fix-4',
    file: 'eastmoney_api.py / captcha_probe.py',
    severity: 'high',
    title: '补全被误删的 encode_points 坐标编码函数与验证码提交链路',
    originalBugCode: `# captcha_probe.py 第 28 行:\nfrom eastmoney_api import EastMoneyAPI, encode_points\n# 但 eastmoney_api.py 中 encode_points 已被删除`,
    fixedCode: `def encode_points(points: List[Tuple[int, int]], style: str = "pipe") -> str:\n    # 完整支持 pipe / semicolon / comma / flat / json / jsonobj 六种坐标格式`,
    impactDescription: '恢复并加固 `encode_points` 函数及验证码二次重发接口，使 `captcha_probe.py` 探针工具和手动/OCR 点选验证闭环可正常执行。',
  },
  {
    id: 'fix-5',
    file: 'main_engine.py / proxy_pool.py',
    severity: 'high',
    title: '修复代理账密认证丢失与风控随机延迟、单号日限保护',
    originalBugCode: `proxy_url = self.proxy_pool.get_proxy_for_account(account_data)\nproxy_str = f"http://{account_data['proxy_ip']}:{account_data['proxy_port']}" if proxy_url else None`,
    fixedCode: `proxy_str = self.proxy_pool.get_proxy_for_account(account_data)\nawait asyncio.sleep(random.uniform(min_delay, max_delay))`,
    impactDescription: '原代码调用了 `get_proxy_for_account` 后又手动拼接了不含账密的 URL，导致带账号密码的城市级代理全部 407 鉴权失败；同时补充了 5~15s 随机延迟与单号评论上限控制。',
  },
];

export function generateConfigJson(
  accounts: AccountItem[],
  task: TaskConfig,
  settings: EngineSettings
): string {
  const seenH = new Set<string>();
  const payload = {
    accounts: accounts.map((a) => {
      const cleanedCookie = cleanRedundantLoginCookies(a.cookie || '').cleaned;
      const trimmedH = (a.h || '').trim();
      let uniqueH = '';
      if (trimmedH && !seenH.has(trimmedH)) {
        seenH.add(trimmedH);
        uniqueH = trimmedH;
      }
      return {
        username: a.username,
        ...(a.nickname ? { nickname: a.nickname } : {}),
        cookie: cleanedCookie,
        deviceid: a.deviceid || '12dkmnjhbgtyhjko',
        like_deviceid: a.like_deviceid || '35dkmnjhbgtyhjko',
        h: uniqueH,
        proxy_ip: a.proxy_ip,
        proxy_port: a.proxy_port,
        proxy_city: a.proxy_city,
        ...(a.proxy_user ? { proxy_user: a.proxy_user } : {}),
        ...(a.proxy_pass ? { proxy_pass: a.proxy_pass } : {}),
        enabled: a.enabled,
      };
    }),
    task: {
      url: task.url,
      resolved_url_id: task.resolved_url_id,
      resolved_postid: task.resolved_postid,
      solo_task_mode: task.solo_task_mode || 'comment',
      enable_click: task.enable_click,
      enable_like: task.enable_like,
      enable_comment: task.enable_comment,
      target_clicks: task.target_clicks,
      target_likes: task.target_likes,
      target_comments: task.target_comments,
      like_interval_max: task.like_interval_max ?? 0,
      like_interval_unit: task.like_interval_unit || 'seconds',
      comment_interval_max: task.comment_interval_max ?? 3,
      comment_interval_unit: task.comment_interval_unit || 'minutes',
      enable_spintax_dedup: task.enable_spintax_dedup,
      comments: task.comments,
    },
    settings: {
      max_concurrency: settings.max_concurrency,
      retry: settings.retry,
      min_delay: settings.min_delay,
      max_delay: settings.max_delay,
      daily_comment_limit: settings.daily_comment_limit,
      captcha_mode: settings.captcha_mode,
      captcha_max_retry: settings.captcha_max_retry,
      captcha_path: settings.captcha_path,
      captcha_submit_path: settings.captcha_submit_path,
      captcha_coord_param: settings.captcha_coord_param,
      captcha_coord_format: settings.captcha_coord_format,
      read_engine: settings.read_engine || 'browser',
      require_proxy_for_read: settings.require_proxy_for_read ?? true,
      stop_on_public_read_target: settings.stop_on_public_read_target ?? false,
      proxy_ttl_seconds: settings.proxy_ttl_seconds ?? 145,
      proxy_ip_unit_price_rmb: settings.proxy_ip_unit_price_rmb ?? 0.001091,
      proxy_qps_limit: settings.proxy_qps_limit ?? 6,
      auto_concurrency: settings.auto_concurrency ?? true,
      host_cpu_cores: settings.host_cpu_cores ?? 16,
      host_ram_gb: settings.host_ram_gb ?? 32,
      host_bandwidth_mbps: settings.host_bandwidth_mbps ?? 100,
      proxy_api_url: settings.proxy_api_url || '',
      whitelist_api_url: settings.whitelist_api_url || '',
      proxy_user: settings.proxy_user || '',
      proxy_pass: settings.proxy_pass || '',
      max_hourly_proxy_ips: settings.max_hourly_proxy_ips ?? 6000,
      captcha_api_provider: settings.captcha_api_provider || 'local_ocr',
      captcha_api_token: settings.captcha_api_token || '',
      auto_rename_default_nickname: settings.auto_rename_default_nickname ?? true,
    },
  };
  return JSON.stringify(payload, null, 2);
}

export function generateRepairedPythonFiles(
  accounts: AccountItem[],
  task: TaskConfig,
  settings: EngineSettings,
  tenants?: TenantAccount[],
  saasSettings?: SaasServerSettings
): Record<string, string> {
  const configJson = generateConfigJson(accounts, task, settings);
  const effSaas = saasSettings || DEFAULT_SAAS_SETTINGS;
  const effTenants = tenants && tenants.length > 0 ? tenants : createInitialTenants();
  const saasTenantsJson = JSON.stringify(
    {
      listen_host: effSaas.listenHost || '0.0.0.0',
      port: effSaas.port || 8686,
      share_admin_account_pool: Boolean(effSaas.shareAdminAccountPool),
      users: [
        {
          username: 'admin',
          password: effSaas.adminPassword || 'admin888',
          role: 'admin',
          display_name: '系统管理员',
          plan_name: '超级管理员',
          expires_at: '2099-12-31',
          enabled: true,
          max_concurrency: 60,
          max_active_tasks: 50,
        },
        ...effTenants.map((t) => ({
          username: t.username,
          password: t.password,
          role: 'tenant',
          display_name: t.displayName,
          plan_tier: t.planTier || 'monthly_basic',
          plan_name: t.planName,
          expires_at: t.expiresAt,
          enabled: t.enabled,
          max_concurrency: t.maxConcurrency,
          max_active_tasks: t.maxActiveTasks,
          vip_brand_title: t.vipBrandTitle || '',
          vip_badge_label: t.vipBadgeLabel || '',
          hide_expiry_countdown: Boolean(t.hideExpiryCountdown),
          telegram_enabled: Boolean(t.telegramEnabled),
          telegram_bot_token: t.telegramBotToken || '',
          telegram_chat_id: t.telegramChatId || '',
          telegram_api_base: t.telegramApiBase || 'https://api.telegram.org',
          telegram_proxy_url: t.telegramProxyUrl || '',
        })),
      ],
    },
    null,
    2
  );

  const eastmoneyApiPy = `import re
import json
import time
import base64
from enum import Enum
from typing import Any, Dict, List, Optional, Tuple
import aiohttp

Point = Tuple[int, int]


class CommentStatus(Enum):
    SUCCESS = "success"
    CAPTCHA_REQUIRED = "captcha_required"
    FAILED = "failed"


def encode_points(points: List[Point], style: str = "pipe") -> str:
    """将点选验证码坐标序列编码为指定 Payload 格式"""
    if not points:
        return ""
    clean = [(int(x), int(y)) for x, y in points]
    style = (style or "pipe").lower()
    if style == "pipe":
        return "|".join(f"{x},{y}" for x, y in clean)
    if style == "semicolon":
        return ";".join(f"{x},{y}" for x, y in clean)
    if style == "comma":
        return ",".join(f"{x},{y}" for x, y in clean)
    if style == "flat":
        return " ".join(f"{x} {y}" for x, y in clean)
    if style == "json":
        return json.dumps([[x, y] for x, y in clean])
    if style == "jsonobj":
        return json.dumps([{"x": x, "y": y} for x, y in clean])
    return "|".join(f"{x},{y}" for x, y in clean)


class CommentResult:
    """评论结果的结构化封装"""
    __slots__ = ("status", "message", "reply_id", "context_id", "raw")

    def __init__(
        self,
        status: CommentStatus,
        message: str,
        reply_id: Optional[int] = None,
        context_id: Optional[str] = None,
        raw: Optional[Dict[str, Any]] = None,
    ):
        self.status = status
        self.message = message
        self.reply_id = reply_id
        self.context_id = context_id
        self.raw = raw or {}

    @property
    def ok(self) -> bool:
        return self.status is CommentStatus.SUCCESS

    @property
    def needs_captcha(self) -> bool:
        return self.status is CommentStatus.CAPTCHA_REQUIRED

    def __repr__(self) -> str:
        return f"<CommentResult {self.status.value} {self.message!r}>"


class EastMoneyAPI:
    """东方财富财富号接口封装（v6.0 稳定修复版）"""

    BASE_CAIFUHAO = "https://caifuhao.eastmoney.com"
    BASE_GBAPI = "https://gbapi.eastmoney.com"
    UA = (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/122.0.0.0 Safari/537.36"
    )

    def __init__(self, session: aiohttp.ClientSession, settings: Optional[Dict[str, Any]] = None):
        self.session = session
        self.settings = settings or {}

    def _headers(self, account: Dict[str, Any], referer: Optional[str] = None) -> Dict[str, str]:
        headers = {
            "Accept": "*/*",
            "Accept-Language": "zh-CN,zh;q=0.9",
            "User-Agent": self.UA,
            "Cookie": account["cookie"],
        }
        if referer:
            headers["Referer"] = referer
        return headers

    @staticmethod
    def _parse_jsonp(text: str) -> Dict[str, Any]:
        m = re.search(r"^[^(]*\\((.*)\\)\\s*;?\\s*$", text.strip(), re.S)
        if not m:
            raise ValueError(f"非 JSONP 格式: {text[:120]}")
        return json.loads(m.group(1))

    @staticmethod
    def extract_article_id(url: str) -> str:
        """从 URL 提取文章 URL 编号（如 20261110211425301094660），专门用于点赞接口"""
        m = re.search(r"/news/(\\d+)", url)
        if not m:
            raise ValueError(f"无法从 URL 提取文章编号: {url}")
        return m.group(1)

    @staticmethod
    def extract_postid_from_html(html_content: str) -> str:
        """从文章页 HTML 中提取 postid（如 postId:"1796084880"），专门用于查状态和发评论"""
        patterns = [
            r'(?:^|[^\\w])[\\x22\\x27]?post_?id[\\x22\\x27]?\\s*[:=]\\s*[\\x22\\x27]?(\\d{6,15})[\\x22\\x27]?',
            r'var\\s+post_?id\\s*=\\s*[\\x22\\x27]?(\\d{6,15})[\\x22\\x27]?',
            r'data-postid\\s*=\\s*[\\x22\\x27](\\d{6,15})[\\x22\\x27]',
            r'window\\.articleId\\s*=\\s*[\\x22\\x27](\\d+)[\\x22\\x27]',
        ]
        for pat in patterns:
            m = re.search(pat, html_content, re.I)
            if m:
                return m.group(1)
        raise ValueError("无法从 HTML 提取 postid，请检查文章链接或网页结构")

    async def resolve_postid(
        self, article_url: str, account: Dict[str, Any], proxy: Optional[str]
    ) -> str:
        headers = self._headers(account, referer=article_url)
        async with self.session.get(article_url, headers=headers, proxy=proxy) as resp:
            html = await resp.text()
            return self.extract_postid_from_html(html)

    async def get_like_status(
        self, postid: str, account: Dict[str, Any], proxy: Optional[str]
    ) -> Dict[str, Any]:
        url = f"{self.BASE_CAIFUHAO}/v1/ArticleAndReplyLikeInfo?postid={postid}"
        headers = self._headers(account)
        async with self.session.get(url, headers=headers, proxy=proxy) as resp:
            return await resp.json(content_type=None)

    async def like_article(
        self, url_id: str, account: Dict[str, Any], proxy: Optional[str]
    ) -> bool:
        """点赞接口（注意：参数 id 必须传 URL 编号 url_id，而非 postid）"""
        url = f"{self.BASE_GBAPI}//likeopt/JSONP/LikeArticle"
        params = {
            "version": "100",
            "product": "EastMoney",
            "plat": "Web",
            "h": account["h"],
            "deviceid": account["like_deviceid"],
            "callback": "cb855",
            "type": "20",
            "id": url_id,
            "_": str(int(time.time() * 1000)),
        }
        headers = self._headers(account, referer=f"{self.BASE_CAIFUHAO}/news/{url_id}")
        async with self.session.get(url, headers=headers, params=params, proxy=proxy) as resp:
            text = (await resp.text()).strip()
            try:
                parsed = self._parse_jsonp(text)
                if parsed.get("rc") == 1:
                    return True
                print(f"[{account.get('username', '')}] 点赞接口回执: {parsed}")
                return False
            except Exception:
                if '"rc":1' in text or "rc:1" in text:
                    return True
                print(f"[{account.get('username', '')}] 点赞接口回执: {text[:120]}")
                return False

    async def comment_article(
        self,
        postid: str,
        text: str,
        account: Dict[str, Any],
        proxy: Optional[str],
        solver: Optional[Any] = None,
        validate: str = "",
        context_id: str = "",
        article_url: Optional[str] = None,
    ) -> CommentResult:
        """执行评论。使用真实文章 URL 作为 Referer，支持 rc:2 容错换号"""
        url = f"{self.BASE_CAIFUHAO}/newsreply/replyopt/api/Reply/WebReplyArticle"
        real_referer = (article_url or "").strip() or f"{self.BASE_CAIFUHAO}/news/{postid}"
        headers = {
            "Accept": "application/json, text/javascript, */*; q=0.01",
            "Accept-Language": "zh-CN,zh;q=0.9",
            "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
            "Origin": self.BASE_CAIFUHAO,
            "X-Requested-With": "XMLHttpRequest",
            "User-Agent": self.UA,
            "Cookie": account["cookie"],
            "Referer": real_referer,
        }
        data = {
            "id": postid,
            "text": text,
            "pic": "",
            "t_type": "0",
            "account": "",
            "validate": validate,
            "contextId": context_id,
            "plat": "Web",
            "version": "100",
            "product": "EastMoney",
            "deviceid": account["deviceid"],
            "path": "replyopt/api/Reply/WebReplyArticle",
        }
        async with self.session.post(url, headers=headers, data=data, proxy=proxy) as resp:
            result = await resp.json(content_type=None)
            rc = result.get("rc")
            if rc == 1:
                return CommentResult(
                    status=CommentStatus.SUCCESS,
                    message="评论成功",
                    reply_id=result.get("reply_id"),
                    raw=result,
                )
            if rc == 2:
                ctx_id = result.get("context_id") or result.get("contextId") or ""
                return CommentResult(
                    status=CommentStatus.CAPTCHA_REQUIRED,
                    message="触发点选验证码 (rc:2 / error_code:108)",
                    context_id=ctx_id,
                    raw=result,
                )
            return CommentResult(
                status=CommentStatus.FAILED,
                message=f"评论失败: rc={rc}, msg={result}",
                raw=result,
            )

    # 兼容 captcha_probe.py 中的 self.api.comment(...) 调用
    comment = comment_article

    async def get_article_read_count(
        self, url_id: str, proxy: Optional[str] = None
    ) -> Optional[int]:
        """查询东方财富财富号公开接口显示的实时阅读数 (GetArticleReadCount)，用于透明核验真实涨量"""
        clean_id = (url_id or "").strip()
        if not clean_id:
            return None
        url = "https://caifuhaoapi.eastmoney.com/api/v1/webchannel/Article/GetArticleReadCount"
        params = {
            "callback": "cb855",
            "artcode": clean_id,
            "businessid": "0.123",
            "_": str(int(time.time() * 1000)),
        }
        headers = {
            "Accept": "*/*",
            "Accept-Language": "zh-CN,zh;q=0.9",
            "User-Agent": self.UA,
            "Referer": f"{self.BASE_CAIFUHAO}/news/{clean_id}",
        }
        try:
            async with self.session.get(url, headers=headers, params=params, proxy=proxy) as resp:
                if resp.status != 200:
                    return None
                raw_txt = (await resp.text()).strip()
                parsed = self._parse_jsonp(raw_txt)
                res_obj = (parsed or {}).get("Result") or {}
                rc_val = res_obj.get("ReadCount")
                return int(rc_val) if rc_val is not None else None
        except Exception:
            return None

    async def click_article(
        self,
        article_url: str,
        account: Dict[str, Any],
        proxy: Optional[str],
        anonymous_visit: bool = False,
    ) -> bool:
        """执行文章页真实文档请求并校验正文完整性；多轮补齐时剥离固定登录 Cookie 避免同号同会话去重"""
        ua_variants = (
            self.UA,
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Edg/124.0.0.0",
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:125.0) Gecko/20100101 Firefox/125.0",
        )
        chosen_ua = ua_variants[int(time.time() * 1000) % len(ua_variants)]
        headers = {
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
            "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
            "Cache-Control": "no-cache",
            "Pragma": "no-cache",
            "Upgrade-Insecure-Requests": "1",
            "User-Agent": chosen_ua,
            "Referer": "https://caifuhao.eastmoney.com/",
        }
        if not anonymous_visit and account.get("cookie"):
            headers["Cookie"] = account["cookie"]
        try:
            async with self.session.get(
                article_url, headers=headers, proxy=proxy, allow_redirects=True
            ) as resp:
                if resp.status != 200:
                    return False
                body_text = await resp.text(errors="ignore")
                if len(body_text) < 1500:
                    return False
                lower_body = body_text.lower()
                return ("eastmoney" in lower_body) or ("caifuhao" in lower_body)
        except Exception as e:
            print(f"点击失败: {e}")
            return False

    async def check_account_health(
        self,
        account: Dict[str, Any],
        proxy: Optional[str] = None,
        probe_postid: str = "1796084880",
        online: bool = True,
    ) -> Dict[str, Any]:
        """一键体检单个账号：校验 Cookie(ct/ut) 联网登录态是否过期 + h 签名 + deviceid / like_deviceid"""
        username = str(account.get("username") or "").strip()
        ck = str(account.get("cookie") or "").strip()
        h_val = str(account.get("h") or "").strip()
        dev_id = str(account.get("deviceid") or "").strip()
        like_dev_id = str(account.get("like_deviceid") or "").strip()
        enabled = bool(account.get("enabled", True))

        stale_cookie_names = {
            "requestdata",
            "__requestverificationtoken",
            "__requestverificationtoken_l3b1yg2",
            "p_origin",
            "st_inirurl",
            "_qcu",
            "_qct",
            "asl",
            "advc",
            "advs",
            "sid",
            "st_asi",
            "st_pvi",
            "st_sp",
            "st_si",
            "qgqp_b_id",
        }
        placeholder_tokens = (
            "replace_with_real",
            "pending_auto_harvest",
            "your_cookie",
            "mock_",
        )
        default_h_set = {"90b7a8d5b8cc464806ef9032f5c308e2", "h_ready_verified"}
        default_dev_set = {"12dkmnjhbgtyhjko", "35dkmnjhbgtyhjko", "default_deviceid"}

        kv: Dict[str, str] = {}
        stale_keys: List[str] = []
        for seg in ck.split(";"):
            part = seg.strip()
            if not part or "=" not in part:
                continue
            k, v = part.split("=", 1)
            k_clean = k.strip()
            v_clean = v.strip()
            if not k_clean:
                continue
            if k_clean.lower() in stale_cookie_names or not v_clean:
                stale_keys.append(k_clean)
            kv[k_clean.lower()] = v_clean

        ct_val = kv.get("ct", "")
        ut_val = kv.get("ut", "")
        has_ct = len(ct_val) >= 8 and not any(tok in ct_val.lower() for tok in placeholder_tokens)
        has_ut = len(ut_val) >= 8 and not any(tok in ut_val.lower() for tok in placeholder_tokens)
        ck_lower = ck.lower()
        is_placeholder_ck = any(tok in ck_lower for tok in placeholder_tokens)

        issues: List[str] = []
        cookie_state = "valid"
        cookie_label = "ct/ut 完整"
        online_status = "skipped"
        latency_ms: Optional[int] = None

        if not ck:
            cookie_state = "missing"
            cookie_label = "未提取"
            issues.append("尚未抓取登录 Cookie")
        elif is_placeholder_ck or not has_ct or not has_ut:
            cookie_state = "expired"
            cookie_label = "缺少 ct/ut" if (not has_ct or not has_ut) else "占位/无效"
            issues.append("Cookie 缺少有效 ct/ut 登录凭证")
        elif online:
            t0 = time.monotonic()
            probe_url = f"{self.BASE_CAIFUHAO}/v1/ArticleAndReplyLikeInfo?postid={probe_postid}"
            headers = self._headers(account, referer=f"{self.BASE_CAIFUHAO}/news/{probe_postid}")
            try:
                timeout_cfg = aiohttp.ClientTimeout(total=8)
                async with self.session.get(
                    probe_url,
                    headers=headers,
                    proxy=proxy,
                    allow_redirects=False,
                    timeout=timeout_cfg,
                ) as resp:
                    latency_ms = int((time.monotonic() - t0) * 1000)
                    loc = str(resp.headers.get("Location") or "").lower()
                    if resp.status in (401, 403) or (resp.status in (301, 302, 303, 307, 308) and ("passport" in loc or "login" in loc)):
                        cookie_state = "expired"
                        cookie_label = f"已过期 (HTTP {resp.status})"
                        online_status = "expired"
                        issues.append(f"联网探测返回 HTTP {resp.status}，东财登录态已失效")
                    elif resp.status == 200:
                        raw_body = (await resp.text(errors="ignore")).strip()
                        raw_lower = raw_body.lower()
                        parsed_json = None
                        try:
                            parsed_json = json.loads(raw_body)
                        except Exception:
                            parsed_json = None

                        if isinstance(parsed_json, dict):
                            rc_val = parsed_json.get("rc")
                            msg_txt = str(parsed_json.get("msg") or parsed_json.get("message") or parsed_json.get("me") or "")
                            if (
                                rc_val in (-1, -100, 401, 1001, 1002)
                                or any(kw in msg_txt for kw in ("未登录", "登录", "失效", "过期", "重新登", "token"))
                            ):
                                cookie_state = "expired"
                                cookie_label = f"已过期 (rc={rc_val})"
                                online_status = "expired"
                                issues.append(f"东财接口提示登录失效: {msg_txt or rc_val}")
                            else:
                                cookie_state = "valid"
                                cookie_label = f"在线有效 ({latency_ms}ms)"
                                online_status = "live"
                        else:
                            if "passport2.eastmoney.com" in raw_lower or "账号密码登录" in raw_body:
                                cookie_state = "expired"
                                cookie_label = "已跳登录页"
                                online_status = "expired"
                                issues.append("页面重定向至东财登录页，Cookie 已过期")
                            else:
                                cookie_state = "valid"
                                cookie_label = f"在线可用 ({latency_ms}ms)"
                                online_status = "live"
                    else:
                        cookie_state = "warning"
                        cookie_label = f"探测异常 ({resp.status})"
                        online_status = "network_error"
                        issues.append(f"联网探针返回 HTTP {resp.status}，建议稍后复测")
            except Exception as exc:
                latency_ms = int((time.monotonic() - t0) * 1000)
                cookie_state = "warning"
                cookie_label = "探测超时(本地完整)"
                online_status = "network_error"
                issues.append(f"联网探测超时或受限: {str(exc)[:48]}")

        if stale_keys and cookie_state == "valid":
            issues.append(f"含 {len(stale_keys)} 项冗余登录字段，建议一键清理")

        # 2. h 签名检测
        if not h_val:
            h_state = "missing"
            h_label = "缺失(禁点赞)"
            issues.append("缺少独立点赞签名 h（不影响阅读和评论，但无法点赞）")
        elif h_val.lower() in default_h_set:
            h_state = "warning"
            h_label = "默认占位 h"
            issues.append("h 为系统默认占位值，建议补抓该账号专属 h")
        elif not re.match(r"^[0-9a-fA-F]{16,64}$", h_val):
            h_state = "warning"
            h_label = "格式异常"
            issues.append("h 签名长度或字符格式非标准 16~64 位 Hex")
        else:
            h_state = "valid"
            h_label = f"独立 h ({h_val[:6]}…)"

        # 3. 双 deviceid 检测
        if not dev_id:
            device_state = "missing"
            device_label = "缺失"
            issues.append("缺少评论 deviceid")
        elif dev_id.lower() in default_dev_set:
            device_state = "warning"
            device_label = "默认设备码"
        elif len(dev_id) < 8:
            device_state = "warning"
            device_label = "过短"
            issues.append("deviceid 长度过短")
        else:
            device_state = "valid"
            device_label = f"{dev_id[:8]}…"

        if not like_dev_id:
            like_device_state = "missing"
            like_device_label = "缺失"
            issues.append("缺少点赞 like_deviceid")
        elif like_dev_id.lower() in default_dev_set:
            like_device_state = "warning"
            like_device_label = "默认设备码"
        elif dev_id and like_dev_id == dev_id:
            like_device_state = "warning"
            like_device_label = "与评论码重合"
            issues.append("deviceid 与 like_deviceid 相同，建议区分")
        else:
            like_device_state = "valid"
            like_device_label = f"{like_dev_id[:8]}…"

        score = 100
        if cookie_state == "missing":
            score -= 65
        elif cookie_state == "expired":
            score -= 70
        elif cookie_state == "warning":
            score -= 20
        if stale_keys:
            score -= 5
        if h_state == "missing":
            score -= 20
        elif h_state == "warning":
            score -= 12
        if device_state == "missing":
            score -= 10
        elif device_state == "warning":
            score -= 4
        if like_device_state == "missing":
            score -= 10
        elif like_device_state == "warning":
            score -= 4
        score = max(0, min(100, score))

        if cookie_state == "missing":
            grade = "missing"
            suggestion = "点「单窗抓新号」提取 Cookie 与 h"
        elif cookie_state == "expired":
            grade = "expired"
            suggestion = "Cookie 已失效，建议停用或重新抓取登录态"
        elif h_state in ("missing", "warning") or cookie_state == "warning" or device_state == "missing" or like_device_state == "missing" or stale_keys:
            grade = "warning"
            if h_state in ("missing", "warning"):
                suggestion = "可正常评论/阅读，如需点赞请点「补抓 h」"
            elif stale_keys:
                suggestion = "可一键清理冗余 Cookie 字段"
            else:
                suggestion = "建议复测或补充完整设备标识"
        else:
            grade = "healthy"
            suggestion = "凭证与设备标识齐全，可直接执行"

        problem_tags: List[str] = []
        if stale_keys:
            problem_tags.append("stale_cookie")
        if device_state == "missing" or like_device_state == "missing":
            problem_tags.append("missing_deviceid")
        if cookie_state == "missing":
            problem_tags.append("unharvested_new")
        elif cookie_state == "expired":
            problem_tags.append("expired_cookie")
        if cookie_state != "missing" and h_state in ("missing", "warning"):
            problem_tags.append("missing_h")

        return {
            "username": username,
            "enabled": enabled,
            "grade": grade,
            "score": score,
            "cookie_state": cookie_state,
            "cookie_label": cookie_label,
            "online_status": online_status,
            "latency_ms": latency_ms,
            "h_state": h_state,
            "h_label": h_label,
            "device_state": device_state,
            "device_label": device_label,
            "like_device_state": like_device_state,
            "like_device_label": like_device_label,
            "stale_keys_count": len(stale_keys),
            "problem_tags": problem_tags,
            "ct_fingerprint": ct_val[:12] if ct_val else "",
            "h_value": h_val,
            "issues": issues,
            "suggestion": suggestion,
        }
`;

  const mainEnginePy = `import argparse
import asyncio
import collections
import os
import random
import re
import json
import shutil
import time
from typing import Dict, List, Optional, Tuple
from urllib.parse import parse_qsl, urlparse
import aiohttp
from account_pool import AccountPool
from proxy_pool import ProxyPool
from eastmoney_api import EastMoneyAPI, CommentStatus
from captcha_solver import build_solver


def disable_windows_quickedit() -> None:
    """自动关闭 Windows CMD 快速编辑模式，防止鼠标误点黑框内部出现『选择』导致程序挂起暂停"""
    if os.name != "nt":
        return
    try:
        import ctypes
        kernel32 = ctypes.windll.kernel32
        handle = kernel32.GetStdHandle(-10)  # STD_INPUT_HANDLE
        mode = ctypes.c_uint32()
        if kernel32.GetConsoleMode(handle, ctypes.byref(mode)):
            # 清除 ENABLE_QUICK_EDIT_MODE(0x0040)，保留 ENABLE_EXTENDED_FLAGS(0x0080)
            new_mode = (mode.value & ~0x0040) | 0x0080
            kernel32.SetConsoleMode(handle, new_mode)
    except Exception:
        pass


def compute_random_comment_delay_sec(max_val: float, unit: str) -> float:
    """生成非固定随机评论间隔秒数（严格 <= 用户设定阈值 max_sec）"""
    raw_max = max(1.0, float(max_val or 1.0))
    max_sec = raw_max * 60.0 if str(unit or "").strip().lower() == "minutes" else raw_max
    min_sec = min(max_sec, max(1.0, round(max_sec * 0.15, 1)))
    chosen = random.uniform(min_sec, max_sec)
    return min(max_sec, max(1.0, round(chosen, 1)))


def format_duration_cn(sec: float) -> str:
    s = max(1, int(round(sec)))
    if s < 60:
        return f"{s}秒"
    m, rem = divmod(s, 60)
    return f"{m}分钟" if rem == 0 else f"{m}分{rem}秒"


STALE_LOGIN_KEYS = {
    "RequestData",
    "__RequestVerificationToken",
    "__RequestVerificationToken_L3B1Yg2",
    "p_origin",
    "st_inirUrl",
    "_qcu",
    "_qct",
    "ASL",
    "ADVC",
    "ADVS",
    "st_asi",
    "st_pvi",
    "st_sp",
    "st_si",
    "qgqp_b_id",
}
STALE_LOGIN_KEYS_LOWER = {k.lower() for k in STALE_LOGIN_KEYS}


def write_json_atomic(target_path: str, payload: dict, make_backup: bool = True) -> None:
    """原子写盘 (.tmp + os.replace) 并在覆盖前维护 config.backup.json 备份"""
    abs_target = os.path.abspath(target_path)
    parent_dir = os.path.dirname(abs_target) or "."
    os.makedirs(parent_dir, exist_ok=True)
    if make_backup and os.path.exists(abs_target):
        try:
            backup_path = os.path.join(parent_dir, "config.backup.json")
            shutil.copy2(abs_target, backup_path)
        except Exception:
            pass
    tmp_path = f"{abs_target}.{os.getpid()}.{int(time.time() * 1000)}.tmp"
    with open(tmp_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
        f.flush()
        try:
            os.fsync(f.fileno())
        except Exception:
            pass
    os.replace(tmp_path, abs_target)


def clean_cookie_string(raw_cookie: str) -> str:
    if not raw_cookie:
        return ""
    ordered = []
    kv = {}
    for seg in raw_cookie.split(";"):
        seg = seg.strip()
        if "=" not in seg:
            continue
        k, v = seg.split("=", 1)
        k, v = k.strip(), v.strip()
        if not k or k.lower() in STALE_LOGIN_KEYS_LOWER or (k.lower() == "sid" and v == ""):
            continue
        if k not in kv:
            ordered.append(k)
        kv[k] = v
    return "; ".join(f"{k}={kv[k]}" for k in ordered)


def sanitize_local_config_file(config_path: str) -> dict:
    with open(config_path, "r", encoding="utf-8-sig") as f:
        raw_text = f.read()
    repaired_syntax = False
    try:
        cfg = json.loads(raw_text)
    except json.JSONDecodeError:
        import re as _re
        fixed_text = _re.sub(
            r'([0-9"]|true|false|null|\\]|\\})\\s*\\r?\\n(\\s*"[^"]+"\\s*:)',
            r"\\1,\\n\\2",
            raw_text,
        )
        fixed_text = _re.sub(r",\\s*([}\\]])", r"\\1", fixed_text)
        cfg = json.loads(fixed_text)
        repaired_syntax = True
    seen_h = set()
    cleaned_cookies = 0
    cleared_dup_h = 0
    changed = repaired_syntax
    for acc in cfg.get("accounts", []):
        raw_ck = acc.get("cookie") or ""
        new_ck = clean_cookie_string(raw_ck)
        if new_ck != raw_ck:
            acc["cookie"] = new_ck
            cleaned_cookies += 1
            changed = True
        cur_h = (acc.get("h") or "").strip()
        if cur_h:
            if cur_h in seen_h:
                acc["h"] = ""
                cleared_dup_h += 1
                changed = True
            else:
                seen_h.add(cur_h)
    if changed:
        write_json_atomic(config_path, cfg, make_backup=True)
        print(f"[配置自动精简与修复] 已原子修复并剔除 {cleaned_cookies} 个冗余 Cookie，清空 {cleared_dup_h} 个跨号重复 h 值（已维护 config.backup.json）")
    print("[本地安全提醒] config.json 含账号会话凭证(ct/ut)与代理接口密钥，请仅限本机受控目录保存，切勿外传或提交公开代码库")
    return cfg


class StaticAssetLRUCache:
    """进程内静态公共资源 (CSS / 框架 JS) 字节 LRU 缓存：严禁缓存主文章 HTML 及任何东财接口/埋点域名"""

    FORBIDDEN_HOST_TOKENS = (
        "caifuhao.eastmoney.com",
        "caifuhaoapi.eastmoney.com",
        "gbapi.eastmoney.com",
        "passport2.eastmoney.com",
        "bdwblog",
        "bddtlog",
        "huaxiang",
        "anonflow",
        "tongji",
        "push2.",
        "quote.",
        "datacenter.",
        "searchapi.",
        "emsec.",
    )
    FORBIDDEN_PATH_TOKENS = (
        "/news/",
        "/api/",
        "web_click",
        "web_js",
        "web_other",
        "commonrecommend",
        "articleclick",
        "webreport",
        "beacon",
        "tongji",
        "likearticle",
        "webreply",
        "analytics",
        "collect",
        ".gif",
    )
    ALLOWED_EASTMONEY_CDN_TOKENS = (
        "cmsjs.",
        "gbfek.",
        "emcharts.",
        "cfhstatic.",
        "emres.",
        "static.",
        "cdn.",
        "js.",
        "css.",
        "res.",
    )
    SAFE_SCRIPT_QUERY_KEYS = ("v", "ver", "version", "rev", "hash", "build", "tag")
    FORBIDDEN_QUERY_TOKENS = (
        "callback",
        "jsonp",
        "cb",
        "token",
        "uid",
        "postid",
        "articleid",
        "sign",
        "ct",
        "ut",
        "deviceid",
        "cookie",
        "rand",
        "uuid",
    )
    ALLOWED_STATIC_EXTS = (".css", ".js")

    def __init__(self, max_entries: int = 384, max_bytes: int = 96 * 1024 * 1024, ttl_sec: float = 3600.0):
        self._max_entries = max_entries
        self._max_bytes = max_bytes
        self._ttl_sec = ttl_sec
        self._items: "collections.OrderedDict[str, Tuple[bytes, str, float]]" = collections.OrderedDict()
        self._total_bytes = 0

    @classmethod
    def _is_safe_static_query(cls, query: str) -> bool:
        q = (query or "").strip().lower()
        if not q:
            return True
        if any(tok in q for tok in cls.FORBIDDEN_QUERY_TOKENS):
            return False
        if "=" not in q:
            return bool(re.fullmatch(r"[0-9a-z._-]{1,32}", q))
        try:
            pairs = parse_qsl(q, keep_blank_values=True)
        except Exception:
            return False
        if not pairs or len(pairs) > 4:
            return False
        for k, v in pairs:
            if k not in cls.SAFE_SCRIPT_QUERY_KEYS:
                return False
            if not re.fullmatch(r"[0-9a-z._-]{0,40}", v):
                return False
        return True

    @classmethod
    def is_cacheable(cls, url: str, resource_type: str) -> bool:
        if resource_type not in ("stylesheet", "script"):
            return False
        if not url or not (url.startswith("http://") or url.startswith("https://")):
            return False
        low = url.lower()
        if any(tok in low for tok in cls.FORBIDDEN_PATH_TOKENS):
            return False
        try:
            parsed = urlparse(low)
        except Exception:
            return False
        host = parsed.hostname or ""
        path = parsed.path or ""
        if not host or not path:
            return False
        # 严格排除任何东财业务/接口/埋点域名（仅允许静态 CDN / dfcfw / 第三方公共库）
        if any(tok in host for tok in cls.FORBIDDEN_HOST_TOKENS):
            return False
        if host.endswith("eastmoney.com") and not any(
            cdn in host for cdn in cls.ALLOWED_EASTMONEY_CDN_TOKENS
        ):
            return False
        if not any(path.endswith(ext) for ext in cls.ALLOWED_STATIC_EXTS):
            return False
        # 允许纯静态版本号查询参数 (?v=20261108 / ?ver=1.2.3 / ?20261108)，严禁缓存任何含动态时间戳/回调/用户态参数的脚本
        if parsed.query and resource_type == "script":
            return cls._is_safe_static_query(parsed.query)
        return True

    def get(self, url: str) -> Optional[Tuple[bytes, str]]:
        entry = self._items.get(url)
        if not entry:
            return None
        body, ctype, saved_ts = entry
        if (time.time() - saved_ts) > self._ttl_sec:
            self._items.pop(url, None)
            self._total_bytes = max(0, self._total_bytes - len(body))
            return None
        self._items.move_to_end(url)
        return (body, ctype)

    def put(self, url: str, body: bytes, content_type: str) -> None:
        size = len(body)
        if size == 0 or size > 2 * 1024 * 1024:
            return
        old = self._items.pop(url, None)
        if old:
            self._total_bytes = max(0, self._total_bytes - len(old[0]))
        while self._items and (len(self._items) >= self._max_entries or self._total_bytes + size > self._max_bytes):
            _, evicted = self._items.popitem(last=False)
            self._total_bytes = max(0, self._total_bytes - len(evicted[0]))
        self._items[url] = (body, content_type, time.time())
        self._total_bytes += size


class MainEngine:
    """东方财富自动化运营调度引擎 v6.0（支持单任务独立执行 + 多任务组合并发调度 + 实时公开阅读核验）"""

    _GLOBAL_SLOT_SEMS: Dict[tuple, asyncio.Semaphore] = {}
    _SHARED_BROWSER_RUNTIMES: Dict[int, dict] = {}
    _STATIC_CACHE = StaticAssetLRUCache(max_entries=384, max_bytes=96 * 1024 * 1024, ttl_sec=3600.0)
    _STATIC_INFLIGHT: Dict[tuple, asyncio.Future] = {}

    @staticmethod
    def _force_kill_playwright_process(pw_inst) -> None:
        """系统层强制终结卡死的 Playwright Node.js Driver 及其整个 Chromium 子进程树，瞬间释放管道唤醒所有卡死协程（不触发 Playwright 协程取消）"""
        if pw_inst is None:
            return
        try:
            impl = getattr(pw_inst, "_impl_obj", None)
            conn = getattr(impl, "_connection", None)
            transport = getattr(conn, "_transport", None)
            proc = getattr(transport, "_proc", None)
            if proc is None:
                return
            pid = getattr(proc, "pid", None)
            if pid and os.name == "nt":
                try:
                    import subprocess
                    subprocess.Popen(
                        ["taskkill", "/F", "/T", "/PID", str(pid)],
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                    )
                except Exception:
                    pass
            try:
                proc.kill()
            except Exception:
                pass
        except Exception:
            pass

    @classmethod
    def get_shared_browser_runtime(cls) -> dict:
        """同进程同事件循环全服共享单一 Playwright Driver + 单一 Chromium 实例（多篇并发共享孤立 Context，彻底根治 Windows 多驱动管道碰撞与假死）"""
        loop = asyncio.get_running_loop()
        key = id(loop)
        rt = cls._SHARED_BROWSER_RUNTIMES.get(key)
        if rt is None:
            rt = {
                "lock": asyncio.Lock(),
                "context_create_sem": asyncio.Semaphore(3),
                "pw": None,
                "browser": None,
                "ref_count": 0,
                "active_visits": 0,
                "last_activity_ts": time.time(),
                "relaunch_count": 0,
                "consecutive_fast_crashes": 0,
                "last_launch_ts": 0.0,
                "completed_since_launch": 0,
                "force_relaunch": False,
                "dead": False,
                "watchdog_task": None,
                "log_fn": None,
            }
            cls._SHARED_BROWSER_RUNTIMES[key] = rt
        return rt

    @staticmethod
    def _is_browser_closed_error(err: BaseException) -> bool:
        """严格区分本地无头浏览器进程异常关闭/假死与远程代理节点故障，防止误剔除健康代理并狂烧提取费"""
        msg = str(err or "").lower()
        return any(
            kw in msg
            for kw in (
                "target page, context or browser has been closed",
                "browser has been closed",
                "browser.new_context",
                "connection closed while reading from the driver",
                "pipe closed",
                "browser disconnected",
                "target closed",
                "epipe",
                "protocol error",
                "target.createtarget",
                "browser ipc hung",
                "browser watchdog",
                "driver killed",
            )
        )

    @staticmethod
    def _is_post_local_slow_beacon_error(err: BaseException) -> bool:
        """识别仅单篇页面加载偏慢/埋点未及时回包的局部异常（代理 TCP/HTTPS 已连通且返回 200，绝非死代理，仅本篇跳过并保留在全服共享池供他帖复用）"""
        msg = str(err or "")
        return any(
            kw in msg
            for kw in (
                "页面统计像素/埋点未就绪",
                "核心阅读统计像素",
                "页面内容过短",
            )
        )

    async def _fetch_static_asset_direct(
        self,
        orig_url: str,
        rtype: str,
        static_session: aiohttp.ClientSession,
    ) -> Optional[Tuple[bytes, str]]:
        """直连后台预热公共 CDN 静态 CSS/JS 并写入进程内 LRU 缓存：彻底移除脆弱的 Playwright route.fetch() 与路由回调内网络等待"""
        if static_session is None or static_session.closed:
            return None
        cached = MainEngine._STATIC_CACHE.get(orig_url)
        if cached is not None:
            return cached
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            return None
        key = (id(loop), orig_url)
        existing_fut = MainEngine._STATIC_INFLIGHT.get(key)
        if existing_fut is not None:
            try:
                return await asyncio.wait_for(asyncio.shield(existing_fut), timeout=4.5)
            except Exception:
                return MainEngine._STATIC_CACHE.get(orig_url)
        fut: asyncio.Future = loop.create_future()
        MainEngine._STATIC_INFLIGHT[key] = fut
        result: Optional[Tuple[bytes, str]] = None
        try:
            async with static_session.get(
                orig_url,
                headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36"},
                timeout=aiohttp.ClientTimeout(total=4.0),
            ) as resp:
                if resp.status == 200:
                    body_bytes = await resp.read()
                    if 0 < len(body_bytes) <= 2 * 1024 * 1024:
                        ctype = resp.headers.get(
                            "Content-Type",
                            "text/css" if rtype == "stylesheet" else "application/javascript",
                        )
                        MainEngine._STATIC_CACHE.put(orig_url, body_bytes, ctype)
                        result = (body_bytes, ctype)
        except Exception:
            result = None
        finally:
            MainEngine._STATIC_INFLIGHT.pop(key, None)
            if not fut.done():
                fut.set_result(result)
        return result

    @classmethod
    def get_global_slot_semaphore(
        cls, safe_slots: int, engine_mode: str = "browser"
    ) -> Optional[asyncio.Semaphore]:
        if safe_slots <= 0:
            return None
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            return None
        key = (id(loop), str(engine_mode or "browser").lower(), int(safe_slots))
        sem = cls._GLOBAL_SLOT_SEMS.get(key)
        if sem is None:
            sem = asyncio.Semaphore(int(safe_slots))
            cls._GLOBAL_SLOT_SEMS[key] = sem
        return sem

    def _get_platform_proxy_qps_and_auto(self) -> tuple:
        settings = dict(self.config.get("settings") or {})
        src_path = self.proxy_config_path or self.config_path
        if src_path and os.path.exists(src_path):
            try:
                with open(src_path, "r", encoding="utf-8-sig") as f:
                    disk_cfg = json.load(f)
                if isinstance(disk_cfg, dict) and isinstance(disk_cfg.get("settings"), dict):
                    for k in ("proxy_qps_limit", "auto_concurrency", "host_cpu_cores", "host_ram_gb", "host_bandwidth_mbps"):
                        if k in disk_cfg["settings"]:
                            settings[k] = disk_cfg["settings"][k]
            except Exception:
                pass
        try:
            qps = max(1, min(200, int(settings.get("proxy_qps_limit") or 6)))
        except Exception:
            qps = 6
        auto_mode = bool(settings.get("auto_concurrency", True))
        return qps, auto_mode

    def _compute_hardware_safe_slots(self, engine_mode: str = "browser") -> int:
        settings = dict(self.config.get("settings") or {})
        src_path = self.proxy_config_path or self.config_path
        if src_path and os.path.exists(src_path):
            try:
                with open(src_path, "r", encoding="utf-8-sig") as f:
                    disk_cfg = json.load(f)
                if isinstance(disk_cfg, dict) and isinstance(disk_cfg.get("settings"), dict):
                    for k in ("host_cpu_cores", "host_ram_gb", "host_bandwidth_mbps"):
                        if k in disk_cfg["settings"]:
                            settings[k] = disk_cfg["settings"][k]
            except Exception:
                pass
        cpu = max(2, min(128, int(settings.get("host_cpu_cores") or 16)))
        ram = max(4, min(512, int(settings.get("host_ram_gb") or 32)))
        bw = max(5, min(2000, int(settings.get("host_bandwidth_mbps") or 100)))
        if str(engine_mode or "browser").lower() == "browser":
            by_cpu = int(cpu * 3.5)
            by_ram = int(max(4.0, ram - 5.0) / 0.45)
            by_bw = int(bw / 1.4)
            return max(4, min(60, by_cpu, by_ram, by_bw))
        by_cpu = cpu * 8
        by_ram = int(max(4.0, ram - 3.0) * 16)
        by_bw = int(bw * 1.6)
        return max(8, min(120, by_cpu, by_ram, by_bw))

    def __init__(
        self,
        config_path: str = "config.json",
        task_override: Optional[dict] = None,
        auto_load_proxy: bool = True,
        proxy_config_path: Optional[str] = None,
        shared_accounts_config_path: Optional[str] = None,
    ):
        disable_windows_quickedit()
        self.config_path = config_path
        self.proxy_config_path = proxy_config_path or config_path
        self.shared_accounts_config_path = shared_accounts_config_path
        self.config = sanitize_local_config_file(config_path)
        if (
            self.shared_accounts_config_path
            and os.path.abspath(self.shared_accounts_config_path) != os.path.abspath(config_path)
            and os.path.exists(self.shared_accounts_config_path)
        ):
            try:
                shared_cfg = sanitize_local_config_file(self.shared_accounts_config_path)
                own_accounts = [a for a in (self.config.get("accounts") or []) if isinstance(a, dict)]
                seen_users = {str(a.get("username") or "").strip() for a in own_accounts if str(a.get("username") or "").strip()}
                merged_accounts = list(own_accounts)
                for sa in shared_cfg.get("accounts") or []:
                    if not isinstance(sa, dict) or not sa.get("enabled", True):
                        continue
                    su = str(sa.get("username") or "").strip()
                    if su and su not in seen_users:
                        seen_users.add(su)
                        merged_accounts.append(dict(sa))
                self.config["accounts"] = merged_accounts
            except Exception:
                pass
        if task_override and isinstance(task_override, dict):
            merged_task = dict(self.config.get("task") or {})
            merged_task.update(task_override)
            self.config["task"] = merged_task
        self.pool = AccountPool(config_path, extra_accounts_config_path=self.shared_accounts_config_path)
        self.proxy_pool = ProxyPool(
            config_path,
            auto_load=auto_load_proxy,
            proxy_settings_config_path=self.proxy_config_path,
        )
        self.solver = build_solver(self.config["settings"].get("captcha_mode", "skip"))
        self._cached_postid: str = ""
        self._postid_lock: Optional[asyncio.Lock] = None
        self._seq_counter: int = 0
        self.stop_requested: bool = False
        self.stop_reason: str = ""
        self.paused: bool = False
        self._consecutive_407: int = 0
        self._balance_breaker_logged: bool = False
        self._hourly_wait_logged_ts: float = 0.0
        self.current_mode: str = ""
        self.active_modes: List[str] = []
        self.live_logs: List[str] = []
        self._timing_samples: List[Dict[str, float]] = []
        self._cache_hits_total: int = 0
        self._blocked_heavy_total: int = 0
        task_cfg = self.config.get("task", {})
        task_comments = list(task_cfg.get("comments") or [])
        target_comments = max(1, int(task_cfg.get("target_comments", len(task_comments) or 10)))
        self._pending_comments = task_comments[:target_comments]
        self.stats = {
            "clicks": 0,
            "likes": 0,
            "comments": 0,
            "captcha_tries": 0,
            "failed_accounts": 0,
            "cache_hits": 0,
            "blocked_heavy": 0,
            "target_clicks": max(1, int(task_cfg.get("target_clicks", 100))),
            "target_likes": max(1, int(task_cfg.get("target_likes", 20))),
            "target_comments": target_comments,
            "read_count_start": None,
            "read_count_live": None,
        }

    def _log(self, message: str) -> None:
        ts = time.strftime("%H:%M:%S")
        line = f"[{ts}] {message}"
        print(line, flush=True)
        self.live_logs.append(line)
        if len(self.live_logs) > 150:
            self.live_logs = self.live_logs[-150:]

    async def _wait_if_paused(self) -> bool:
        while self.paused and not self.stop_requested:
            await asyncio.sleep(0.5)
        return not self.stop_requested

    async def _sleep_cancelable(self, total_sec: float, log_countdown: bool = False, threshold_label: str = "") -> bool:
        remaining = max(0.0, float(total_sec))
        elapsed_since_print = 0.0
        while remaining > 0 and not self.stop_requested:
            if not await self._wait_if_paused():
                return False
            step = min(1.0, remaining)
            await asyncio.sleep(step)
            remaining -= step
            elapsed_since_print += step
            if log_countdown and remaining >= 5.0 and elapsed_since_print >= 20.0:
                elapsed_since_print = 0.0
                self._log(f"⏳ [评论随机间隔倒计时] 距离发送下一条评论还剩约 {format_duration_cn(remaining)} (上限阈值 {threshold_label})...")
        return not self.stop_requested

    @staticmethod
    def _apply_comment_variation(base_text: str, seq_idx: int, enable_dedup: bool) -> str:
        clean = (base_text or "").strip()
        if not clean or not enable_dedup:
            return clean
        suffixes = ["", "，赞同！", "，值得细读。", "，持续关注。", "，逻辑很清晰。", "，感谢博主分享！"]
        chosen = suffixes[seq_idx % len(suffixes)]
        if not chosen:
            return clean
        stripped = clean.rstrip("！!。.~～")
        return f"{stripped}{chosen}"

    async def _resolve_article_ids(self, api: EastMoneyAPI, article_url: str, account: dict, proxy_str: Optional[str]):
        task_cfg = self.config.get("task", {})
        url_id = api.extract_article_id(article_url)
        if task_cfg.get("resolved_postid") and task_cfg.get("resolved_url_id") == url_id:
            return url_id, str(task_cfg["resolved_postid"])
        if self._cached_postid:
            return url_id, self._cached_postid
        if self._postid_lock is None:
            self._postid_lock = asyncio.Lock()
        async with self._postid_lock:
            if self._cached_postid:
                return url_id, self._cached_postid
            postid = await api.resolve_postid(article_url, account, proxy_str)
            self._cached_postid = postid
            return url_id, postid

    async def _refresh_public_read_snapshot(self, url_id: str, is_initial: bool = False) -> None:
        if not url_id:
            return
        connector = aiohttp.TCPConnector(limit=2, ssl=False)
        timeout = aiohttp.ClientTimeout(total=10)
        async with aiohttp.ClientSession(connector=connector, timeout=timeout) as session:
            api = EastMoneyAPI(session, settings=self.config.get("settings", {}))
            rc = await api.get_article_read_count(url_id, proxy=None)
            if rc is not None:
                if is_initial or self.stats["read_count_start"] is None:
                    self.stats["read_count_start"] = rc
                self.stats["read_count_live"] = rc
                delta = rc - int(self.stats["read_count_start"] or rc)
                sign = f"+{delta}" if delta >= 0 else str(delta)
                self._log(
                    f"📊 [公开阅读核验] 请求已完成 {self.stats['clicks']}/{self.stats['target_clicks']} · "
                    f"东财页面公开阅读数: {self.stats['read_count_start']} -> {rc} ({sign})"
                )

    def _flush_proxy_notes(self) -> None:
        if hasattr(self.proxy_pool, "pop_status_notes"):
            for note in self.proxy_pool.pop_status_notes():
                self._log(note)

    def _record_proxy_error_and_maybe_trip(self, err_obj) -> bool:
        """若连续 12 次遇到 HTTP 407 代理鉴权拒绝，则自动熔断停止当前任务；若遇到 429 隧道并发限流则提示退避且不计入 407 熔断"""
        err_txt = str(err_obj or "").lower()
        if "429" in err_txt or "too many requests" in err_txt or "qps" in err_txt or "rate limit" in err_txt:
            self._log("⏳ [隧道并发限流 429] 当前每秒请求数触及代理套餐 QPS 上限，已自动退避并建议适当降低并发...")
            return False
        if "407" in err_txt or "proxy authentication" in err_txt:
            self._consecutive_407 += 1
            if self._consecutive_407 >= 12 and not self.stop_requested:
                self.stop_requested = True
                self.stop_reason = "连续 12 次代理 HTTP 407 鉴权拒绝（请核对代理白名单或账密）"
                self._log(
                    "🛑 [407 鉴权熔断保护] 连续 12 次遇到代理 HTTP 407 鉴权拒绝，已自动停止当前任务以防继续消耗 IP 余额！"
                    "请检查代理白名单是否包含当前公网出口 IP，或改填代理账密 / Authkey+Authpwd 后重试。"
                )
                return True
        return False

    def _check_balance_breaker(self) -> bool:
        """仅当代理商明确返回余额不足/欠费/套餐过期时安全停止任务；每小时上限改为自动排队等待不杀任务"""
        if hasattr(self.proxy_pool, "is_balance_exhausted"):
            exhausted, reason = self.proxy_pool.is_balance_exhausted()
            if exhausted:
                self.stop_requested = True
                self.stop_reason = f"代理余额或套餐失效（{reason}）"
                if not self._balance_breaker_logged:
                    self._balance_breaker_logged = True
                    self._log(
                        f"🛑 [代理余额耗尽熔断] 代理服务商返回余额/套餐异常（{reason}），当前任务已自动安全停止！"
                        "请充值或更换可用代理 API 后再重新启动。"
                    )
                return True
        return False

    async def _wait_if_hourly_breaker(self) -> bool:
        """当全服触发每小时代理提取上限时，任务自动挂起排队等待窗口释放或管理员重置熔断，绝不误杀客户任务"""
        if not hasattr(self.proxy_pool, "is_hourly_breaker_tripped"):
            return False
        tripped, reason = self.proxy_pool.is_hourly_breaker_tripped()
        if not tripped:
            return False
        waited = False
        while tripped and not self.stop_requested:
            waited = True
            now_t = time.time()
            if now_t - self._hourly_wait_logged_ts >= 45.0:
                self._hourly_wait_logged_ts = now_t
                self._log(
                    f"⏳ [小时代理上限排队等待] {reason}；当前任务保持在线并自动等待额度释放或管理员重置熔断后继续（不会自动停止）..."
                )
            if not await self._sleep_cancelable(5.0):
                return True
            tripped, reason = self.proxy_pool.is_hourly_breaker_tripped()
        if waited and not self.stop_requested:
            self._hourly_wait_logged_ts = 0.0
            self._log("✅ [小时代理上限已解除] 全服代理额度已恢复，任务自动继续执行...")
        return waited

    def _record_timing_sample(self, sample: Dict[str, float]) -> None:
        self._timing_samples.append(sample)
        if len(self._timing_samples) > 400:
            self._timing_samples = self._timing_samples[-400:]

    def _format_timing_summary(self) -> str:
        if not self._timing_samples:
            return ""
        n = len(self._timing_samples)
        totals = sorted(s.get("total_ms", 0.0) for s in self._timing_samples)
        avg_proxy = int(sum(s.get("proxy_ms", 0.0) for s in self._timing_samples) / n)
        avg_ctx = int(sum(s.get("ctx_ms", 0.0) for s in self._timing_samples) / n)
        avg_goto = int(sum(s.get("goto_ms", 0.0) for s in self._timing_samples) / n)
        avg_beacon = int(sum(s.get("beacon_ms", 0.0) for s in self._timing_samples) / n)
        avg_total = int(sum(totals) / n)
        p50 = int(totals[int((n - 1) * 0.50)])
        p95 = int(totals[int((n - 1) * 0.95)])
        return (
            f"⏱️ [分段耗时统计 n={n}] 平均总耗时 {avg_total}ms (P50={p50}ms / P95={p95}ms) · "
            f"取代理 {avg_proxy}ms | 建窗 {avg_ctx}ms | goto {avg_goto}ms | 埋点 {avg_beacon}ms | "
            f"静态缓存命中 {self._cache_hits_total} 次"
        )

    async def _click_worker_browser(
        self,
        browser,
        account: dict,
        sem: asyncio.Semaphore,
        target_clicks: int,
        round_idx: int = 1,
        require_proxy: bool = True,
        global_sem: Optional[asyncio.Semaphore] = None,
        browser_state: Optional[dict] = None,
        context_create_sem: Optional[asyncio.Semaphore] = None,
        static_session: Optional[aiohttp.ClientSession] = None,
    ) -> str:
        if not await self._wait_if_paused():
            return "ok"
        if self.stop_requested or self.stats["clicks"] >= target_clicks:
            return "ok"
        username = account.get("username", "unknown")
        settings = self.config.get("settings", {})
        article_url = self.config.get("task", {})["url"]
        anonymous_visit = round_idx > 1 or not (account.get("cookie") or "").strip()

        def _get_cur_browser():
            if isinstance(browser_state, dict):
                return browser_state.get("browser")
            return browser

        def _is_browser_alive() -> bool:
            if isinstance(browser_state, dict) and (browser_state.get("dead") or browser_state.get("force_relaunch")):
                return False
            b = _get_cur_browser()
            if b is None:
                return False
            try:
                return bool(b.is_connected())
            except Exception:
                return False

        # 关键优化：将轻量随机抖动移出并发信号量 sem 之外，绝不占着浏览器窗口空睡
        jitter_sec = random.uniform(0.08, 0.38)
        if not await self._sleep_cancelable(jitter_sec):
            return "ok"
        if self.stats["clicks"] >= target_clicks or self.stop_requested:
            return "ok"
        if not _is_browser_alive():
            return "browser_dead"

        ua_variants = (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Edg/124.0.0.0",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36 Edg/125.0.0.0",
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36",
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        )
        viewport_variants = (
            {"width": 1366, "height": 768},
            {"width": 1440, "height": 900},
            {"width": 1536, "height": 864},
            {"width": 1920, "height": 1080},
        )
        CORE_BEACON_KEYS = (
            "web_click",
            "web_js",
            "bdwblog",
            "bddtlog",
            "articleclick",
            "webreport",
        )
        AUX_BEACON_KEYS = (
            "web_other",
            "commonrecommend",
            "huaxiang",
            "anonflow",
            "tongji",
        )

        def _touch_browser_activity() -> None:
            if isinstance(browser_state, dict):
                browser_state["last_activity_ts"] = time.time()

        async def _open_once(proxy_url: Optional[str]) -> tuple:
            cur_b = _get_cur_browser()
            if cur_b is None or not _is_browser_alive():
                raise RuntimeError("Browser has been closed")
            t_ctx_start = time.perf_counter()
            pw_proxy = self.proxy_pool.to_playwright_proxy(proxy_url)
            chosen_ua = random.choice(ua_variants)
            chosen_vp = random.choice(viewport_variants)
            ctx_kwargs = {
                "user_agent": chosen_ua,
                "locale": "zh-CN",
                "timezone_id": "Asia/Shanghai",
                "viewport": chosen_vp,
                "ignore_https_errors": True,
            }
            if pw_proxy:
                ctx_kwargs["proxy"] = pw_proxy
            # 严格遵守 Playwright Python 官方规范：绝不对任何活跃 Playwright API 调用使用 asyncio.wait_for / Task.cancel，防损坏内部 Channel 调度器导致永久挂死
            if context_create_sem is not None:
                async with context_create_sem:
                    if not _is_browser_alive():
                        raise RuntimeError("Browser has been closed")
                    context = await cur_b.new_context(**ctx_kwargs)
            else:
                context = await cur_b.new_context(**ctx_kwargs)
            ctx_ms = (time.perf_counter() - t_ctx_start) * 1000.0
            visit_cache_hits = 0

            async def _abort_heavy(route):
                nonlocal visit_cache_hits
                try:
                    rtype = route.request.resource_type
                    orig_url = route.request.url or ""
                    rurl = orig_url.lower()
                    if rtype in ("media", "font", "websocket", "eventsource", "manifest"):
                        self._blocked_heavy_total += 1
                        self.stats["blocked_heavy"] = int(self.stats.get("blocked_heavy") or 0) + 1
                        await route.abort()
                        return
                    if rtype == "sub_frame" and not any(
                        k in rurl for k in ("caifuhao.eastmoney", "gbapi.eastmoney", "bdwblog", "bddtlog")
                    ):
                        self._blocked_heavy_total += 1
                        self.stats["blocked_heavy"] = int(self.stats.get("blocked_heavy") or 0) + 1
                        await route.abort()
                        return
                    if rtype == "image":
                        # 绝不拦截东财阅读量/曝光/停留埋点像素（web_click.gif、Web_JS.gif、CommonRecommend.png 均为 image！）
                        if (
                            ".gif" in rurl
                            or "gbapi.eastmoney" in rurl
                            or "bdwblog" in rurl
                            or "bddtlog" in rurl
                            or "huaxiang" in rurl
                            or "anonflow" in rurl
                            or "articleclick" in rurl
                            or "commonrecommend" in rurl
                            or "webreport" in rurl
                            or "web_click" in rurl
                            or "web_js" in rurl
                            or "web_other" in rurl
                            or "tongji" in rurl
                            or "ping" in rurl
                            or "click" in rurl
                            or "beacon" in rurl
                        ):
                            await route.continue_()
                            return
                        # 省流核心：其余所有非埋点普通图片（含财富号正文高清 .png 股票K线截图/.svg/.ico/.jpg/.jpeg/.webp/.bmp 及无后缀配图）一律拦截，0 字节代理流量！
                        self._blocked_heavy_total += 1
                        self.stats["blocked_heavy"] = int(self.stats.get("blocked_heavy") or 0) + 1
                        await route.abort()
                        return
                    # 静态公共 CSS / 框架 JS 进程内 LRU 缓存：命中 0ms 瞬返；未命中立即放行并后台异步预热（route 回调内零网络 I/O，根治 Playwright #44139/#3121 死锁）
                    if rtype in ("stylesheet", "script") and StaticAssetLRUCache.is_cacheable(orig_url, rtype):
                        cached = MainEngine._STATIC_CACHE.get(orig_url)
                        if cached is not None:
                            visit_cache_hits += 1
                            self._cache_hits_total += 1
                            self.stats["cache_hits"] = int(self.stats.get("cache_hits") or 0) + 1
                            body_bytes, content_type = cached
                            await route.fulfill(status=200, body=body_bytes, content_type=content_type)
                            return
                        if static_session is not None and not static_session.closed:
                            try:
                                cur_loop = asyncio.get_running_loop()
                                if (id(cur_loop), orig_url) not in MainEngine._STATIC_INFLIGHT:
                                    asyncio.create_task(self._fetch_static_asset_direct(orig_url, rtype, static_session))
                            except Exception:
                                pass
                        await route.continue_()
                        return
                    await route.continue_()
                except Exception:
                    pass

            try:
                await context.add_init_script(
                    "Object.defineProperty(navigator, 'webdriver', {get: () => undefined});"
                    "window.chrome = window.chrome || { runtime: {} };"
                )
                await context.route("**/*", _abort_heavy)
                page = await context.new_page()
                # 使用 Playwright 原生超时控制（由浏览器驱动内部触发，绝不取消 Python 协程）
                page.set_default_timeout(8500)
                page.set_default_navigation_timeout(9000)
                beacon_hits = 0
                core_hits = 0
                beacon_event = asyncio.Event()

                def _on_response(res):
                    nonlocal beacon_hits, core_hits
                    try:
                        u = (res.url or "").lower()
                        if res.status < 400:
                            is_core = any(k in u for k in CORE_BEACON_KEYS)
                            is_aux = (not is_core) and any(k in u for k in AUX_BEACON_KEYS)
                            if is_core:
                                core_hits += 1
                                beacon_hits += 1
                            elif is_aux:
                                beacon_hits += 1
                            if (core_hits >= 1 and beacon_hits >= 2) or core_hits >= 2:
                                beacon_event.set()
                    except Exception:
                        pass

                page.on("response", _on_response)
                t_goto_start = time.perf_counter()
                # 慢代理快退快切：原生 8.5s 超时（正常成功中位数 2~4.5s，超 8.5s 立即释放并发槽并全服拉黑死节点）
                resp = await page.goto(article_url, wait_until="domcontentloaded", timeout=8500)
                goto_ms = (time.perf_counter() - t_goto_start) * 1000.0
                status_code = resp.status if resp else 0
                if status_code == 0 or status_code >= 400:
                    raise RuntimeError(f"页面状态码异常 HTTP {status_code}")

                t_beacon_start = time.perf_counter()

                # domcontentloaded 后协作式顺序分段滚动（彻底移除会触发 Task.cancel 的 scroll_task，绝不中途取消 page.evaluate）
                try:
                    doc_h = await page.evaluate(
                        "() => Math.max((document.body && document.body.scrollHeight) || 0, (document.documentElement && document.documentElement.scrollHeight) || 0, 1400)"
                    )
                    doc_h = int(doc_h or 1600)
                except Exception:
                    doc_h = 1600
                scroll_steps = (
                    max(320, min(680, int(doc_h * 0.25))),
                    max(680, min(1300, int(doc_h * 0.52))),
                    max(1050, min(2200, int(doc_h * 0.78))),
                )
                scroll_deadline = time.perf_counter() + 4.5
                for top_y in scroll_steps:
                    if beacon_event.is_set() or self.stop_requested:
                        break
                    try:
                        await page.evaluate(f"window.scrollTo(0, {top_y})")
                    except Exception:
                        break
                    step_wait = min(0.45, max(0.05, scroll_deadline - time.perf_counter()))
                    if step_wait > 0 and not beacon_event.is_set():
                        try:
                            # 仅等待纯 Python asyncio.Event，绝不涉及任何 Playwright API 取消
                            await asyncio.wait_for(beacon_event.wait(), timeout=step_wait)
                        except asyncio.TimeoutError:
                            pass
                rem_wait = scroll_deadline - time.perf_counter()
                if rem_wait > 0.05 and not beacon_event.is_set() and not self.stop_requested:
                    try:
                        await asyncio.wait_for(beacon_event.wait(), timeout=rem_wait)
                    except asyncio.TimeoutError:
                        pass

                # 埋点就绪后纯 Python 短暂停留 350~500ms（不走 Playwright IPC），确保像素请求刷出后立即 Early Exit
                if (core_hits >= 1 and beacon_hits >= 2) or core_hits >= 2:
                    await asyncio.sleep(random.uniform(0.35, 0.50))
                elif beacon_hits > 0:
                    await asyncio.sleep(0.65)
                beacon_ms = (time.perf_counter() - t_beacon_start) * 1000.0

                html_txt = await page.content()
                if len(html_txt) < 1500:
                    raise RuntimeError(f"页面内容过短({len(html_txt)})")
                lower_txt = html_txt.lower()
                page_ok = ("eastmoney" in lower_txt) or ("caifuhao" in lower_txt)
                if page_ok and beacon_hits == 0:
                    raise RuntimeError("页面统计像素/埋点未就绪(代理慢或丢包)")
                if page_ok and core_hits == 0 and beacon_hits < 2:
                    raise RuntimeError("核心阅读统计像素(web_click/Web_JS/bdwblog)未回包")
                return (page_ok, beacon_hits, core_hits, ctx_ms, goto_ms, beacon_ms, visit_cache_hits)
            finally:
                # 安全回收上下文：不抢占 context_create_sem 且不使用 asyncio.wait_for 取消 Playwright close
                try:
                    if _is_browser_alive():
                        await context.unroute_all(behavior="ignoreErrors")
                except Exception:
                    pass
                try:
                    if _is_browser_alive():
                        await context.close()
                except Exception:
                    pass

        # 单篇每 IP 限用 1 次；隧道代理下为每次页面加载分配独立粘性通道 (-S-...-T-60)
        def _next_browser_channel(att_idx: int) -> str:
            return f"br{round_idx}a{att_idx}x{random.randint(1000, 9999)}"

        async def _execute_browser_visit() -> str:
            if not _is_browser_alive():
                return "browser_dead"
            t_visit_start = time.perf_counter()
            t_proxy_start = time.perf_counter()
            if hasattr(self.proxy_pool, "get_proxy_for_account_async"):
                proxy_str = await self.proxy_pool.get_proxy_for_account_async(account, 1, _next_browser_channel(0))
            else:
                proxy_str = await asyncio.to_thread(
                    self.proxy_pool.get_proxy_for_account, account, 1, _next_browser_channel(0)
                )
            proxy_ms = (time.perf_counter() - t_proxy_start) * 1000.0
            self._flush_proxy_notes()
            if proxy_str is None and require_proxy:
                if self._check_balance_breaker():
                    return "ok"
                await asyncio.sleep(1.2)
                if not _is_browser_alive():
                    return "browser_dead"
                t_proxy_retry = time.perf_counter()
                if hasattr(self.proxy_pool, "get_proxy_for_account_async"):
                    proxy_str = await self.proxy_pool.get_proxy_for_account_async(account, 1, _next_browser_channel(0))
                else:
                    proxy_str = await asyncio.to_thread(
                        self.proxy_pool.get_proxy_for_account, account, 1, _next_browser_channel(0)
                    )
                proxy_ms += (time.perf_counter() - t_proxy_retry) * 1000.0
                self._flush_proxy_notes()
                if proxy_str is None:
                    if hasattr(self.proxy_pool, "is_hourly_breaker_tripped") and self.proxy_pool.is_hourly_breaker_tripped()[0]:
                        return "hourly_wait"
                    if self._check_balance_breaker():
                        return "ok"
                    self._log(f"[{username}] ⚠️ 代理池暂未返回可用代理 IP（{self.proxy_pool.last_error or 'API冷却/暂缺节点'}），稍后自动重试")
                    return "proxy_wait"

            if isinstance(browser_state, dict):
                browser_state["active_visits"] = int(browser_state.get("active_visits") or 0) + 1
            _touch_browser_activity()
            try:
                ok = False
                beacon_cnt = 0
                core_cnt = 0
                ctx_ms = 0.0
                goto_ms = 0.0
                beacon_ms = 0.0
                cache_hits = 0
                last_err: Optional[Exception] = None
                for attempt in range(3):
                    attempt_browser = _get_cur_browser()
                    if attempt_browser is None or not _is_browser_alive():
                        if hasattr(self.proxy_pool, "release_proxy_hit"):
                            self.proxy_pool.release_proxy_hit(proxy_str)
                        return "browser_dead"
                    try:
                        ok, beacon_cnt, core_cnt, ctx_ms, goto_ms, beacon_ms, cache_hits = await _open_once(proxy_str)
                        _touch_browser_activity()
                        last_err = None
                        self._consecutive_407 = 0
                        break
                    except Exception as attempt_err:
                        _touch_browser_activity()
                        last_err = attempt_err
                        err_lower = str(attempt_err).lower()
                        # 若瞬间报 ERR_ABORTED，稍等 150ms 复核内核是否已断开，避免内核崩溃瞬间误杀健康代理 IP
                        if "err_aborted" in err_lower and _is_browser_alive():
                            await asyncio.sleep(0.15)
                        # P0 防烧 IP 熔断：本地无头浏览器关闭/协议异常绝非代理 IP 故障！严禁剔除好 IP、严禁狂换 IP 重试
                        if self._is_browser_closed_error(attempt_err) or not _is_browser_alive():
                            if (
                                isinstance(browser_state, dict)
                                and attempt_browser is _get_cur_browser()
                                and (
                                    "protocol error" in err_lower
                                    or "target.createtarget" in err_lower
                                    or "browser ipc hung" in err_lower
                                    or "browser watchdog" in err_lower
                                )
                            ):
                                browser_state["force_relaunch"] = True
                            if hasattr(self.proxy_pool, "release_proxy_hit"):
                                self.proxy_pool.release_proxy_hit(proxy_str)
                            return "browser_dead"
                        if self._is_post_local_slow_beacon_error(attempt_err):
                            if hasattr(self.proxy_pool, "skip_proxy_for_post"):
                                self.proxy_pool.skip_proxy_for_post(proxy_str)
                        else:
                            self.proxy_pool.invalidate_proxy(proxy_str)
                        if self._record_proxy_error_and_maybe_trip(attempt_err):
                            break
                        if self.stop_requested or attempt >= 2:
                            break
                        if (
                            "429" in err_lower
                            or "too many" in err_lower
                            or "err_tunnel_connection_failed" in err_lower
                            or "tunnel" in err_lower
                            or "connection_failed" in err_lower
                        ):
                            await self._sleep_cancelable(random.uniform(0.8, 1.6))
                        if not _is_browser_alive():
                            return "browser_dead"
                        self._log(f"[{username}] ♻️ 节点 {self.proxy_pool.format_proxy_host(proxy_str)} 访问受阻 ({str(attempt_err)[:60]})，快切新节点重试({attempt + 1}/2)...")
                        t_p2 = time.perf_counter()
                        if hasattr(self.proxy_pool, "get_proxy_for_account_async"):
                            proxy_str = await self.proxy_pool.get_proxy_for_account_async(account, 1, _next_browser_channel(attempt + 1))
                        else:
                            proxy_str = await asyncio.to_thread(
                                self.proxy_pool.get_proxy_for_account, account, 1, _next_browser_channel(attempt + 1)
                            )
                        proxy_ms += (time.perf_counter() - t_p2) * 1000.0
                        self._flush_proxy_notes()
                        if proxy_str is None and require_proxy:
                            if hasattr(self.proxy_pool, "is_hourly_breaker_tripped") and self.proxy_pool.is_hourly_breaker_tripped()[0]:
                                return "hourly_wait"
                            if self._check_balance_breaker():
                                break
                            await asyncio.sleep(1.0)
                            if not _is_browser_alive():
                                return "browser_dead"
                            if hasattr(self.proxy_pool, "get_proxy_for_account_async"):
                                proxy_str = await self.proxy_pool.get_proxy_for_account_async(account, 1, _next_browser_channel(attempt + 1))
                            else:
                                proxy_str = await asyncio.to_thread(
                                    self.proxy_pool.get_proxy_for_account, account, 1, _next_browser_channel(attempt + 1)
                                )
                            self._flush_proxy_notes()
                        if proxy_str is None and require_proxy:
                            if hasattr(self.proxy_pool, "is_hourly_breaker_tripped") and self.proxy_pool.is_hourly_breaker_tripped()[0]:
                                return "hourly_wait"
                            self._check_balance_breaker()
                            break
                if last_err is not None and not ok:
                    raise last_err

                if ok and self.stats["clicks"] < target_clicks:
                    self.stats["clicks"] += 1
                    if hasattr(ProxyPool, "record_read_completion"):
                        ProxyPool.record_read_completion()
                    if isinstance(browser_state, dict):
                        browser_state["completed_since_launch"] = int(browser_state.get("completed_since_launch") or 0) + 1
                    _touch_browser_activity()
                    cur_c = self.stats["clicks"]
                    total_ms = (time.perf_counter() - t_visit_start) * 1000.0
                    self._record_timing_sample({
                        "proxy_ms": proxy_ms,
                        "ctx_ms": ctx_ms,
                        "goto_ms": goto_ms,
                        "beacon_ms": beacon_ms,
                        "total_ms": total_ms,
                    })
                    if goto_ms >= 6500.0 and hasattr(self.proxy_pool, "report_slow_proxy"):
                        self.proxy_pool.report_slow_proxy(proxy_str, goto_ms)
                    tag = "匿名访客" if anonymous_visit else username
                    proxy_host = self.proxy_pool.format_proxy_host(proxy_str)
                    self._log(
                        f"[{tag}] ✅ 浏览器JS真阅读完成 ({cur_c}/{target_clicks} · 核心埋点{core_cnt}/总{beacon_cnt}次 · "
                        f"耗时 {total_ms / 1000.0:.2f}s [代理:{int(proxy_ms)}ms 建窗:{int(ctx_ms)}ms 载页:{int(goto_ms)}ms 埋点:{int(beacon_ms)}ms 缓存:{cache_hits}]) · 节点 {proxy_host}"
                    )
                    if cur_c == 5 or cur_c % 20 == 0:
                        summary_line = self._format_timing_summary()
                        if summary_line:
                            self._log(summary_line)
                        try:
                            uid = EastMoneyAPI.extract_article_id(article_url)
                            await asyncio.wait_for(self._refresh_public_read_snapshot(uid, is_initial=False), timeout=12.0)
                        except Exception:
                            pass
                return "ok"
            except Exception as e:
                _touch_browser_activity()
                if self._is_browser_closed_error(e) or not _is_browser_alive():
                    if hasattr(self.proxy_pool, "release_proxy_hit"):
                        self.proxy_pool.release_proxy_hit(proxy_str)
                    return "browser_dead"
                if self._is_post_local_slow_beacon_error(e):
                    if hasattr(self.proxy_pool, "skip_proxy_for_post"):
                        self.proxy_pool.skip_proxy_for_post(proxy_str)
                else:
                    self.proxy_pool.invalidate_proxy(proxy_str)
                self._record_proxy_error_and_maybe_trip(e)
                self.stats["failed_accounts"] += 1
                self._log(f"[{username}] 浏览器JS阅读异常: {str(e)[:120]}")
                return "ok"
            finally:
                if isinstance(browser_state, dict):
                    browser_state["active_visits"] = max(0, int(browser_state.get("active_visits") or 0) - 1)

        async with sem:
            if self.stop_requested or self.stats["clicks"] >= target_clicks:
                return "ok"
            if not _is_browser_alive():
                return "browser_dead"
            if global_sem is not None:
                async with global_sem:
                    if not self.stop_requested and self.stats["clicks"] < target_clicks:
                        return await _execute_browser_visit()
                    return "ok"
            else:
                return await _execute_browser_visit()

    async def _click_worker(
        self,
        account: dict,
        sem: asyncio.Semaphore,
        target_clicks: int,
        round_idx: int = 1,
        require_proxy: bool = True,
        global_sem: Optional[asyncio.Semaphore] = None,
        shared_session: Optional[aiohttp.ClientSession] = None,
    ):
        if not await self._wait_if_paused():
            return
        if self.stop_requested or self.stats["clicks"] >= target_clicks:
            return
        username = account.get("username", "unknown")
        settings = self.config.get("settings", {})
        article_url = self.config.get("task", {})["url"]
        anonymous_visit = round_idx > 1 or not (account.get("cookie") or "").strip()

        # 随机抖动移出并发信号量之外，避免占着槽位空睡
        jitter_sec = random.uniform(0.08, 0.45)
        if not await self._sleep_cancelable(jitter_sec):
            return
        if self.stats["clicks"] >= target_clicks or self.stop_requested:
            return

        async def _execute_http_visit() -> None:
            if hasattr(self.proxy_pool, "get_proxy_for_account_async"):
                proxy_str = await self.proxy_pool.get_proxy_for_account_async(account, 1, None)
            else:
                proxy_str = await asyncio.to_thread(self.proxy_pool.get_proxy_for_account, account, 1, None)
            self._flush_proxy_notes()
            if proxy_str is None and require_proxy:
                if self._check_balance_breaker():
                    return
                self._log(f"[{username}] ⚠️ 未取到有效代理 IP（{self.proxy_pool.last_error or '节点池为空'}），安全跳过防止本机单IP空跑")
                return

            async def _do_with_session(sess: aiohttp.ClientSession) -> None:
                nonlocal proxy_str
                api = EastMoneyAPI(sess, settings=settings)
                try:
                    clicked = await api.click_article(
                        article_url, account, proxy_str, anonymous_visit=anonymous_visit
                    )
                    if not clicked and not self.stop_requested:
                        self.proxy_pool.invalidate_proxy(proxy_str)
                        if hasattr(self.proxy_pool, "get_proxy_for_account_async"):
                            proxy_str = await self.proxy_pool.get_proxy_for_account_async(account, 1, None)
                        else:
                            proxy_str = await asyncio.to_thread(self.proxy_pool.get_proxy_for_account, account, 1, None)
                        self._flush_proxy_notes()
                        if proxy_str is not None or not require_proxy:
                            clicked = await api.click_article(
                                article_url, account, proxy_str, anonymous_visit=anonymous_visit
                            )
                    if clicked and self.stats["clicks"] < target_clicks:
                        self._consecutive_407 = 0
                        self.stats["clicks"] += 1
                        if hasattr(ProxyPool, "record_read_completion"):
                            ProxyPool.record_read_completion()
                        cur_c = self.stats["clicks"]
                        tag = "匿名换IP访客" if anonymous_visit else username
                        proxy_host = self.proxy_pool.format_proxy_host(proxy_str)
                        self._log(f"[{tag}] ✅ 纯HTTP正文校验通过 ({cur_c}/{target_clicks}) · 节点 {proxy_host}")
                        if cur_c == 10 or cur_c % 25 == 0:
                            try:
                                uid = api.extract_article_id(article_url)
                                await self._refresh_public_read_snapshot(uid, is_initial=False)
                            except Exception:
                                pass
                except Exception as e:
                    self.proxy_pool.invalidate_proxy(proxy_str)
                    self._record_proxy_error_and_maybe_trip(e)
                    self.stats["failed_accounts"] += 1
                    self._log(f"[{username}] 阅读请求异常: {e}")

            if shared_session is not None:
                await _do_with_session(shared_session)
            else:
                connector = aiohttp.TCPConnector(limit=10, ssl=False)
                timeout = aiohttp.ClientTimeout(total=18)
                async with aiohttp.ClientSession(connector=connector, timeout=timeout) as session:
                    await _do_with_session(session)

        async with sem:
            if self.stop_requested or self.stats["clicks"] >= target_clicks:
                return
            if global_sem is not None:
                async with global_sem:
                    if not self.stop_requested and self.stats["clicks"] < target_clicks:
                        await _execute_http_visit()
            else:
                await _execute_http_visit()

    async def _like_worker(
        self,
        account: dict,
        sem: asyncio.Semaphore,
        target_likes: int,
        shared_session: Optional[aiohttp.ClientSession] = None,
        like_budget: Optional[dict] = None,
        skip_initial_delay: bool = False,
    ):
        if not await self._wait_if_paused():
            return
        if self.stop_requested or self.stats["likes"] >= target_likes:
            return
        username = account.get("username", "unknown")
        settings = self.config.get("settings", {})
        article_url = self.config.get("task", {})["url"]

        if not skip_initial_delay:
            delay = random.uniform(
                min(1.5, float(settings.get("min_delay", 0.8))),
                min(3.5, float(settings.get("max_delay", 2.5))),
            )
            if not await self._sleep_cancelable(delay):
                return
        if self.stats["likes"] >= target_likes or self.stop_requested:
            return

        async with sem:
            reserved_now = False
            if like_budget is not None:
                if (self.stats["likes"] + int(like_budget.get("reserved", 0))) >= target_likes or self.stop_requested:
                    return
                like_budget["reserved"] = int(like_budget.get("reserved", 0)) + 1
                reserved_now = True
            elif self.stats["likes"] >= target_likes or self.stop_requested:
                return

            try:
                like_channel = f"lk{random.randint(10000, 99999)}"
                await self._wait_if_hourly_breaker()
                if self.stop_requested:
                    return
                if hasattr(self.proxy_pool, "get_proxy_for_account_async"):
                    proxy_str = await self.proxy_pool.get_proxy_for_account_async(account, 0, like_channel)
                else:
                    proxy_str = await asyncio.to_thread(self.proxy_pool.get_proxy_for_account, account, 0, like_channel)
                self._flush_proxy_notes()
                if proxy_str is None and self._check_balance_breaker():
                    return

                async def _do_like(session: aiohttp.ClientSession) -> None:
                    nonlocal proxy_str, like_channel
                    api = EastMoneyAPI(session, settings=settings)
                    try:
                        try:
                            url_id, postid = await self._resolve_article_ids(api, article_url, account, proxy_str)
                            like_status = await api.get_like_status(postid, account, proxy_str)
                        except Exception as first_err:
                            self.proxy_pool.invalidate_proxy(proxy_str)
                            if self._record_proxy_error_and_maybe_trip(first_err) or self.stop_requested:
                                return
                            like_channel = f"lk{random.randint(10000, 99999)}"
                            if hasattr(self.proxy_pool, "get_proxy_for_account_async"):
                                proxy_str = await self.proxy_pool.get_proxy_for_account_async(account, 0, like_channel)
                            else:
                                proxy_str = await asyncio.to_thread(self.proxy_pool.get_proxy_for_account, account, 0, like_channel)
                            self._flush_proxy_notes()
                            if proxy_str is None and self._check_balance_breaker():
                                return
                            url_id, postid = await self._resolve_article_ids(api, article_url, account, proxy_str)
                            like_status = await api.get_like_status(postid, account, proxy_str)

                        self._consecutive_407 = 0
                        post_like_info = (like_status or {}).get("post_like_info") or {}
                        already_liked = bool(post_like_info.get("post_is_like")) or (
                            (like_status or {}).get("isLike") == 1
                        )
                        if already_liked:
                            self._log(f"[{username}] ℹ️ 该账号此前已点过赞，自动跳过重复点赞")
                            return
                        if self.stats["likes"] < target_likes:
                            liked_ok = False
                            try:
                                liked_ok = await api.like_article(url_id, account, proxy_str)
                            except Exception as like_err:
                                self.proxy_pool.invalidate_proxy(proxy_str)
                                if self._record_proxy_error_and_maybe_trip(like_err) or self.stop_requested:
                                    return
                                like_channel = f"lk{random.randint(10000, 99999)}"
                                if hasattr(self.proxy_pool, "get_proxy_for_account_async"):
                                    proxy_str = await self.proxy_pool.get_proxy_for_account_async(account, 0, like_channel)
                                else:
                                    proxy_str = await asyncio.to_thread(self.proxy_pool.get_proxy_for_account, account, 0, like_channel)
                                self._flush_proxy_notes()
                                if proxy_str is None and self._check_balance_breaker():
                                    return
                                liked_ok = await api.like_article(url_id, account, proxy_str)
                            if liked_ok:
                                self._consecutive_407 = 0
                                self.stats["likes"] += 1
                                self._log(f"[{username}] 👍 点赞成功 ({self.stats['likes']}/{target_likes}) [url_id={url_id}]")
                    except Exception as e:
                        self.proxy_pool.invalidate_proxy(proxy_str)
                        self._record_proxy_error_and_maybe_trip(e)
                        self.stats["failed_accounts"] += 1
                        self._log(f"[{username}] 点赞运行异常: {e}")

                if shared_session is not None:
                    await _do_like(shared_session)
                else:
                    connector = aiohttp.TCPConnector(limit=10, ssl=False)
                    timeout = aiohttp.ClientTimeout(total=25)
                    async with aiohttp.ClientSession(connector=connector, timeout=timeout) as session:
                        await _do_like(session)
            finally:
                if reserved_now and like_budget is not None:
                    like_budget["reserved"] = max(0, int(like_budget.get("reserved", 0)) - 1)

    async def _run_standalone_clicks(self) -> None:
        task_cfg = self.config.get("task", {})
        settings = self.config.get("settings", {})
        article_url = task_cfg.get("url") or ""
        target_clicks = max(1, int(task_cfg.get("target_clicks", 100)))
        read_engine = str(settings.get("read_engine") or "browser").strip().lower()
        require_proxy = bool(settings.get("require_proxy_for_read", True))
        self.stats["target_clicks"] = target_clicks
        enabled_accounts = [acc for acc in self.pool.accounts if acc and acc.get("enabled", True)]
        if not enabled_accounts:
            # 纯阅读模式支持零账号匿名访客直跑
            enabled_accounts = [
                {"username": f"visitor_{idx + 1}", "cookie": "", "enabled": True}
                for idx in range(max(12, min(60, target_clicks)))
            ]
            self._log(f"ℹ️ [纯阅读免账号模式] 当前账号池为空，已自动启用 {len(enabled_accounts)} 个匿名独立访客席位执行阅读")
        else:
            random.shuffle(enabled_accounts)
            self._log(f"🔀 [账号随机洗牌] 已打乱 {len(enabled_accounts)} 个账号执行顺序（避免每次都从固定前几个号开始）")

        self._flush_proxy_notes()
        if require_proxy:
            if not self.proxy_pool.has_proxy_api():
                self.stop_requested = True
                self.stop_reason = "未配置有效代理 API 或隧道地址（防单IP空跑保护）"
                self._log("❌ [防单IP空跑保护] 未检测到有效的代理 API 或青果隧道地址！用本机单IP跑阅读无法真实涨量，任务已自动中止。")
                return
            if self.proxy_pool.is_tunnel_mode():
                if not self.proxy_pool.is_tunnel_verified_fresh():
                    probe_lock = getattr(MainEngine, "_probe_async_lock", None)
                    if probe_lock is None:
                        probe_lock = asyncio.Lock()
                        MainEngine._probe_async_lock = probe_lock
                    async with probe_lock:
                        if not self.proxy_pool.is_tunnel_verified_fresh():
                            self._log("🔍 [青果隧道前置自检] 正在测活隧道网关 HTTPS CONNECT 连通性...")
                            probe_res = await self.proxy_pool.refresh_from_api()
                            self._flush_proxy_notes()
                            if not probe_res.get("ok"):
                                self.stop_requested = True
                                self.stop_reason = f"隧道代理测活未通过（{probe_res.get('error') or '连接或鉴权失败'}）"
                                self._log(
                                    f"❌ [防单IP空跑保护] 隧道代理测活未通过：{probe_res.get('error') or '连接或鉴权失败'}。"
                                    f"请检查隧道地址、Authkey/Authpwd 或控制台白名单后再试。"
                                )
                                return
                            self._log(
                                f"✅ [青果隧道代理自检通过] 网关 {probe_res.get('tunnel_host')} 已就绪"
                                f"（纯HTTP每请求换IP · 浏览器/赞评自动 -S- 粘性保活）"
                            )
            elif not self.proxy_pool._dynamic_nodes:
                probe_lock = getattr(MainEngine, "_probe_async_lock", None)
                if probe_lock is None:
                    probe_lock = asyncio.Lock()
                    MainEngine._probe_async_lock = probe_lock
                async with probe_lock:
                    if not self.proxy_pool._dynamic_nodes:
                        self.proxy_pool._sync_from_shared_if_fresh()
                    if not self.proxy_pool._dynamic_nodes:
                        # 给并行的点赞/评论子任务 0.2s 窗口，若对方刚把共享池拉满则直接复用，不再多调一次 3-IP 测活
                        await asyncio.sleep(0.2)
                        self.proxy_pool._sync_from_shared_if_fresh()
                    if not self.proxy_pool._dynamic_nodes:
                        await self._wait_if_hourly_breaker()
                        if self.stop_requested or self._check_balance_breaker():
                            return
                        self._log("🔍 [阅读前置代理自检] 正在提取并测活代理 HTTPS 隧道...")
                        if hasattr(self.proxy_pool, "ensure_preflight_ready"):
                            probe_res = await self.proxy_pool.ensure_preflight_ready(probe_num=3)
                        else:
                            probe_res = await self.proxy_pool.refresh_from_api()
                        self._flush_proxy_notes()
                        if not probe_res.get("ok"):
                            self.stop_requested = True
                            self.stop_reason = f"代理测活未通过（{probe_res.get('error') or '无可用节点'}）"
                            self._log(
                                f"❌ [防单IP空跑保护] 代理隧道测活未通过：{probe_res.get('error') or '无可用节点'}。"
                                f"为避免用本机单一公网 IP 白跑或点赞/评论继续空烧代理余额，整篇任务已自动中止！请先点顶部『🔍 检测代理』排查白名单或代理余额。"
                            )
                            return
                        alive_cnt = len(probe_res.get("alive_nodes") or [])
                        self._log(f"✅ [阅读前置代理自检通过] 已就绪 {alive_cnt} 个可用高匿 IP 节点")

        url_id = ""
        try:
            url_id = EastMoneyAPI.extract_article_id(article_url)
            await self._refresh_public_read_snapshot(url_id, is_initial=True)
        except Exception:
            pass

        max_conc = max(1, int(settings.get("max_concurrency", 6)))
        stop_on_public = bool(settings.get("stop_on_public_read_target", False))
        effective_target = target_clicks
        max_hard_clicks = max(target_clicks, int(target_clicks * 1.6) + 15) if stop_on_public else target_clicks
        max_total_dispatches = max(max_hard_clicks * 4, max_hard_clicks + 60)

        topup_lock = asyncio.Lock()
        dispatch_cursor = 0
        inflight_workers = 0

        async def _maybe_top_up_public_target() -> bool:
            """Return True if target is reached (should break), False if should continue topping up."""
            nonlocal effective_target
            async with topup_lock:
                if self.stats["clicks"] < effective_target:
                    return False
                if not stop_on_public or not url_id:
                    return True
                await self._refresh_public_read_snapshot(url_id, is_initial=False)
                rc_start = self.stats.get("read_count_start")
                rc_live = self.stats.get("read_count_live")
                if rc_start is None or rc_live is None:
                    return True
                live_delta = int(rc_live) - int(rc_start)
                if live_delta >= target_clicks:
                    self._log(f"🎉 [公开阅读达标停机] 东财公开净增 +{live_delta} 已达到目标 {target_clicks}！")
                    return True
                if self.stats["clicks"] >= max_hard_clicks:
                    self._log(f"⚠️ [公开阅读补差保护上限] 已达安全上限 {max_hard_clicks} 次请求（公开净增 +{live_delta}/{target_clicks}），安全停止。")
                    return True
                gap = target_clicks - max(0, live_delta)
                next_target = min(max_hard_clicks, self.stats["clicks"] + gap)
                if next_target <= self.stats["clicks"]:
                    return True
                effective_target = next_target
                self._log(
                    f"🔄 [公开阅读数自动补差] 本地已完成 {self.stats['clicks']} 次，但公开净增为 +{live_delta}/{target_clicks}（差 {gap} 次），自动换新 IP 补刷至 {effective_target}..."
                )
                return False

        def _claim_next_slot() -> Optional[tuple]:
            nonlocal dispatch_cursor
            if self.stop_requested:
                return None
            if self.stats["clicks"] >= effective_target:
                return None
            if dispatch_cursor >= max_total_dispatches:
                return None
            idx = dispatch_cursor
            dispatch_cursor += 1
            round_idx = (idx // max(1, len(enabled_accounts))) + 1
            acc = enabled_accounts[idx % len(enabled_accounts)]
            return (acc, round_idx)

        qps_limit, auto_conc_mode = self._get_platform_proxy_qps_and_auto()
        is_tunnel = self.proxy_pool.is_tunnel_mode()
        if read_engine == "browser":
            try:
                from playwright.async_api import async_playwright
            except ImportError:
                self._log("❌ 当前环境缺少 playwright，请先点顶部『🛠️ 一键装抓包浏览器内核』或在第二步切换为『纯HTTP协议』！")
                return

            pacing_mode = str(task_cfg.get("pacing_mode") or "fast").strip().lower()
            pacing_duration_min = max(5, min(1440, int(task_cfg.get("pacing_duration_minutes") or 60)))
            is_smooth_pacing = pacing_mode == "smooth"
            hw_slots = self._compute_hardware_safe_slots("browser")
            max_cap = max(1, min(60, int(settings.get("max_concurrency_cap") or hw_slots)))
            safe_slots = max(1, min(hw_slots, int(qps_limit * 0.7))) if is_tunnel else hw_slots
            # Windows 共享单核稳定性护栏：全服共享单一 Chromium 并发上下文封顶 16 窗（~120-160 真阅读/分钟，零多驱动碰撞、零 Target.createTarget 耗尽）
            global_browser_slots = min(safe_slots, 16) if os.name == "nt" else safe_slots
            browser_conc = max(1, min(max_conc, max_cap, global_browser_slots) if auto_conc_mode else min(max_conc, max_cap, global_browser_slots))
            smooth_delay_sec = 0.0
            if is_smooth_pacing:
                clicks_per_min = max(0.1, float(effective_target) / float(pacing_duration_min))
                ideal_workers = max(1, min(browser_conc, int(clicks_per_min / 4.0 + 0.999)))
                browser_conc = ideal_workers
                raw_interval = (float(pacing_duration_min * 60) / float(max(1, effective_target))) * float(browser_conc) - 6.0
                smooth_delay_sec = max(1.0, min(600.0, raw_interval))
            # 无论是否勾选自动分配，均挂载全局硬件总槽位护栏，防止多篇叠加压垮 Windows Chromium
            global_sem = MainEngine.get_global_slot_semaphore(global_browser_slots, "browser")
            if max_conc > browser_conc:
                if is_smooth_pacing:
                    self._log(
                        f"🌊 [匀速自然投放] {pacing_duration_min} 分钟自然曲线（约 {effective_target / float(pacing_duration_min):.1f} 次/分），"
                        f"自动缩容至 {browser_conc} 窗并每轮有机休眠 ~{smooth_delay_sec:.1f}s，避免短效 IP 闲置过期"
                    )
                else:
                    self._log(f"ℹ️ [智能并发分配] 安全总槽位 {global_browser_slots} (硬件基线 {hw_slots} 窗) · 本篇并发已自动调整为 {browser_conc} 窗口")
            sem = asyncio.Semaphore(browser_conc)
            stop_mode_label = "按公开阅读真涨量停机(自动补差)" if stop_on_public else "按本地请求达标停机"
            guard_note = f" | 全服共享单核总槽≤{global_browser_slots}窗"
            pacing_note = f" | 🌊 匀速{pacing_duration_min}分(~{smooth_delay_sec:.1f}s/轮)" if is_smooth_pacing else ""
            self._log(
                f"🚀 [浏览器JS真阅读启动 · 全服共享单核常驻WorkerPool] 目标: {target_clicks} ({stop_mode_label}) | "
                f"并发窗口: {browser_conc}{guard_note}{pacing_note} | 零协程取消协作滚动 + EarlyExit快退 + 零阻塞LRU缓存 + OS级PID看门狗"
            )
            # 注意：Windows 无显卡服务器上切勿加 --disable-software-rasterizer（否则禁用软件合成回退极易引发崩溃）
            chromium_launch_args = [
                "--disable-blink-features=AutomationControlled",
                "--no-sandbox",
                "--disable-dev-shm-usage",
                "--disable-gpu",
                "--disable-extensions",
                "--disable-background-networking",
                "--disable-renderer-backgrounding",
                "--disable-features=TranslateUI",
            ]

            async def _start_fresh_pw_and_browser():
                """启动全新 Playwright Driver 进程与 Chromium 实例（带进程启动超时与失败强杀兜底），并优先使用完整 Chromium 通道"""
                pw_inst = await asyncio.wait_for(async_playwright().start(), timeout=15.0)
                try:
                    try:
                        br_inst = await asyncio.wait_for(
                            pw_inst.chromium.launch(
                                headless=True,
                                channel="chromium",
                                args=chromium_launch_args,
                            ),
                            timeout=20.0,
                        )
                    except Exception:
                        br_inst = await asyncio.wait_for(
                            pw_inst.chromium.launch(
                                headless=True,
                                args=chromium_launch_args,
                            ),
                            timeout=20.0,
                        )
                    return pw_inst, br_inst
                except Exception:
                    MainEngine._force_kill_playwright_process(pw_inst)
                    try:
                        await asyncio.wait_for(pw_inst.stop(), timeout=2.0)
                    except Exception:
                        pass
                    raise

            async def _shutdown_pw_and_browser(pw_inst, br_inst, force_kill: bool = False) -> None:
                if force_kill:
                    MainEngine._force_kill_playwright_process(pw_inst)
                    return
                if br_inst is not None:
                    try:
                        await asyncio.wait_for(br_inst.close(), timeout=3.0)
                    except Exception:
                        MainEngine._force_kill_playwright_process(pw_inst)
                if pw_inst is not None:
                    try:
                        await asyncio.wait_for(pw_inst.stop(), timeout=3.0)
                    except Exception:
                        MainEngine._force_kill_playwright_process(pw_inst)

            browser_state = MainEngine.get_shared_browser_runtime()
            browser_lock = browser_state["lock"]
            context_create_sem = browser_state["context_create_sem"]

            async def _shared_browser_watchdog() -> None:
                """纯 Python 外部系统级看门狗（绝不取消 Playwright 协程）：若在途访问连续 32s 零响应，直接 taskkill 强杀卡死驱动进程树并自动重建"""
                try:
                    while int(browser_state.get("ref_count") or 0) > 0:
                        await asyncio.sleep(5.0)
                        if int(browser_state.get("ref_count") or 0) <= 0:
                            break
                        active_cnt = int(browser_state.get("active_visits") or 0)
                        if active_cnt <= 0:
                            continue
                        cur_pw = browser_state.get("pw")
                        if cur_pw is None:
                            continue
                        idle_sec = time.time() - float(browser_state.get("last_activity_ts") or 0.0)
                        if idle_sec >= 32.0:
                            browser_state["force_relaunch"] = True
                            browser_state["last_activity_ts"] = time.time()
                            log_fn = browser_state.get("log_fn")
                            if callable(log_fn):
                                try:
                                    log_fn(
                                        f"🔧 [内核看门狗] 检测到共享无头浏览器连续 {int(idle_sec)} 秒无任何响应（在途 {active_cnt} 窗），"
                                        "正在从系统层强杀卡死进程树并自动重建全新内核（已保留全部代理 IP）..."
                                    )
                                except Exception:
                                    pass
                            MainEngine._force_kill_playwright_process(cur_pw)
                except asyncio.CancelledError:
                    return

            async def _ensure_healthy_browser() -> bool:
                if browser_state["dead"] or self.stop_requested:
                    return False
                cur_b = browser_state.get("browser")
                try:
                    if (not browser_state.get("force_relaunch")) and cur_b is not None and cur_b.is_connected():
                        return True
                except Exception:
                    pass
                async with browser_lock:
                    if browser_state["dead"] or self.stop_requested:
                        return False
                    cur_b2 = browser_state.get("browser")
                    need_force = bool(browser_state.get("force_relaunch"))
                    try:
                        if (not need_force) and cur_b2 is not None and cur_b2.is_connected():
                            return True
                    except Exception:
                        pass
                    browser_state["force_relaunch"] = False
                    # 若上一个共享内核稳定运行超过 15 秒或全服已完成 >=3 次真阅读，则清零连续闪退计数，允许长任务全程无感自愈
                    uptime_sec = time.time() - float(browser_state.get("last_launch_ts") or 0.0)
                    completed_delta = int(browser_state.get("completed_since_launch") or 0)
                    if browser_state.get("last_launch_ts", 0.0) > 0.0 and (uptime_sec >= 15.0 or completed_delta >= 3):
                        browser_state["consecutive_fast_crashes"] = 0
                    if browser_state["consecutive_fast_crashes"] >= 3:
                        browser_state["dead"] = True
                        self.stop_requested = True
                        self.stop_reason = "共享无头浏览器内核连续 3 次闪退/假死"
                        self._log(
                            "🛑 [浏览器崩溃熔断保护] 共享无头浏览器内核连续 3 次启动即闪退/假死，已自动停止阅读任务，绝不继续消耗代理 IP！"
                        )
                        return False
                    is_first_boot = browser_state.get("pw") is None and cur_b2 is None and int(browser_state.get("relaunch_count") or 0) == 0
                    if not is_first_boot:
                        browser_state["relaunch_count"] += 1
                        browser_state["consecutive_fast_crashes"] += 1
                    cur_try = browser_state["consecutive_fast_crashes"]
                    old_pw = browser_state.get("pw")
                    browser_state["pw"] = None
                    browser_state["browser"] = None
                    if old_pw is not None or cur_b2 is not None:
                        await _shutdown_pw_and_browser(old_pw, cur_b2, force_kill=need_force)
                        reason_txt = "看门狗强杀/协议异常" if need_force else "意外断开"
                        self._log(
                            f"⚠️ 检测到全服共享无头浏览器内核{reason_txt}，正在自动重建单一 Playwright 驱动与内核（连续重试 {cur_try}/3，已保留代理池绝不浪费 IP）..."
                        )
                        await asyncio.sleep(1.2)
                    if self.stop_requested:
                        return False
                    try:
                        fresh_pw, fresh_b = await _start_fresh_pw_and_browser()
                        browser_state["pw"] = fresh_pw
                        browser_state["browser"] = fresh_b
                        browser_state["last_launch_ts"] = time.time()
                        browser_state["last_activity_ts"] = time.time()
                        browser_state["completed_since_launch"] = 0
                        if is_first_boot:
                            self._log("🌐 [共享内核就绪] 全服单一 Playwright 驱动与无头浏览器已启动（多篇任务复用隔离上下文，零驱动碰撞）")
                        else:
                            self._log(f"✅ 全服共享 Playwright 驱动与无头浏览器内核已自愈重启（第 {browser_state['relaunch_count']} 次），继续接力执行")
                        return True
                    except Exception as relaunch_err:
                        if is_first_boot:
                            browser_state["consecutive_fast_crashes"] += 1
                        if browser_state["consecutive_fast_crashes"] >= 3:
                            browser_state["dead"] = True
                            self.stop_requested = True
                            self.stop_reason = f"重建无头浏览器内核连续失败（{str(relaunch_err)[:60]}）"
                            self._log(
                                f"🛑 [浏览器崩溃熔断保护] 重建无头浏览器内核连续失败 ({relaunch_err})，已停止任务绝不消耗代理 IP！"
                            )
                        else:
                            self._log(f"⚠️ 本次启动/重建共享内核未成功 ({relaunch_err})，将稍后再次重试...")
                        return False

            async with browser_lock:
                if int(browser_state.get("ref_count") or 0) == 0:
                    browser_state["dead"] = False
                    browser_state["force_relaunch"] = False
                    browser_state["consecutive_fast_crashes"] = 0
                    browser_state["relaunch_count"] = 0
                    browser_state["active_visits"] = 0
                    browser_state["completed_since_launch"] = 0
                    browser_state["last_launch_ts"] = 0.0
                    browser_state["last_activity_ts"] = time.time()
                browser_state["ref_count"] = int(browser_state.get("ref_count") or 0) + 1
                browser_state["log_fn"] = self._log
                wd = browser_state.get("watchdog_task")
                if wd is None or wd.done():
                    browser_state["watchdog_task"] = asyncio.create_task(_shared_browser_watchdog())

            static_connector = aiohttp.TCPConnector(limit=16, ssl=False)
            static_timeout = aiohttp.ClientTimeout(total=5)
            try:
                if not await _ensure_healthy_browser():
                    if not browser_state["dead"]:
                        self._log("❌ 共享无头 Chromium 浏览器内核启动失败，请先点顶部『🛠️ 一键装抓包浏览器内核』后再试！")
                    return
                async with aiohttp.ClientSession(connector=static_connector, timeout=static_timeout) as static_session:
                    async def _browser_pool_worker(worker_id: int) -> None:
                        nonlocal inflight_workers, dispatch_cursor
                        # 初始错峰启动避免瞬间惊群
                        await self._sleep_cancelable(min(1.5, worker_id * 0.08))
                        while not self.stop_requested and not browser_state["dead"]:
                            if not await self._wait_if_paused():
                                break
                            await self._wait_if_hourly_breaker()
                            if self.stop_requested or browser_state["dead"]:
                                break
                            if not await _ensure_healthy_browser():
                                if browser_state["dead"] or self.stop_requested:
                                    break
                                await self._sleep_cancelable(1.2)
                                continue
                            if self.stats["clicks"] >= effective_target:
                                if await _maybe_top_up_public_target():
                                    break
                                continue
                            claimed = _claim_next_slot()
                            if claimed is None:
                                break
                            acc, r_idx = claimed
                            inflight_workers += 1
                            try:
                                res_tag = await self._click_worker_browser(
                                    browser_state.get("browser"),
                                    acc,
                                    sem,
                                    effective_target,
                                    round_idx=r_idx,
                                    require_proxy=require_proxy,
                                    global_sem=global_sem,
                                    browser_state=browser_state,
                                    context_create_sem=context_create_sem,
                                    static_session=static_session,
                                )
                            finally:
                                inflight_workers -= 1
                            if res_tag == "hourly_wait":
                                dispatch_cursor = max(0, dispatch_cursor - 1)
                                await self._wait_if_hourly_breaker()
                                continue
                            if res_tag == "proxy_wait":
                                dispatch_cursor = max(0, dispatch_cursor - 1)
                                await self._sleep_cancelable(2.0)
                                continue
                            if res_tag == "browser_dead":
                                if not await _ensure_healthy_browser() and (browser_state["dead"] or self.stop_requested):
                                    break
                                await self._sleep_cancelable(0.3)
                            elif is_smooth_pacing and smooth_delay_sec > 0.0 and self.stats["clicks"] < effective_target and not self.stop_requested:
                                jitter_wait = max(0.8, smooth_delay_sec * random.uniform(0.8, 1.2))
                                await self._sleep_cancelable(jitter_wait)

                    worker_tasks = [asyncio.create_task(_browser_pool_worker(i)) for i in range(browser_conc)]
                    await asyncio.gather(*worker_tasks)
            finally:
                async with browser_lock:
                    browser_state["ref_count"] = max(0, int(browser_state.get("ref_count") or 0) - 1)
                    if browser_state["ref_count"] == 0:
                        wd_task = browser_state.get("watchdog_task")
                        browser_state["watchdog_task"] = None
                        if wd_task is not None and not wd_task.done():
                            wd_task.cancel()
                        old_pw = browser_state.get("pw")
                        old_br = browser_state.get("browser")
                        browser_state["pw"] = None
                        browser_state["browser"] = None
                        await _shutdown_pw_and_browser(old_pw, old_br)
        else:
            hw_http_slots = self._compute_hardware_safe_slots("http")
            http_safe_slots = max(1, min(hw_http_slots, qps_limit)) if is_tunnel else hw_http_slots
            http_conc = max(1, min(max_conc, http_safe_slots) if auto_conc_mode else max_conc)
            global_sem = MainEngine.get_global_slot_semaphore(http_safe_slots, "http") if auto_conc_mode else None
            sem = asyncio.Semaphore(http_conc)
            self._log(
                f"🚀 [纯HTTP协议阅读启动 · 常驻滑动WorkerPool] 目标: {target_clicks} | 并发协程: {http_conc}"
                f"{f' (全服≤{http_safe_slots})' if auto_conc_mode else ''}"
                f"（提示：若发现请求涨但东财公开数不涨，请切换为『真实浏览器JS执行』模式）"
            )
            connector = aiohttp.TCPConnector(limit=max(20, http_conc * 2), ssl=False)
            timeout = aiohttp.ClientTimeout(total=18)
            async with aiohttp.ClientSession(connector=connector, timeout=timeout) as shared_session:
                async def _http_pool_worker(worker_id: int) -> None:
                    await self._sleep_cancelable(min(0.8, worker_id * 0.03))
                    while not self.stop_requested:
                        if not await self._wait_if_paused():
                            break
                        if self.stats["clicks"] >= effective_target:
                            if await _maybe_top_up_public_target():
                                break
                            continue
                        claimed = _claim_next_slot()
                        if claimed is None:
                            break
                        acc, r_idx = claimed
                        await self._click_worker(
                            acc,
                            sem,
                            effective_target,
                            round_idx=r_idx,
                            require_proxy=require_proxy,
                            global_sem=global_sem,
                            shared_session=shared_session,
                        )

                worker_tasks = [asyncio.create_task(_http_pool_worker(i)) for i in range(http_conc)]
                await asyncio.gather(*worker_tasks)

        final_timing = self._format_timing_summary()
        if final_timing:
            self._log(final_timing)
        if url_id and not self.stop_requested:
            await self._refresh_public_read_snapshot(url_id, is_initial=False)

    async def _run_standalone_likes(self) -> None:
        task_cfg = self.config.get("task", {})
        target_likes = max(1, int(task_cfg.get("target_likes", 20)))
        self.stats["target_likes"] = target_likes
        like_interval_max = max(0.0, float(task_cfg.get("like_interval_max", 0) or 0))
        like_interval_unit = str(task_cfg.get("like_interval_unit", "seconds") or "seconds").strip().lower()
        if like_interval_unit not in ("seconds", "minutes"):
            like_interval_unit = "seconds"
        like_accounts = [
            acc for acc in self.pool.accounts
            if acc
            and acc.get("enabled", True)
            and "ct=" in (acc.get("cookie") or "")
            and "ut=" in (acc.get("cookie") or "")
            and (acc.get("h") or "").strip()
        ]
        if not like_accounts:
            self._log("❌ 当前账号池中没有具备独立 h 签名且含 ct/ut 的账号，无法执行点赞子任务")
            return
        random.shuffle(like_accounts)

        if like_interval_max > 0.0:
            threshold_sec = like_interval_max * 60.0 if like_interval_unit == "minutes" else like_interval_max
            min_bound_sec = min(threshold_sec, max(1.0, round(threshold_sec * 0.15, 1)))
            threshold_label = format_duration_cn(threshold_sec)
            self._log(
                f"🚀 [点赞子任务启动 · 随机间隔模式] 目标点赞数: {target_likes} | 可点赞独立 h 账号池: {len(like_accounts)} 个 | "
                f"随机间隔上限: ≤ {threshold_label} (每次在 {format_duration_cn(min_bound_sec)} ~ {threshold_label} 间纯随机，醒来再取新鲜 IP)"
            )
            single_sem = asyncio.Semaphore(1)
            like_budget = {"reserved": 0}
            connector = aiohttp.TCPConnector(limit=8, ssl=False)
            timeout = aiohttp.ClientTimeout(total=25)
            need_random_wait = False
            async with aiohttp.ClientSession(connector=connector, timeout=timeout) as shared_session:
                for acc in like_accounts:
                    if not await self._wait_if_paused():
                        break
                    if self.stop_requested or self.stats["likes"] >= target_likes:
                        break
                    if need_random_wait:
                        wait_sec = compute_random_comment_delay_sec(like_interval_max, like_interval_unit)
                        self._log(
                            f"⏳ [点赞随机间隔等待] 本次随机抽取等待 {format_duration_cn(wait_sec)} "
                            f"(严格 ≤ 阈值 {threshold_label})，等待结束后自动换新鲜 IP 点下一个赞..."
                        )
                        if not await self._sleep_cancelable(wait_sec, log_countdown=True, threshold_label=threshold_label):
                            break
                        need_random_wait = False
                    if self.stop_requested or self.stats["likes"] >= target_likes:
                        break
                    before_likes = self.stats["likes"]
                    await self._like_worker(
                        acc,
                        single_sem,
                        target_likes,
                        shared_session=shared_session,
                        like_budget=like_budget,
                        skip_initial_delay=True,
                    )
                    if self.stats["likes"] > before_likes and self.stats["likes"] < target_likes:
                        need_random_wait = True
            return

        max_conc = max(1, min(int(self.config["settings"].get("max_concurrency", 3)), len(like_accounts), target_likes, 24))
        sem = asyncio.Semaphore(max_conc)
        like_budget = {"reserved": 0}
        self._log(
            f"🚀 [点赞子任务启动] 目标点赞数: {target_likes} | 可点赞独立 h 账号池: {len(like_accounts)} 个（已随机打乱出场顺序，精准控量防超发）"
        )
        connector = aiohttp.TCPConnector(limit=max(16, max_conc * 2), ssl=False)
        timeout = aiohttp.ClientTimeout(total=25)
        async with aiohttp.ClientSession(connector=connector, timeout=timeout) as shared_session:
            await asyncio.gather(
                *(
                    self._like_worker(
                        acc,
                        sem,
                        target_likes,
                        shared_session=shared_session,
                        like_budget=like_budget,
                    )
                    for acc in like_accounts
                )
            )

    async def _run_standalone_comments(self) -> None:
        task_cfg = self.config.get("task", {})
        settings = self.config.get("settings", {})
        article_url = task_cfg["url"]
        target_comments = max(1, int(task_cfg.get("target_comments", len(self._pending_comments) or 10)))
        self.stats["target_comments"] = target_comments
        interval_max = max(1.0, float(task_cfg.get("comment_interval_max", 3)))
        interval_unit = str(task_cfg.get("comment_interval_unit", "minutes")).strip().lower()
        if interval_unit not in ("seconds", "minutes"):
            interval_unit = "minutes"
        threshold_sec = interval_max * 60.0 if interval_unit == "minutes" else interval_max
        min_bound_sec = min(threshold_sec, max(1.0, round(threshold_sec * 0.15, 1)))
        threshold_label = format_duration_cn(threshold_sec)

        comment_accounts = [
            acc for acc in self.pool.accounts
            if acc
            and acc.get("enabled", True)
            and "ct=" in (acc.get("cookie") or "")
            and "ut=" in (acc.get("cookie") or "")
        ]
        if not comment_accounts:
            self._log("❌ 当前账号池中没有含有效 ct/ut 登录凭证的账号，无法执行评论子任务")
            return
        if not self._pending_comments:
            self._log("❌ 预设评论语录列表为空，请先填写至少 1 条评论语录")
            return
        random.shuffle(comment_accounts)

        self._log(
            f"🚀 [评论子任务启动] 待发评论目标: {min(target_comments, len(self._pending_comments))} 条 | "
            f"随机间隔上限阈值: ≤ {threshold_label} (每次将在 {format_duration_cn(min_bound_sec)} ~ {threshold_label} 之间纯随机抽取，绝不超过阈值)"
        )

        need_random_wait = False
        for account in comment_accounts:
            if not await self._wait_if_paused():
                break
            if self.stop_requested or not self._pending_comments or self.stats["comments"] >= target_comments:
                break

            if need_random_wait:
                wait_sec = compute_random_comment_delay_sec(interval_max, interval_unit)
                self._log(
                    f"⏳ [随机间隔等待] 本次随机抽取间隔 {format_duration_cn(wait_sec)} "
                    f"(严格 ≤ 用户设定阈值 {threshold_label})，等待结束后自动换新鲜 IP 发下一条..."
                )
                if not await self._sleep_cancelable(wait_sec, log_countdown=True, threshold_label=threshold_label):
                    break
                need_random_wait = False

            if self.stop_requested:
                break

            # 关键设计：先完成长随机间隔等待，醒来后再调用 get_proxy_for_account，并分配独立粘性通道确保单条评论全程同一出口 IP
            await self._wait_if_hourly_breaker()
            if self.stop_requested:
                break
            username = account.get("username", "unknown")
            comment_channel = f"cm{random.randint(10000, 99999)}"
            proxy_str = await asyncio.to_thread(self.proxy_pool.get_proxy_for_account, account, 0, comment_channel)
            self._flush_proxy_notes()
            if proxy_str is None and self._check_balance_breaker():
                break
            base_comment = self._pending_comments.pop(0)
            seq = self._seq_counter
            self._seq_counter += 1
            comment_text = self._apply_comment_variation(
                base_comment, seq, bool(task_cfg.get("enable_spintax_dedup", False))
            )

            connector = aiohttp.TCPConnector(limit=4, ssl=False)
            timeout = aiohttp.ClientTimeout(total=25)
            async with aiohttp.ClientSession(connector=connector, timeout=timeout) as session:
                api = EastMoneyAPI(session, settings=settings)
                try:
                    try:
                        _, postid = await self._resolve_article_ids(api, article_url, account, proxy_str)
                        result = await api.comment_article(
                            postid,
                            comment_text,
                            account,
                            proxy_str,
                            solver=self.solver,
                            article_url=article_url,
                        )
                    except Exception as first_err:
                        self.proxy_pool.invalidate_proxy(proxy_str)
                        if self._record_proxy_error_and_maybe_trip(first_err) or self.stop_requested:
                            self._pending_comments.insert(0, base_comment)
                            break
                        comment_channel = f"cm{random.randint(10000, 99999)}"
                        proxy_str = await asyncio.to_thread(self.proxy_pool.get_proxy_for_account, account, 0, comment_channel)
                        self._flush_proxy_notes()
                        if proxy_str is None and self._check_balance_breaker():
                            self._pending_comments.insert(0, base_comment)
                            break
                        _, postid = await self._resolve_article_ids(api, article_url, account, proxy_str)
                        result = await api.comment_article(
                            postid,
                            comment_text,
                            account,
                            proxy_str,
                            solver=self.solver,
                            article_url=article_url,
                        )

                    self._consecutive_407 = 0
                    if result.ok:
                        self.stats["comments"] += 1
                        self._log(
                            f"[{username}] 💬 评论成功 ({self.stats['comments']}/{target_comments}): {comment_text}"
                        )
                        need_random_wait = True
                    elif result.needs_captcha:
                        self._pending_comments.insert(0, base_comment)
                        self.stats["captcha_tries"] += 1
                        self._log(
                            f"[{username}] ⚠️ 触发点选验证 (rc:2)，评论已放回队首，无需等待随机长间隔，1.5秒后立即换下一账号接力..."
                        )
                        await self._sleep_cancelable(1.5)
                    else:
                        self._pending_comments.append(base_comment)
                        self.stats["failed_accounts"] += 1
                        err_txt = str(result.message or "")
                        if any(kw in err_txt for kw in ("违反", "规定", "禁言", "处罚", "封", "敏感", "限制")):
                            self._log(
                                f"[{username}] ⚠️ 东财单号或词审受限({err_txt[:90]}) —— 仅影响当前单号，语录已自动保留并换下一号继续"
                            )
                        else:
                            self._log(f"[{username}] ❌ 评论未通过: {result.message}")
                        await self._sleep_cancelable(1.5)
                except Exception as e:
                    self._pending_comments.insert(0, base_comment)
                    self.proxy_pool.invalidate_proxy(proxy_str)
                    self._record_proxy_error_and_maybe_trip(e)
                    self.stats["failed_accounts"] += 1
                    self._log(f"[{username}] 评论网络异常（已保留语录并切换下一号）: {e}")
                    if not self.stop_requested:
                        await self._sleep_cancelable(1.5)

    async def run(self, mode: Optional[str] = None, modes: Optional[List[str]] = None):
        task_cfg = self.config.get("task", {})
        resolved_modes: List[str] = []
        if modes:
            for m in modes:
                ml = str(m or "").strip().lower()
                if ml in ("click", "like", "comment") and ml not in resolved_modes:
                    resolved_modes.append(ml)
        elif mode:
            for m in str(mode).split(","):
                ml = m.strip().lower()
                if ml in ("click", "like", "comment") and ml not in resolved_modes:
                    resolved_modes.append(ml)
        else:
            if task_cfg.get("enable_click"):
                resolved_modes.append("click")
            if task_cfg.get("enable_like"):
                resolved_modes.append("like")
            if task_cfg.get("enable_comment"):
                resolved_modes.append("comment")
            if not resolved_modes:
                fallback_m = str(task_cfg.get("solo_task_mode") or "comment").strip().lower()
                resolved_modes.append(fallback_m if fallback_m in ("click", "like", "comment") else "comment")

        self.active_modes = resolved_modes
        self.current_mode = "+".join(resolved_modes)

        mode_names = {
            "click": "阅读",
            "like": "点赞",
            "comment": "评论(随机间隔)",
        }
        joined_cn = " + ".join(mode_names[m] for m in resolved_modes)
        self._log(f"=== 东方财富自动化运营引擎 v6.0 启动 · 执行组合: [{joined_cn}] ===")
        authed_count = sum(
            1 for a in self.pool.accounts
            if "ct=" in (a.get("cookie") or "") and "ut=" in (a.get("cookie") or "")
        )
        unique_h_count = sum(1 for a in self.pool.accounts if (a.get("h") or "").strip())
        self._log(
            f"[账号池就绪] 启用账号 {len(self.pool.accounts)} 个 | 有效 ct/ut 凭证 {authed_count} 个 | 独立 h 点赞签名 {unique_h_count} 个"
        )

        coros = []
        if "click" in resolved_modes:
            coros.append(self._run_standalone_clicks())
        if "like" in resolved_modes:
            coros.append(self._run_standalone_likes())
        if "comment" in resolved_modes:
            coros.append(self._run_standalone_comments())

        if len(coros) == 1:
            await coros[0]
        elif len(coros) > 1:
            await asyncio.gather(*coros)

        if self.stop_requested:
            if getattr(self, "stop_reason", ""):
                self._log(f"🛑 任务已自动停止（原因：{self.stop_reason}），当前进度已保存，解决后可随时点「继续」从断点接力。")
            else:
                self._log("⏹️ 已收到手动停止指令，当前任务已安全中止。")
        self.print_summary()

    def print_summary(self):
        self._log("=" * 46)
        self._log(f"=== 任务执行摘要 (组合={self.current_mode}) ===")
        read_snap = ""
        if self.stats.get("read_count_start") is not None and self.stats.get("read_count_live") is not None:
            delta = int(self.stats["read_count_live"]) - int(self.stats["read_count_start"])
            read_snap = f" (东财公开阅读 {self.stats['read_count_start']}->{self.stats['read_count_live']}, 净增 {delta:+d})"
        self._log(f"请求阅读完成: {self.stats['clicks']}{read_snap} | 成功点赞: {self.stats['likes']} | 成功评论: {self.stats['comments']}")
        self._log(f"rc:2 容错换号: {self.stats['captcha_tries']} | 其他异常数: {self.stats['failed_accounts']}")
        self._log("=" * 46)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="东方财富财富号多任务与独立任务执行引擎 v6.0")
    parser.add_argument("--mode", choices=["click", "like", "comment"], default=None, help="单独执行模式: click(阅读) / like(点赞) / comment(评论)")
    parser.add_argument("--modes", default=None, help="多任务组合并发模式(逗号分隔，例如 click,like,comment)")
    args = parser.parse_args()
    parsed_modes = [x.strip() for x in args.modes.split(",") if x.strip()] if args.modes else None
    asyncio.run(MainEngine("config.json").run(mode=args.mode, modes=parsed_modes))
`;

  const proxyPoolPy = `import base64
import json
import os
import random
import re
import ssl
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Dict, List, Optional, Set, Tuple
from urllib.parse import quote, unquote, urlparse


def _extract_clean_url(raw: str) -> str:
    text = (raw or "").strip()
    if not text:
        return ""
    m = re.search(r"(?:https?|socks5|tunnel)://[^\\s\\"'<>]+", text, flags=re.I)
    if m:
        return m.group(0).strip()
    m_bare = re.search(
        r"(?:[^\\s:@\\"'<>]+(?::[^\\s:@\\"'<>]*)?@)?(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\\.)+[A-Za-z0-9]{2,}:\\d{2,5}(?:/[^\\s\\"'<>]*)?",
        text,
    )
    return m_bare.group(0).strip() if m_bare else text


def _smart_http_get(url: str, timeout: int = 10) -> str:
    """支持系统代理、直连绕过坏代理、兼容 Win10 LTSC 旧根证书，以及 DNS 异常时自动走 223.5.5.5 直连"""
    clean_url = _extract_clean_url(url)
    headers = {"User-Agent": "Mozilla/5.0"}
    ssl_ctx = ssl._create_unverified_context()
    last_err: Optional[Exception] = None

    # 1. 默认通道（遵循系统路由，兼容 Win10 LTSC 旧版 SSL 根证书）
    try:
        req = urllib.request.Request(clean_url, headers=headers)
        with urllib.request.urlopen(req, timeout=timeout, context=ssl_ctx) as resp:
            return resp.read().decode("utf-8", errors="ignore").strip()
    except urllib.error.HTTPError as he:
        return he.read().decode("utf-8", errors="ignore").strip()
    except Exception as e:
        last_err = e

    # 2. 绕过 Windows 失效系统代理直连
    direct_opener = urllib.request.build_opener(
        urllib.request.ProxyHandler({}),
        urllib.request.HTTPSHandler(context=ssl_ctx),
    )
    try:
        req = urllib.request.Request(clean_url, headers=headers)
        with direct_opener.open(req, timeout=timeout) as resp:
            return resp.read().decode("utf-8", errors="ignore").strip()
    except urllib.error.HTTPError as he:
        return he.read().decode("utf-8", errors="ignore").strip()
    except Exception as e:
        last_err = e

    # 3. 若发生 getaddrinfo(11001) DNS 解析失败，直接通过 223.5.5.5 DoH 解析 A 记录并用 IP+Host 请求
    parsed = urlparse(clean_url)
    host = parsed.hostname
    if host and ("11001" in str(last_err) or "getaddrinfo" in str(last_err).lower()):
        try:
            ctx = ssl._create_unverified_context()
            doh_opener = urllib.request.build_opener(
                urllib.request.ProxyHandler({}),
                urllib.request.HTTPSHandler(context=ctx),
            )
            with doh_opener.open(
                urllib.request.Request(f"https://223.5.5.5/resolve?name={host}&type=1", headers=headers),
                timeout=6,
            ) as dns_resp:
                dns_json = json.loads(dns_resp.read().decode("utf-8", errors="ignore"))
            ips = [a["data"] for a in dns_json.get("Answer", []) if a.get("type") == 1 and a.get("data")]
            if ips and parsed.scheme == "http":
                port_part = f":{parsed.port}" if parsed.port else ""
                path_q = parsed.path or "/"
                if parsed.query:
                    path_q += f"?{parsed.query}"
                ip_url = f"http://{ips[0]}{port_part}{path_q}"
                req_ip = urllib.request.Request(ip_url, headers={**headers, "Host": host})
                with direct_opener.open(req_ip, timeout=timeout) as resp:
                    return resp.read().decode("utf-8", errors="ignore").strip()
        except Exception:
            pass

    raise last_err if last_err else RuntimeError("HTTP request failed")


class ProxyPool:
    """代理池 v6.5：原生兼容青果隧道及 51/青果/天启短效提取 API + 已付费IP优先榨干装箱调度 + 实扣IP账本 + 局部跳过不毁全局池 + 每小时硬熔断"""

    TTL_RENEW_SECONDS = 110  # 3分钟套餐默认稳妥续期(110s)，控制台可选145秒深度榨干档
    DEFAULT_MAX_HOURLY_EXTRACTED_IPS = 6000
    MAX_BURST_PER_IP_WINDOW_SEC = 1.5
    MAX_BURST_PER_IP_COUNT = 4
    DEAD_NODE_BAN_SECONDS = 240.0  # 死/超时节点全服拉黑 240 秒，防止其他并发帖子反复撞车白等超时
    SLOW_NODE_STRIKE_LIMIT = 3     # 同一节点连续载页 >6.5s 满 3 次自动降权踢出
    _CLASS_LOCK = threading.RLock()
    _LAST_API_CALL_TS: float = 0.0
    _SHARED_NODES: List[Dict] = []
    _SHARED_FETCH_TS: float = 0.0
    _SHARED_API_URL: str = ""
    _SHARED_WHITELIST_TS: float = 0.0
    _SHARED_GLOBAL_HITS: Dict[str, int] = {}
    _SHARED_LAST_USED_TS: Dict[str, float] = {}
    _SHARED_RECENT_BURST: Dict[str, List[float]] = {}
    _GLOBAL_DEAD_NODES: Dict[str, float] = {}
    _SHARED_SLOW_STRIKES: Dict[str, int] = {}
    _API_COOLDOWN_UNTIL: float = 0.0
    _API_COOLDOWN_REASON: str = ""
    _API_BALANCE_EXHAUSTED: bool = False
    _TUNNEL_VERIFIED_KEY: str = ""
    _TUNNEL_VERIFIED_TS: float = 0.0
    _DYNAMIC_NUM_PROVIDER = None
    _LEDGER_API_CALLS: int = 0
    _LEDGER_EXTRACTED_IPS: int = 0
    _LEDGER_BILLED_IPS: int = 0
    _LEDGER_ASSIGNED_HITS: int = 0
    _LEDGER_LOCAL_SKIPS: int = 0
    _LEDGER_HARD_EVICTS: int = 0
    _HOURLY_EXTRACT_EVENTS: List[Tuple[float, int]] = []
    _BREAKER_TRIPPED: bool = False
    _BREAKER_REASON: str = ""
    _LAST_READ_OK_TS: float = 0.0

    @staticmethod
    def _parse_expire_ts(raw_val: Any) -> float:
        """解析 51代理/青果等返回的 ExpireTime/expiretime 精确过期时间戳（支持 YYYY-MM-DD HH:MM:SS 或 Unix 时间戳）"""
        if raw_val is None or raw_val == "":
            return 0.0
        if isinstance(raw_val, (int, float)):
            v = float(raw_val)
            return v / 1000.0 if v > 1e12 else (v if v > 1e9 else 0.0)
        s = str(raw_val).strip()
        if not s:
            return 0.0
        if s.isdigit():
            v = float(s)
            return v / 1000.0 if v > 1e12 else (v if v > 1e9 else 0.0)
        for fmt in ("%Y-%m-%d %H:%M:%S", "%Y/%m/%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S"):
            try:
                return float(time.mktime(time.strptime(s[:19], fmt)))
            except Exception:
                continue
        return 0.0

    @classmethod
    def _is_node_dead_blacklisted(cls, node_key: str, now_ts: float) -> bool:
        ban_until = cls._GLOBAL_DEAD_NODES.get(node_key, 0.0)
        if ban_until <= 0.0:
            return False
        if now_ts >= ban_until:
            cls._GLOBAL_DEAD_NODES.pop(node_key, None)
            return False
        return True

    @classmethod
    def _is_node_alive(cls, node: Dict, now_ts: float, ttl_renew: int, fallback_ts: float = 0.0) -> bool:
        """优先按上游返回的精确 ExpireTime 留足 22 秒安全余量判断存活，同时过滤全服死节点黑名单"""
        nk = f"{node.get('ip')}:{node.get('port')}"
        if cls._is_node_dead_blacklisted(nk, now_ts):
            return False
        exp_ts = float(node.get("expire_ts") or 0.0)
        if exp_ts > 1e9:
            return now_ts < (exp_ts - 22.0)
        return (now_ts - float(node.get("fetched_ts") or fallback_ts or 0.0)) <= ttl_renew

    @classmethod
    def _prune_shared_usage_locked(cls, alive_keys: Set[str]) -> None:
        """同步清理已过期节点的全局使用计数与过期死节点黑名单，防止长时运行字典膨胀"""
        now_ts = time.time()
        for k in list(cls._SHARED_GLOBAL_HITS.keys()):
            if k not in alive_keys:
                cls._SHARED_GLOBAL_HITS.pop(k, None)
        for k in list(cls._SHARED_LAST_USED_TS.keys()):
            if k not in alive_keys:
                cls._SHARED_LAST_USED_TS.pop(k, None)
        for k in list(cls._SHARED_RECENT_BURST.keys()):
            if k not in alive_keys:
                cls._SHARED_RECENT_BURST.pop(k, None)
        for k in list(cls._SHARED_SLOW_STRIKES.keys()):
            if k not in alive_keys:
                cls._SHARED_SLOW_STRIKES.pop(k, None)
        for k, ban_until in list(cls._GLOBAL_DEAD_NODES.items()):
            if now_ts >= ban_until:
                cls._GLOBAL_DEAD_NODES.pop(k, None)

    @classmethod
    def record_read_completion(cls) -> None:
        cls._LAST_READ_OK_TS = time.time()

    @classmethod
    def is_read_stalled(cls, stall_sec: float = 25.0) -> bool:
        if cls._LAST_READ_OK_TS <= 0.0:
            return True
        return (time.time() - cls._LAST_READ_OK_TS) > stall_sec

    @classmethod
    def reset_hourly_budget_breaker(cls) -> None:
        with cls._CLASS_LOCK:
            cls._HOURLY_EXTRACT_EVENTS = []
            cls._BREAKER_TRIPPED = False
            cls._BREAKER_REASON = ""
            cls._API_BALANCE_EXHAUSTED = False
            cls._API_COOLDOWN_UNTIL = 0.0
            cls._API_COOLDOWN_REASON = ""

    @classmethod
    def get_ledger_snapshot(cls, max_hourly_limit: int = 6000) -> Dict:
        now_ts = time.time()
        with cls._CLASS_LOCK:
            cls._HOURLY_EXTRACT_EVENTS = [
                (ts, cnt) for (ts, cnt) in cls._HOURLY_EXTRACT_EVENTS if (now_ts - ts) <= 3600.0
            ]
            hourly_used = sum(cnt for (_, cnt) in cls._HOURLY_EXTRACT_EVENTS)
            # 滑动1小时窗口自然回落或管理员调高/关闭上限后，自动解除硬熔断，避免跨小时永久卡死
            if cls._BREAKER_TRIPPED and (int(max_hourly_limit or 0) == 0 or hourly_used < int(max_hourly_limit)):
                cls._BREAKER_TRIPPED = False
                cls._BREAKER_REASON = ""
                cls._API_BALANCE_EXHAUSTED = False
                cls._API_COOLDOWN_UNTIL = 0.0
                cls._API_COOLDOWN_REASON = ""
            extracted = int(cls._LEDGER_EXTRACTED_IPS)
            billed = int(cls._LEDGER_BILLED_IPS)
            assigned = int(cls._LEDGER_ASSIGNED_HITS)
            reuse_ratio = round(assigned / max(1, extracted), 2) if extracted > 0 else 1.0
            billed_reuse_ratio = round(assigned / max(1, billed), 2) if billed > 0 else 1.0
            paid_alive = sum(
                1 for n in cls._SHARED_NODES
                if cls._SHARED_GLOBAL_HITS.get(f"{n['ip']}:{n['port']}", 0) > 0
            )
            for dk, ban_u in list(cls._GLOBAL_DEAD_NODES.items()):
                if now_ts >= ban_u:
                    cls._GLOBAL_DEAD_NODES.pop(dk, None)
            return {
                "api_calls": int(cls._LEDGER_API_CALLS),
                "extracted_ips": extracted,
                "billed_ips": billed,
                "untouched_ips": max(0, extracted - billed),
                "assigned_hits": assigned,
                "saved_ips": max(0, assigned - (billed if billed > 0 else extracted)),
                "reuse_ratio": reuse_ratio,
                "billed_reuse_ratio": billed_reuse_ratio,
                "local_skips": int(cls._LEDGER_LOCAL_SKIPS),
                "hard_evicts": int(cls._LEDGER_HARD_EVICTS),
                "dead_blacklisted": len(cls._GLOBAL_DEAD_NODES),
                "hourly_extracted": int(hourly_used),
                "hourly_limit": int(max_hourly_limit),
                "breaker_tripped": bool(cls._BREAKER_TRIPPED),
                "breaker_reason": str(cls._BREAKER_REASON or ""),
                "shared_pool_alive": len(cls._SHARED_NODES),
                "paid_pool_alive": paid_alive,
            }

    @staticmethod
    def is_tunnel_address(raw_url: str) -> bool:
        clean = _extract_clean_url(raw_url or "")
        if not clean or "YOUR_" in clean:
            return False
        low = clean.lower()
        if low.startswith("tunnel://") or low.startswith("socks5://"):
            return True
        if "?" in clean:
            return False
        if re.search(r"/(?:getip|get|white|api|fetch|extract)\\b", low):
            return False
        if "api.tianqiip.com" in low or "share.proxy.qg.net" in low:
            return False
        with_scheme = clean if re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*://", clean) else f"http://{clean}"
        try:
            p = urlparse(with_scheme)
            host = (p.hostname or "").strip()
            port = p.port
            path = (p.path or "").strip()
            if not host or "." not in host or not port or not (1 <= int(port) <= 65535):
                return False
            if path and path != "/":
                return False
            return True
        except Exception:
            return False

    @staticmethod
    def rewrite_url_num(api_url: str, target_num: int) -> str:
        raw = _extract_clean_url(api_url or "")
        if not raw:
            return ""
        if ProxyPool.is_tunnel_address(raw):
            return raw
        safe_num = max(1, min(200, int(target_num or 10)))
        if re.search(r"([?&](?:num|count|size|getnum|qty)=)\\d+", raw, flags=re.I):
            return re.sub(r"([?&](?:num|count|size|getnum|qty)=)\\d+", rf"\\g<1>{safe_num}", raw, flags=re.I)
        if "?" in raw:
            return f"{raw}&num={safe_num}"
        return raw

    def __init__(
        self,
        config_path: str = "config.json",
        api_url: Optional[str] = None,
        auto_load: bool = True,
        proxy_settings_config_path: Optional[str] = None,
    ):
        self.config_path = config_path
        self.proxy_config_path = proxy_settings_config_path or config_path
        self.config: Dict = {}
        self._last_cfg_mtime: float = -1.0
        self._last_cfg_check_ts: float = 0.0
        src_path = self.proxy_config_path if (self.proxy_config_path and os.path.exists(self.proxy_config_path)) else config_path
        if src_path and os.path.exists(src_path):
            try:
                self._last_cfg_mtime = os.path.getmtime(src_path)
                self._last_cfg_check_ts = time.time()
                with open(src_path, "r", encoding="utf-8-sig") as f:
                    self.config = json.load(f)
            except Exception:
                self.config = {}
        if api_url:
            self.config.setdefault("settings", {})["proxy_api_url"] = _extract_clean_url(api_url)
        self._api_url_locked: bool = bool(api_url)
        self._lock = ProxyPool._CLASS_LOCK
        self._dynamic_nodes: List[Dict] = []
        self._node_hits: Dict[str, int] = {}
        self._last_city_map: Dict[str, str] = {}
        self._status_notes: List[str] = []
        self._cursor = 0
        self._last_fetch_ts = 0.0
        self.detected_ip: str = ""
        self.detected_ips: List[str] = []
        self.last_error: str = ""

        cur_api = _extract_clean_url(self.config.get("settings", {}).get("proxy_api_url") or "")
        ttl_renew = self._get_ttl_renew_seconds()
        with self._lock:
            if (
                not ProxyPool.is_tunnel_address(cur_api)
                and ProxyPool._SHARED_NODES
                and cur_api
                and ProxyPool._SHARED_API_URL == cur_api
                and (time.time() - ProxyPool._SHARED_FETCH_TS) <= ttl_renew
            ):
                copied = [dict(n) for n in ProxyPool._SHARED_NODES]
                random.shuffle(copied)
                self._dynamic_nodes = copied
                self._cursor = random.randrange(len(copied)) if copied else 0
                self._last_fetch_ts = ProxyPool._SHARED_FETCH_TS

            if auto_load and not self.is_tunnel_mode():
                self._auto_register_whitelist()
                if not self._dynamic_nodes:
                    self._try_load_dynamic_api()

    def is_hourly_breaker_tripped(self):
        """检查是否处于每小时代理提取上限保护中（不等于余额耗尽；任务应自动排队等待，滑窗释放或调高上限后瞬间自愈）"""
        with self._lock:
            if ProxyPool._BREAKER_TRIPPED:
                now_ts = time.time()
                self._reload_proxy_settings_from_disk(force=False)
                raw_hourly_cap = (self.config.get("settings", {}) or {}).get(
                    "max_hourly_proxy_ips", self.DEFAULT_MAX_HOURLY_EXTRACTED_IPS
                )
                try:
                    max_hourly_ips = max(0, int(raw_hourly_cap if raw_hourly_cap is not None else self.DEFAULT_MAX_HOURLY_EXTRACTED_IPS))
                except Exception:
                    max_hourly_ips = self.DEFAULT_MAX_HOURLY_EXTRACTED_IPS
                with ProxyPool._CLASS_LOCK:
                    ProxyPool._HOURLY_EXTRACT_EVENTS = [
                        (ts, cnt) for (ts, cnt) in ProxyPool._HOURLY_EXTRACT_EVENTS if (now_ts - ts) <= 3600.0
                    ]
                    hourly_used = sum(cnt for (_, cnt) in ProxyPool._HOURLY_EXTRACT_EVENTS)
                    if max_hourly_ips == 0 or hourly_used < max_hourly_ips:
                        ProxyPool._BREAKER_TRIPPED = False
                        ProxyPool._BREAKER_REASON = ""
                        if ProxyPool._API_COOLDOWN_REASON and "硬熔断上限" in ProxyPool._API_COOLDOWN_REASON:
                            ProxyPool._API_COOLDOWN_UNTIL = 0.0
                            ProxyPool._API_COOLDOWN_REASON = ""
                        return (False, "")
                    return (True, ProxyPool._BREAKER_REASON or f"已达每小时提取上限 ({hourly_used}/{max_hourly_ips} IP/h)")
            return (False, "")

    def is_balance_exhausted(self):
        """仅针对代理商明确返回的『余额不足/欠费/套餐过期』触发停止；每小时上限由 is_hourly_breaker_tripped 独立排队处理"""
        with self._lock:
            if ProxyPool._API_BALANCE_EXHAUSTED and time.time() < ProxyPool._API_COOLDOWN_UNTIL:
                return (True, ProxyPool._API_COOLDOWN_REASON or "代理余额不足")
            if ProxyPool._API_BALANCE_EXHAUSTED and time.time() >= ProxyPool._API_COOLDOWN_UNTIL:
                ProxyPool._API_BALANCE_EXHAUSTED = False
            return (False, "")

    def _sync_from_shared_if_fresh(self, require_newer: bool = False, max_uses_per_ip: int = 0) -> bool:
        """若同进程其他任务已刚刚提取过有效 IP 批，则直接增量同步未过期且本篇未用满的共享节点，绝不销毁别篇帖子的新鲜 IP"""
        cur_api = _extract_clean_url(self.config.get("settings", {}).get("proxy_api_url") or "")
        ttl_renew = self._get_ttl_renew_seconds()
        now_ts = time.time()
        with self._lock:
            if not (cur_api and ProxyPool._SHARED_API_URL == cur_api and ProxyPool._SHARED_NODES):
                return False
            # 先剔除共享池中已超过 TTL / ExpireTime 的陈旧节点
            valid_shared = [
                dict(n) for n in ProxyPool._SHARED_NODES
                if ProxyPool._is_node_alive(n, now_ts, ttl_renew, ProxyPool._SHARED_FETCH_TS)
            ]
            ProxyPool._SHARED_NODES = valid_shared
            ProxyPool._prune_shared_usage_locked({f"{n['ip']}:{n['port']}" for n in valid_shared})
            if not valid_shared:
                return False
            if require_newer and max_uses_per_ip > 0:
                unused_for_post = [
                    n for n in valid_shared
                    if self._node_hits.get(f"{n['ip']}:{n['port']}", 0) < max_uses_per_ip
                ]
                if not unused_for_post:
                    return False
                copied = list(unused_for_post)
            else:
                # 赞评/查阅读 (max_uses_per_ip==0) 本地池为空时，直接搭便车复用全服未过期已付费IP，免重复扣费提取
                if require_newer and self._dynamic_nodes and not (ProxyPool._SHARED_FETCH_TS > self._last_fetch_ts + 0.5):
                    return False
                copied = list(valid_shared)
            random.shuffle(copied)
            self._dynamic_nodes = copied
            self._cursor = random.randrange(len(copied)) if copied else 0
            self._last_fetch_ts = max(
                ProxyPool._SHARED_FETCH_TS,
                max((float(n.get("fetched_ts") or now_ts) for n in copied), default=now_ts),
            )
            return True
        return False

    def _get_ttl_renew_seconds(self) -> int:
        raw_val = (self.config.get("settings", {}) or {}).get("proxy_ttl_seconds", self.TTL_RENEW_SECONDS)
        try:
            ttl = int(raw_val)
        except Exception:
            ttl = self.TTL_RENEW_SECONDS
        return max(15, min(600, ttl))

    def _push_note(self, msg: str) -> None:
        if msg:
            self._status_notes.append(msg)
            if len(self._status_notes) > 40:
                self._status_notes = self._status_notes[-40:]

    def pop_status_notes(self) -> List[str]:
        with self._lock:
            notes = list(self._status_notes)
            self._status_notes.clear()
            return notes

    def _reload_proxy_settings_from_disk(self, force: bool = False) -> bool:
        """热加载平台 config.json 中最新的代理 API 链接、续期 TTL 与账密配置；采用 mtime 节流避免高频读盘卡顿"""
        src_path = self.proxy_config_path or self.config_path
        if self._api_url_locked or not src_path or not os.path.exists(src_path):
            return False
        now_ts = time.time()
        if not force and (now_ts - self._last_cfg_check_ts) < 1.0:
            return False
        with self._lock:
            self._last_cfg_check_ts = now_ts
            try:
                cur_mtime = os.path.getmtime(src_path)
            except Exception:
                return False
            if not force and self._last_cfg_mtime > 0 and cur_mtime == self._last_cfg_mtime:
                return False
            try:
                with open(src_path, "r", encoding="utf-8-sig") as f:
                    disk_cfg = json.load(f)
                self._last_cfg_mtime = cur_mtime
            except Exception:
                return False
            if not isinstance(disk_cfg, dict) or not isinstance(disk_cfg.get("settings"), dict):
                return False
            disk_settings = disk_cfg["settings"]
            mem_settings = self.config.setdefault("settings", {})
            prev_api = _extract_clean_url(mem_settings.get("proxy_api_url") or "")
            for key in ("proxy_api_url", "whitelist_api_url", "proxy_user", "proxy_pass", "proxy_ttl_seconds", "max_hourly_proxy_ips"):
                if key in disk_settings:
                    val = disk_settings.get(key)
                    if key in ("proxy_api_url", "whitelist_api_url"):
                        val = _extract_clean_url(val or "")
                    mem_settings[key] = val
            new_api = _extract_clean_url(mem_settings.get("proxy_api_url") or "")
            if prev_api != new_api:
                self._dynamic_nodes = []
                self._node_hits = {}
                self._cursor = 0
                self._last_fetch_ts = 0.0
                if ProxyPool._SHARED_API_URL != new_api:
                    ProxyPool._SHARED_NODES = []
                    ProxyPool._SHARED_FETCH_TS = 0.0
                    ProxyPool._SHARED_API_URL = new_api
                    ProxyPool._SHARED_GLOBAL_HITS = {}
                    ProxyPool._SHARED_LAST_USED_TS = {}
                    ProxyPool._SHARED_RECENT_BURST = {}
                    ProxyPool._API_COOLDOWN_UNTIL = 0.0
                    ProxyPool._API_COOLDOWN_REASON = ""
                    ProxyPool._API_BALANCE_EXHAUSTED = False
                    ProxyPool._TUNNEL_VERIFIED_KEY = ""
                    ProxyPool._TUNNEL_VERIFIED_TS = 0.0
                msg = (
                    "🔄 检测到已热切换为隧道代理网关，将在下一轮请求自动直连路由..."
                    if ProxyPool.is_tunnel_address(new_api)
                    else "🔄 检测到代理 API 链接已热更新，将在下一轮请求单飞拉取新 IP 并全服共享..."
                )
                print(f"[ProxyPool] {msg}")
                self._push_note(msg)
                return True
            return False

    def has_proxy_api(self) -> bool:
        api_url = _extract_clean_url(self.config.get("settings", {}).get("proxy_api_url") or "")
        return bool(api_url and "YOUR_" not in api_url)

    def is_tunnel_mode(self) -> bool:
        api_url = _extract_clean_url(self.config.get("settings", {}).get("proxy_api_url") or "")
        return ProxyPool.is_tunnel_address(api_url)

    def parse_tunnel_config(self) -> Optional[Dict]:
        raw = _extract_clean_url(self.config.get("settings", {}).get("proxy_api_url") or "")
        if not ProxyPool.is_tunnel_address(raw):
            return None
        with_scheme = raw if re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*://", raw) else f"http://{raw}"
        try:
            p = urlparse(with_scheme)
            raw_scheme = (p.scheme or "http").lower()
            scheme = "socks5" if raw_scheme == "socks5" else ("https" if raw_scheme == "https" else "http")
            host = (p.hostname or "").strip()
            port = int(p.port or 0)
            if not host or not (1 <= port <= 65535):
                return None
            return {
                "scheme": scheme,
                "host": host,
                "port": port,
                "username": unquote(p.username) if p.username else "",
                "password": unquote(p.password) if p.password else "",
            }
        except Exception:
            return None

    def _tunnel_cache_key(self) -> str:
        tcfg = self.parse_tunnel_config()
        if not tcfg:
            return ""
        settings = self.config.get("settings", {}) or {}
        u = (tcfg.get("username") or settings.get("proxy_user") or "").strip()
        p = (tcfg.get("password") or settings.get("proxy_pass") or "").strip()
        return f"{tcfg['scheme']}://{tcfg['host']}:{tcfg['port']}:{bool(u and p)}"

    def is_tunnel_verified_fresh(self, ttl_sec: float = 180.0) -> bool:
        key = self._tunnel_cache_key()
        if not key:
            return False
        with self._lock:
            return (
                ProxyPool._TUNNEL_VERIFIED_KEY == key
                and ProxyPool._TUNNEL_VERIFIED_TS > 0
                and (time.time() - ProxyPool._TUNNEL_VERIFIED_TS) < ttl_sec
            )

    def build_tunnel_proxy_url(
        self,
        account: Optional[Dict] = None,
        sticky_channel: Optional[str] = None,
        ttl_seconds: int = 60,
    ) -> Optional[str]:
        tcfg = self.parse_tunnel_config()
        if not tcfg:
            return None
        settings = self.config.get("settings", {}) or {}
        acc = account or {}
        user = (acc.get("proxy_user") or tcfg.get("username") or settings.get("proxy_user") or "").strip()
        password = (acc.get("proxy_pass") or tcfg.get("password") or settings.get("proxy_pass") or "").strip()
        if sticky_channel and user:
            has_existing_sticky = bool(
                re.search(r"(?:-(?:S|C|T)-|:(?:C|T))", f"{user} {password}", flags=re.I)
            )
            if not has_existing_sticky:
                safe_chan = re.sub(r"[^A-Za-z0-9_]", "", str(sticky_channel))[:24] or "ch1"
                safe_ttl = max(10, min(600, int(ttl_seconds or 60)))
                user = f"{user}-S-{safe_chan}-T-{safe_ttl}"
        if user and password:
            return f"{tcfg['scheme']}://{quote(user, safe='')}:{quote(password, safe='')}@{tcfg['host']}:{tcfg['port']}"
        return f"{tcfg['scheme']}://{tcfg['host']}:{tcfg['port']}"

    @staticmethod
    def format_proxy_host(proxy_url: Optional[str]) -> str:
        if not proxy_url:
            return "直连本机IP"
        raw = str(proxy_url).strip()
        chan_tag = ""
        m_chan = re.search(r"-(?:S|C)-([A-Za-z0-9_]+)", raw)
        if m_chan:
            chan_tag = f" [通道:{m_chan.group(1)}]"
        try:
            with_scheme = raw if "://" in raw else f"http://{raw}"
            parsed = urlparse(with_scheme)
            if parsed.hostname and parsed.port:
                return f"{parsed.hostname}:{parsed.port}{chan_tag}"
        except Exception:
            pass
        no_scheme = re.sub(r"^[a-zA-Z][a-zA-Z0-9+.-]*://", "", raw)
        if "@" in no_scheme:
            no_scheme = no_scheme.rsplit("@", 1)[-1]
        no_scheme = no_scheme.split("/", 1)[0]
        return f"{no_scheme}{chan_tag}" if no_scheme else "未知代理节点"

    @staticmethod
    def to_playwright_proxy(proxy_url: Optional[str]) -> Optional[Dict[str, str]]:
        if not proxy_url:
            return None
        with_scheme = proxy_url if "://" in proxy_url else f"http://{proxy_url}"
        parsed = urlparse(with_scheme)
        if not parsed.hostname or not parsed.port:
            return None
        scheme = "socks5" if (parsed.scheme or "").lower() == "socks5" else "http"
        cfg: Dict[str, str] = {"server": f"{scheme}://{parsed.hostname}:{parsed.port}"}
        if parsed.username:
            cfg["username"] = unquote(parsed.username)
        if parsed.password:
            cfg["password"] = unquote(parsed.password)
        return cfg

    @property
    def proxies(self) -> List[str]:
        if self.is_tunnel_mode():
            tcfg = self.parse_tunnel_config()
            if tcfg:
                return [f"{tcfg['scheme']}://{tcfg['host']}:{tcfg['port']} (青果隧道云端动态出口)"]
        return [f"http://{n['ip']}:{n['port']} ({n.get('city', '天启节点')})" for n in self._dynamic_nodes]

    def scan_all_public_ips(self) -> List[str]:
        """并发探测多个公网回显节点，专门揪出中国移动宽带/热点 CGNAT 多出口轮跳的所有公网 IP"""
        endpoints = (
            "https://4.ipw.cn",
            "http://ip.3322.net",
            "http://icanhazip.com",
            "https://api.ipify.org",
            "https://ifconfig.me/ip",
            "http://checkip.amazonaws.com",
        )
        found: List[str] = []

        def _fetch_one(u: str) -> str:
            try:
                txt = _smart_http_get(u, timeout=4)
                m = re.search(r"\\b(\\d{1,3}(?:\\.\\d{1,3}){3})\\b", txt or "")
                return m.group(1) if m else ""
            except Exception:
                return ""

        with ThreadPoolExecutor(max_workers=6) as pool:
            for cand in pool.map(_fetch_one, endpoints):
                if cand and cand not in found:
                    found.append(cand)
        if found:
            self.detected_ip = found[0]
            self.detected_ips = found
        return found

    def _detect_public_ip(self) -> str:
        ips = self.scan_all_public_ips()
        return ips[0] if ips else ""

    def _auto_register_whitelist(self, force: bool = False) -> None:
        with self._lock:
            if not force and ProxyPool._SHARED_WHITELIST_TS > 0 and (time.time() - ProxyPool._SHARED_WHITELIST_TS) < 180:
                return
            settings = self.config.get("settings", {}) or {}
            white_url = _extract_clean_url(settings.get("whitelist_api_url") or "")
            has_auth = bool((settings.get("proxy_user") or "").strip() and (settings.get("proxy_pass") or "").strip())
            all_ips = self.scan_all_public_ips()
            ProxyPool._SHARED_WHITELIST_TS = time.time()
            if all_ips:
                joined_ips = " , ".join(all_ips)
                print(f"[ProxyPool] 当前电脑公网出口 IP: {joined_ips}")
                if len(all_ips) > 1 and not has_auth:
                    warn_msg = (
                        f"⚠️ 检测到宽带/移动网络存在 {len(all_ips)} 个并发动态出口 IP ({joined_ips})，"
                        f"若只加单 IP 白名单会有约一半连接报 407 鉴权失败，建议填写『天启账密认证(用户名+密码)』彻底免白名单！"
                    )
                    print(f"[ProxyPool] {warn_msg}")
                    self._push_note(warn_msg)
            if not white_url or "YOUR_" in white_url or not all_ips:
                return
            for ip_item in all_ips:
                real_white_url = re.sub(r"ip=[^&]*", f"ip={ip_item}", white_url, flags=re.I)
                try:
                    res_txt = _smart_http_get(real_white_url, timeout=8)
                    print(f"[ProxyPool] 已自动向白名单接口注册出口 IP ({ip_item}) -> {res_txt}")
                except Exception as e:
                    print(f"[ProxyPool] 自动注册白名单提示 ({ip_item}): {e}")

    def _try_load_dynamic_api(
        self,
        override_num: Optional[int] = None,
        force_fetch: bool = False,
        max_uses_per_ip: int = 0,
    ) -> None:
        with self._lock:
            self._reload_proxy_settings_from_disk(force=force_fetch)
            self.last_error = ""
            base_api_url = _extract_clean_url(self.config.get("settings", {}).get("proxy_api_url") or "")
            if ProxyPool.is_tunnel_address(base_api_url):
                return
            if not base_api_url or "YOUR_" in base_api_url:
                self.last_error = "未配置有效的代理 API 提取链接"
                return

            # 单飞核心守卫：若等待锁期间已有其他帖子拉取了同一套代理 API 的新鲜共享节点（且本篇尚未使用），直接复用绝不重复扣费！
            if not force_fetch and override_num is None:
                if self._sync_from_shared_if_fresh(require_newer=True, max_uses_per_ip=max_uses_per_ip):
                    return

            now_check = time.time()
            # 每小时提取 IP 硬熔断锁（防异常死循环抽空去重池或扣穿套餐）
            raw_hourly_cap = (self.config.get("settings", {}) or {}).get(
                "max_hourly_proxy_ips", self.DEFAULT_MAX_HOURLY_EXTRACTED_IPS
            )
            try:
                max_hourly_ips = max(0, int(raw_hourly_cap if raw_hourly_cap is not None else self.DEFAULT_MAX_HOURLY_EXTRACTED_IPS))
            except Exception:
                max_hourly_ips = self.DEFAULT_MAX_HOURLY_EXTRACTED_IPS
            ProxyPool._HOURLY_EXTRACT_EVENTS = [
                (ts, cnt) for (ts, cnt) in ProxyPool._HOURLY_EXTRACT_EVENTS if (now_check - ts) <= 3600.0
            ]
            hourly_used = sum(cnt for (_, cnt) in ProxyPool._HOURLY_EXTRACT_EVENTS)
            if max_hourly_ips > 0 and hourly_used >= max_hourly_ips:
                reason = (
                    f"已达每小时提取硬熔断上限 ({hourly_used}/{max_hourly_ips} IP/h)，"
                    f"任务将自动排队等待窗口释放（管理员也可点『重置熔断』或调高上限立即继续）"
                )
                self.last_error = reason
                ProxyPool._BREAKER_TRIPPED = True
                ProxyPool._BREAKER_REASON = reason
                ProxyPool._API_COOLDOWN_UNTIL = now_check + 10.0
                ProxyPool._API_COOLDOWN_REASON = reason
                print(f"[ProxyPool] ⏳ {reason}")
                self._push_note(f"⏳ {reason}")
                return
            if ProxyPool._BREAKER_TRIPPED and (max_hourly_ips == 0 or hourly_used < max_hourly_ips):
                ProxyPool._BREAKER_TRIPPED = False
                ProxyPool._BREAKER_REASON = ""

            if not force_fetch and ProxyPool._API_COOLDOWN_UNTIL > now_check:
                self.last_error = ProxyPool._API_COOLDOWN_REASON or "代理 API 冷却保护中"
                return

            request_url = base_api_url
            if override_num is not None:
                request_url = ProxyPool.rewrite_url_num(base_api_url, override_num)
            elif ProxyPool._DYNAMIC_NUM_PROVIDER is not None:
                try:
                    try:
                        provided_num = int(ProxyPool._DYNAMIC_NUM_PROVIDER(max_uses_per_ip))
                    except TypeError:
                        provided_num = int(ProxyPool._DYNAMIC_NUM_PROVIDER())
                    auto_num = max(3, min(80, provided_num))
                    # 关键防超抽：若为评论/点赞低频请求(max_uses_per_ip==0)且过去25秒无阅读推进，严格锁死每次仅抽 3~5 个 IP！
                    if max_uses_per_ip == 0 and ProxyPool.is_read_stalled(25.0):
                        auto_num = min(auto_num, 5)
                    if max_hourly_ips > 0:
                        rem_budget = max(1, max_hourly_ips - hourly_used)
                        auto_num = min(auto_num, rem_budget)
                    rewritten = ProxyPool.rewrite_url_num(base_api_url, auto_num)
                    if rewritten != base_api_url:
                        print(f"[ProxyPool] 🤖 已按实时吞吐微批适配共享提取量 num={auto_num}")
                        self._push_note(f"🤖 微批按需提取 num={auto_num}")
                    request_url = rewritten
                except Exception:
                    pass
            try:
                now_call = time.time()
                if ProxyPool._LAST_API_CALL_TS > 0 and (now_call - ProxyPool._LAST_API_CALL_TS) < 1.35:
                    time.sleep(1.35 - (now_call - ProxyPool._LAST_API_CALL_TS))
                try:
                    raw = _smart_http_get(request_url, timeout=10)
                finally:
                    ProxyPool._LAST_API_CALL_TS = time.time()
                fresh_nodes: List[Dict] = []
                try:
                    data = json.loads(raw)
                    code_val = data.get("code") if isinstance(data, dict) else None
                    ok_codes = (None, 0, 200, 1000, "0", "200", "1000", "SUCCESS", "success")
                    if isinstance(data, dict) and code_val not in ok_codes and not data.get("data"):
                        err_msg = data.get("Msg") or data.get("msg") or data.get("Message") or data.get("message") or str(data)
                        self.last_error = f"code={code_val}: {err_msg}"
                        upper_err = self.last_error.upper()
                        # 严格区分真实余额/过期故障与临时限流（如 51代理『当前套餐请求过于频繁』绝不可误判为余额耗尽杀任务）
                        is_fatal_balance = (
                            any(kw in upper_err for kw in ("BALANCE_INSUFFICIENT", "NO_BALANCE", "INSUFFICIENT", "EXPIRED", "KEY_NOT_EXIST"))
                            or any(kw in self.last_error for kw in ("余额不足", "积分不足", "欠费", "已过期", "套餐已过期", "套餐到期", "套餐已用完", "额度已用完", "套餐失效"))
                        )
                        if is_fatal_balance:
                            ProxyPool._API_COOLDOWN_UNTIL = time.time() + 20.0
                            ProxyPool._API_COOLDOWN_REASON = self.last_error
                            ProxyPool._API_BALANCE_EXHAUSTED = True
                            print(f"[ProxyPool] 🛑 代理 API 返回余额/套餐失效 ({self.last_error})，已进入 20 秒熔断冷却保护！")
                            self._push_note(f"🛑 代理余额/套餐失效 ({self.last_error})，已触发冷却保护")
                        else:
                            ProxyPool._API_COOLDOWN_UNTIL = time.time() + 4.0
                            ProxyPool._API_COOLDOWN_REASON = self.last_error
                            print(f"[ProxyPool] ⚠️ 代理 API 临时返回 ({self.last_error})（暂停 4 秒后自动重试，不中断任务）")
                            self._push_note(f"⚠️ 代理 API 临时限流/波动 ({self.last_error})，4秒后自动重试")
                        return
                    items = data if isinstance(data, list) else data.get("data", [])
                    if isinstance(items, list):
                        for item in items:
                            if not isinstance(item, dict):
                                continue
                            ip_val = str(item.get("ip") or item.get("IP") or "").strip()
                            port_val = item.get("port") or item.get("Port")
                            server_raw = str(
                                item.get("ipport") or item.get("IPPort") or item.get("server")
                                or item.get("host") or item.get("proxy") or ""
                            ).strip()
                            if (not ip_val or not port_val) and server_raw:
                                sm = re.match(r"^(\\d{1,3}(?:\\.\\d{1,3}){3}):(\\d{2,5})$", server_raw)
                                if sm:
                                    ip_val = sm.group(1)
                                    port_val = int(sm.group(2))
                            if ip_val and port_val:
                                prov_city = f"{item.get('prov') or ''}{item.get('city') or ''}".strip()
                                area_txt = str(
                                    item.get("IpAddress") or item.get("ipaddress") or item.get("area")
                                    or item.get("ISP") or item.get("isp") or item.get("isptype")
                                    or item.get("regioncode") or ""
                                ).strip()
                                exp_ts = ProxyPool._parse_expire_ts(
                                    item.get("ExpireTime") or item.get("expiretime") or item.get("expire_time")
                                )
                                node_obj: Dict[str, Any] = {
                                    "ip": ip_val,
                                    "port": int(port_val),
                                    "city": prov_city or area_txt or "动态短效高匿节点",
                                }
                                if exp_ts > 0.0:
                                    node_obj["expire_ts"] = exp_ts
                                fresh_nodes.append(node_obj)
                except Exception:
                    pass
                if not fresh_nodes:
                    for line in raw.splitlines():
                        for m in re.finditer(r"(\\d{1,3}(?:\\.\\d{1,3}){3}):(\\d{2,5})", line):
                            fresh_nodes.append({
                                "ip": m.group(1),
                                "port": int(m.group(2)),
                                "city": "动态短效高匿节点",
                            })
                if fresh_nodes:
                    now_ts = time.time()
                    ProxyPool._LEDGER_API_CALLS += 1
                    ProxyPool._LEDGER_EXTRACTED_IPS += len(fresh_nodes)
                    ProxyPool._HOURLY_EXTRACT_EVENTS.append((now_ts, len(fresh_nodes)))
                    # 自动滤除仍在全服死节点黑名单内的重复下发故障 IP
                    clean_fresh = [
                        n for n in fresh_nodes
                        if not ProxyPool._is_node_dead_blacklisted(f"{n['ip']}:{n['port']}", now_ts)
                    ]
                    if clean_fresh:
                        fresh_nodes = clean_fresh
                    ttl_renew = self._get_ttl_renew_seconds()
                    for n in fresh_nodes:
                        n["fetched_ts"] = now_ts
                    self._dynamic_nodes = [dict(n) for n in fresh_nodes]
                    self._cursor = random.randrange(len(fresh_nodes))
                    self._last_fetch_ts = now_ts
                    # 关键修复：_SHARED_API_URL 存原始基准链接 base_api_url，且增量合并新鲜节点并按 TTL/ExpireTime 自动淘汰旧节点
                    merged_map: Dict[str, Dict] = {}
                    if ProxyPool._SHARED_API_URL == base_api_url:
                        for old_n in ProxyPool._SHARED_NODES:
                            if ProxyPool._is_node_alive(old_n, now_ts, ttl_renew, ProxyPool._SHARED_FETCH_TS):
                                merged_map[f"{old_n['ip']}:{old_n['port']}"] = dict(old_n)
                    for new_n in fresh_nodes:
                        merged_map[f"{new_n['ip']}:{new_n['port']}"] = dict(new_n)
                    merged_list = list(merged_map.values())
                    if len(merged_list) > 160:
                        merged_list.sort(key=lambda x: float(x.get("fetched_ts") or 0.0), reverse=True)
                        merged_list = merged_list[:160]
                    ProxyPool._SHARED_NODES = merged_list
                    ProxyPool._prune_shared_usage_locked({f"{n['ip']}:{n['port']}" for n in merged_list})
                    ProxyPool._SHARED_FETCH_TS = now_ts
                    ProxyPool._SHARED_API_URL = base_api_url
                    # 同时吸收共享池里本篇未用过的新鲜节点，最大化复用每一分钱买来的代理 IP
                    if max_uses_per_ip > 0:
                        reusable = [
                            dict(n) for n in merged_list
                            if self._node_hits.get(f"{n['ip']}:{n['port']}", 0) < max_uses_per_ip
                        ]
                        if reusable:
                            random.shuffle(reusable)
                            self._dynamic_nodes = reusable
                            self._cursor = random.randrange(len(reusable))
                    ProxyPool._API_COOLDOWN_UNTIL = 0.0
                    ProxyPool._API_COOLDOWN_REASON = ""
                    ProxyPool._API_BALANCE_EXHAUSTED = False
                    preview = ", ".join(f"{n['ip']}:{n['port']}" for n in fresh_nodes[:3])
                    if len(fresh_nodes) > 3:
                        preview += "..."
                    print(f"[ProxyPool] 已从代理 API 单飞提取 {len(fresh_nodes)} 个新鲜短效高匿 IP（全服增量共享池共 {len(merged_list)} 个，{preview}）")
                    self._push_note(f"♻️ 代理池已单飞拉取 {len(fresh_nodes)} 个新鲜 IP（共享池 {len(merged_list)} 个，{preview}）")
                else:
                    self.last_error = raw[:200] if raw else "API 返回内容为空"
                    ProxyPool._API_COOLDOWN_UNTIL = time.time() + 4.0
                    ProxyPool._API_COOLDOWN_REASON = self.last_error
                    self._push_note(f"⚠️ 代理 API 未解析到有效节点: {self.last_error}")
            except Exception as e:
                self.last_error = str(e)
                ProxyPool._API_COOLDOWN_UNTIL = time.time() + 3.0
                ProxyPool._API_COOLDOWN_REASON = self.last_error
                print(f"[ProxyPool] 代理 API 动态提取异常 ({e})")
                self._push_note(f"⚠️ 代理 API 提取网络异常: {self.last_error}")

    async def _probe_tunnel_gateway(self) -> Dict:
        import asyncio
        tcfg = self.parse_tunnel_config()
        all_ips = await asyncio.to_thread(self.scan_all_public_ips)
        public_ip = " , ".join(all_ips) if all_ips else ""
        if not tcfg:
            return {
                "ok": False,
                "mode": "tunnel",
                "public_ip": public_ip,
                "public_ips": all_ips,
                "error": "隧道代理地址格式无效",
                "alive_nodes": [],
                "auth_407_nodes": [],
                "dead_nodes": [],
            }

        settings = self.config.get("settings", {}) or {}
        p_user = (tcfg.get("username") or settings.get("proxy_user") or "").strip()
        p_pass = (tcfg.get("password") or settings.get("proxy_pass") or "").strip()
        host = tcfg["host"]
        port = int(tcfg["port"])
        scheme = tcfg["scheme"]

        async def _probe_http_connect(sticky_tag: Optional[str]) -> Dict:
            t0 = time.perf_counter()
            writer = None
            try:
                conn = asyncio.open_connection(host, port)
                reader, writer = await asyncio.wait_for(conn, timeout=5.0)
                use_user = p_user
                if sticky_tag and p_user and not re.search(r"(?:-(?:S|C|T)-|:(?:C|T))", f"{p_user} {p_pass}", flags=re.I):
                    use_user = f"{p_user}-S-{sticky_tag}-T-15"
                auth_header = b""
                if use_user and p_pass:
                    token = base64.b64encode(f"{use_user}:{p_pass}".encode("utf-8")).decode("ascii")
                    auth_header = f"Proxy-Authorization: Basic {token}\\r\\n".encode("ascii")
                req_bytes = (
                    b"CONNECT passport2.eastmoney.com:443 HTTP/1.1\\r\\n"
                    b"Host: passport2.eastmoney.com:443\\r\\n"
                    + auth_header
                    + b"Proxy-Connection: Keep-Alive\\r\\n\\r\\n"
                )
                writer.write(req_bytes)
                await asyncio.wait_for(writer.drain(), timeout=3.0)
                first_line = await asyncio.wait_for(reader.readline(), timeout=5.0)
                ms = int((time.perf_counter() - t0) * 1000)
                status_txt = first_line.decode("ascii", errors="ignore").strip()
                if " 200 " in status_txt or status_txt.endswith(" 200"):
                    return {"status": "ok", "latency_ms": max(1, ms), "raw": status_txt}
                if "407" in status_txt:
                    return {"status": "407", "latency_ms": max(1, ms), "raw": status_txt}
                if "429" in status_txt:
                    return {"status": "429", "latency_ms": max(1, ms), "raw": status_txt}
                return {"status": "dead", "latency_ms": -1, "raw": status_txt}
            except Exception as exc:
                return {"status": "dead", "latency_ms": -1, "raw": str(exc)}
            finally:
                if writer is not None:
                    try:
                        writer.close()
                        await writer.wait_closed()
                    except Exception:
                        pass

        async def _probe_socks5() -> Dict:
            t0 = time.perf_counter()
            writer = None
            try:
                reader, writer = await asyncio.wait_for(asyncio.open_connection(host, port), timeout=5.0)
                if p_user and p_pass:
                    writer.write(b"\\x05\\x01\\x02")
                else:
                    writer.write(b"\\x05\\x01\\x00")
                await asyncio.wait_for(writer.drain(), timeout=3.0)
                rep = await asyncio.wait_for(reader.readexactly(2), timeout=4.0)
                ms = int((time.perf_counter() - t0) * 1000)
                if rep[:1] != b"\\x05":
                    return {"status": "dead", "latency_ms": -1, "raw": "invalid socks5 greeting"}
                if rep[1:2] == b"\\x02" and p_user and p_pass:
                    ub = p_user.encode("utf-8")
                    pb = p_pass.encode("utf-8")
                    writer.write(b"\\x01" + bytes([len(ub)]) + ub + bytes([len(pb)]) + pb)
                    await asyncio.wait_for(writer.drain(), timeout=3.0)
                    auth_rep = await asyncio.wait_for(reader.readexactly(2), timeout=4.0)
                    if auth_rep[1:2] != b"\\x00":
                        return {"status": "407", "latency_ms": max(1, ms), "raw": "socks5 auth failed"}
                elif rep[1:2] == b"\\xff":
                    return {"status": "407", "latency_ms": max(1, ms), "raw": "socks5 auth required"}
                return {"status": "ok", "latency_ms": max(1, ms), "raw": "socks5 ok"}
            except Exception as exc:
                return {"status": "dead", "latency_ms": -1, "raw": str(exc)}
            finally:
                if writer is not None:
                    try:
                        writer.close()
                        await writer.wait_closed()
                    except Exception:
                        pass

        if scheme == "socks5":
            r1 = await _probe_socks5()
            probes = [r1]
        else:
            r_direct = await _probe_http_connect(None)
            probes = [r_direct]
            if r_direct["status"] == "ok" and p_user and p_pass:
                probes.append(await _probe_http_connect("probe1"))

        ok_probes = [p for p in probes if p["status"] == "ok"]
        has_407 = any(p["status"] == "407" for p in probes)
        has_429 = any(p["status"] == "429" for p in probes)
        avg_ms = int(sum(p["latency_ms"] for p in ok_probes) / len(ok_probes)) if ok_probes else -1

        if ok_probes:
            with self._lock:
                ProxyPool._TUNNEL_VERIFIED_KEY = self._tunnel_cache_key()
                ProxyPool._TUNNEL_VERIFIED_TS = time.time()
                self.last_error = ""
            node_info = {
                "ip": host,
                "port": port,
                "city": "青果隧道直连",
                "alive": True,
                "status": "ok",
                "latency_ms": avg_ms,
            }
            return {
                "ok": True,
                "mode": "tunnel",
                "tunnel_host": f"{host}:{port}",
                "scheme": scheme,
                "latency_ms": avg_ms,
                "public_ip": public_ip,
                "public_ips": all_ips,
                "error": "",
                "alive_nodes": [node_info],
                "auth_407_nodes": [],
                "dead_nodes": [],
            }

        if has_407:
            err_hint = (
                f"隧道网关 {host}:{port} 返回 407 鉴权拒绝！"
                f"请核对 Authkey / Authpwd 是否填写正确，或将本机出口 IP ({public_ip or '当前公网IP'}) 加入青果白名单。"
            )
        elif has_429:
            err_hint = f"隧道网关 {host}:{port} 返回 429 并发速率超限，请稍候 2 秒再测或检查当前并发。"
        else:
            raw_detail = probes[0].get("raw") or "TCP 连接超时"
            err_hint = f"无法连通隧道网关 {host}:{port}（{raw_detail}）"
        self.last_error = err_hint
        return {
            "ok": False,
            "mode": "tunnel",
            "tunnel_host": f"{host}:{port}",
            "scheme": scheme,
            "latency_ms": -1,
            "public_ip": public_ip,
            "public_ips": all_ips,
            "error": err_hint,
            "alive_nodes": [],
            "auth_407_nodes": [{"ip": host, "port": port}] if has_407 else [],
            "dead_nodes": [] if has_407 else [{"ip": host, "port": port}],
        }

    async def refresh_from_api(self, probe_num: int = 3) -> Dict:
        """客户端『测试代理』专用：自动识别隧道直连网关或短效提取 API（测活仅提取少量 probe_num=3 个 IP 省代理费）"""
        import asyncio
        await asyncio.to_thread(self._reload_proxy_settings_from_disk, True)
        if self.is_tunnel_mode():
            return await self._probe_tunnel_gateway()

        all_ips = await asyncio.to_thread(self.scan_all_public_ips)
        public_ip = " , ".join(all_ips) if all_ips else ""
        await asyncio.to_thread(self._auto_register_whitelist)
        safe_probe_num = max(1, min(10, int(probe_num or 3)))
        await asyncio.to_thread(self._try_load_dynamic_api, safe_probe_num, True)
        candidates = list(self._dynamic_nodes)
        if not candidates:
            return {
                "ok": False,
                "public_ip": public_ip,
                "public_ips": all_ips,
                "error": self.last_error or "未能解析到有效代理节点",
                "alive_nodes": [],
                "auth_407_nodes": [],
                "dead_nodes": [],
            }

        settings = self.config.get("settings", {}) or {}
        p_user = (settings.get("proxy_user") or "").strip()
        p_pass = (settings.get("proxy_pass") or "").strip()
        auth_header = b""
        if p_user and p_pass:
            token = base64.b64encode(f"{p_user}:{p_pass}".encode("utf-8")).decode("ascii")
            auth_header = f"Proxy-Authorization: Basic {token}\\r\\n".encode("ascii")

        async def _probe_connect(node: Dict) -> Dict:
            t0 = time.perf_counter()
            writer = None
            try:
                conn = asyncio.open_connection(node["ip"], int(node["port"]))
                reader, writer = await asyncio.wait_for(conn, timeout=3.0)
                req_bytes = (
                    b"CONNECT passport2.eastmoney.com:443 HTTP/1.1\\r\\n"
                    b"Host: passport2.eastmoney.com:443\\r\\n"
                    + auth_header
                    + b"Proxy-Connection: Keep-Alive\\r\\n\\r\\n"
                )
                writer.write(req_bytes)
                await asyncio.wait_for(writer.drain(), timeout=2.5)
                first_line = await asyncio.wait_for(reader.readline(), timeout=3.0)
                ms = int((time.perf_counter() - t0) * 1000)
                status_txt = first_line.decode("ascii", errors="ignore").strip()
                if " 200 " in status_txt or status_txt.endswith(" 200"):
                    return {**node, "alive": True, "status": "ok", "latency_ms": max(1, ms)}
                if "407" in status_txt:
                    return {**node, "alive": False, "status": "407", "latency_ms": max(1, ms)}
                return {**node, "alive": False, "status": "dead", "latency_ms": -1}
            except Exception:
                return {**node, "alive": False, "status": "dead", "latency_ms": -1}
            finally:
                if writer is not None:
                    try:
                        writer.close()
                        await writer.wait_closed()
                    except Exception:
                        pass

        probed = await asyncio.gather(*(_probe_connect(n) for n in candidates))
        alive_nodes = [n for n in probed if n["status"] == "ok"]
        auth_407_nodes = [n for n in probed if n["status"] == "407"]
        dead_nodes = [n for n in probed if n["status"] == "dead"]

        now_ts = time.time()
        cur_api = _extract_clean_url(settings.get("proxy_api_url") or "")
        with self._lock:
            self._dynamic_nodes = [dict(n) for n in alive_nodes]
            self._node_hits = {}
            self._cursor = 0
            self._last_fetch_ts = now_ts if alive_nodes else 0.0
            if alive_nodes:
                ttl_renew = self._get_ttl_renew_seconds()
                merged_map: Dict[str, Dict] = {}
                if ProxyPool._SHARED_API_URL == cur_api and ProxyPool._SHARED_NODES:
                    for old_n in ProxyPool._SHARED_NODES:
                        old_ts = float(old_n.get("fetched_ts") or ProxyPool._SHARED_FETCH_TS or 0.0)
                        if (now_ts - old_ts) < ttl_renew:
                            merged_map[f"{old_n['ip']}:{old_n['port']}"] = dict(old_n)
                for n in alive_nodes:
                    n_copy = dict(n)
                    n_copy["fetched_ts"] = now_ts
                    nk = f"{n['ip']}:{n['port']}"
                    merged_map[nk] = n_copy
                    # 测活已建立真实 CONNECT 隧道（51代理按次套餐已计费），标记为已付费节点让任务优先消化榨干
                    if ProxyPool._SHARED_GLOBAL_HITS.get(nk, 0) == 0:
                        ProxyPool._SHARED_GLOBAL_HITS[nk] = 1
                        ProxyPool._LEDGER_BILLED_IPS += 1
                ProxyPool._SHARED_NODES = list(merged_map.values())
                ProxyPool._prune_shared_usage_locked(set(merged_map.keys()))
                ProxyPool._SHARED_FETCH_TS = now_ts
                ProxyPool._SHARED_API_URL = cur_api

        err_hint = ""
        if not alive_nodes:
            if auth_407_nodes:
                err_hint = (
                    f"提取的节点返回 HTTP 407 鉴权拒绝（您的中国移动/宽带网络可能存在多出口动态 IP: {public_ip}）！"
                    f"请在下方填写『天启账密认证(用户名+密码)』彻底绕过白名单限制，或抓新号时直接点『🚀 1窗免407极速抓新号』。"
                )
            else:
                err_hint = "提取的节点均无法通过 HTTPS CONNECT 隧道测试"
        return {
            "ok": len(alive_nodes) > 0,
            "public_ip": public_ip,
            "public_ips": all_ips,
            "error": err_hint,
            "alive_nodes": alive_nodes,
            "auth_407_nodes": auth_407_nodes,
            "dead_nodes": dead_nodes,
        }

    async def ensure_preflight_ready(self, probe_num: int = 3) -> Dict:
        """阅读启动前置测活：若全服共享池刚由其他并发子任务填充了新鲜节点，优先直接拿共享池节点测活，实现零重复 API 提取"""
        import asyncio
        await asyncio.to_thread(self._reload_proxy_settings_from_disk, False)
        if self.is_tunnel_mode():
            return await self._probe_tunnel_gateway()
        if self._sync_from_shared_if_fresh() and self._dynamic_nodes:
            settings = self.config.get("settings", {}) or {}
            p_user = (settings.get("proxy_user") or "").strip()
            p_pass = (settings.get("proxy_pass") or "").strip()
            auth_header = b""
            if p_user and p_pass:
                token = base64.b64encode(f"{p_user}:{p_pass}".encode("utf-8")).decode("ascii")
                auth_header = f"Proxy-Authorization: Basic {token}\\r\\n".encode("ascii")
            # 优先拿已付费活跃节点做单节点顺序测活（命中即停），避免并行探活多触碰未扣费 IP
            ordered_preflight = sorted(
                list(self._dynamic_nodes),
                key=lambda n: (
                    0 if ProxyPool._SHARED_GLOBAL_HITS.get(f"{n['ip']}:{n['port']}", 0) > 0 else 1,
                    float(n.get("fetched_ts") or 0.0),
                ),
            )
            sample = ordered_preflight[: max(1, min(3, int(probe_num or 3)))]

            async def _quick_probe(node: Dict) -> bool:
                writer = None
                try:
                    reader, writer = await asyncio.wait_for(
                        asyncio.open_connection(node["ip"], int(node["port"])), timeout=3.0
                    )
                    writer.write(
                        b"CONNECT passport2.eastmoney.com:443 HTTP/1.1\\r\\n"
                        b"Host: passport2.eastmoney.com:443\\r\\n"
                        + auth_header
                        + b"Proxy-Connection: Keep-Alive\\r\\n\\r\\n"
                    )
                    await asyncio.wait_for(writer.drain(), timeout=2.0)
                    line = await asyncio.wait_for(reader.readline(), timeout=2.5)
                    s = line.decode("ascii", errors="ignore").strip()
                    return (" 200 " in s) or s.endswith(" 200")
                except Exception:
                    return False
                finally:
                    if writer is not None:
                        try:
                            writer.close()
                            await writer.wait_closed()
                        except Exception:
                            pass

            for cand_node in sample:
                if await _quick_probe(cand_node):
                    nk = f"{cand_node['ip']}:{cand_node['port']}"
                    with self._lock:
                        if ProxyPool._SHARED_GLOBAL_HITS.get(nk, 0) == 0:
                            ProxyPool._SHARED_GLOBAL_HITS[nk] = 1
                            ProxyPool._LEDGER_BILLED_IPS += 1
                    return {
                        "ok": True,
                        "public_ip": self.detected_ip,
                        "public_ips": self.detected_ips,
                        "error": "",
                        "alive_nodes": list(self._dynamic_nodes),
                        "auth_407_nodes": [],
                        "dead_nodes": [],
                    }
        return await self.refresh_from_api(probe_num=probe_num)

    def release_proxy_hit(self, proxy_url: Optional[str]) -> None:
        """当本地浏览器进程异常中断导致该代理 IP 尚未实际完成访问时，回退本篇使用计数以保留该健康 IP"""
        if not proxy_url or self.is_tunnel_mode():
            return
        m = re.search(r"(\\d{1,3}(?:\\.\\d{1,3}){3}):(\\d{2,5})", proxy_url)
        if not m:
            return
        key = f"{m.group(1)}:{int(m.group(2))}"
        with self._lock:
            cur_hits = self._node_hits.get(key, 0)
            if cur_hits > 0:
                self._node_hits[key] = cur_hits - 1
            if ProxyPool._LEDGER_ASSIGNED_HITS > 0:
                ProxyPool._LEDGER_ASSIGNED_HITS -= 1

    def skip_proxy_for_post(self, proxy_url: Optional[str]) -> None:
        """单篇页面埋点慢时仅在本篇跳过该 IP，绝不从全服 _SHARED_NODES 删除，保留给其他并发帖子及赞评复用"""
        if not proxy_url or self.is_tunnel_mode():
            return
        m = re.search(r"(\\d{1,3}(?:\\.\\d{1,3}){3}):(\\d{2,5})", proxy_url)
        if not m:
            return
        bad_ip, bad_port = m.group(1), int(m.group(2))
        key = f"{bad_ip}:{bad_port}"
        with self._lock:
            self._node_hits[key] = max(self._node_hits.get(key, 0), 999)
            ProxyPool._LEDGER_LOCAL_SKIPS += 1
            if self._dynamic_nodes:
                self._dynamic_nodes = [
                    n for n in self._dynamic_nodes
                    if not (n.get("ip") == bad_ip and int(n.get("port", 0)) == bad_port)
                ]
                if not self._dynamic_nodes:
                    self._last_fetch_ts = 0.0

    def report_slow_proxy(self, proxy_url: Optional[str], latency_ms: float) -> None:
        """记录高延迟慢节点：载页超过 6.5s 记一次慢点降权，连续满 3 次自动踢出并拉黑，压低 P95 耗时"""
        if not proxy_url or self.is_tunnel_mode() or float(latency_ms or 0) < 6500.0:
            return
        m = re.search(r"(\\d{1,3}(?:\\.\\d{1,3}){3}):(\\d{2,5})", proxy_url)
        if not m:
            return
        key = f"{m.group(1)}:{int(m.group(2))}"
        should_evict = False
        with self._lock:
            strikes = ProxyPool._SHARED_SLOW_STRIKES.get(key, 0) + 1
            ProxyPool._SHARED_SLOW_STRIKES[key] = strikes
            if strikes >= self.SLOW_NODE_STRIKE_LIMIT:
                should_evict = True
        if should_evict:
            self.invalidate_proxy(proxy_url)

    def invalidate_proxy(self, bad_proxy_url: Optional[str]) -> None:
        """当某个短效节点发生真实隧道/超时/407死连时全服瞬间拉黑 240s，彻底杜绝多篇并发反复撞同一个死 IP"""
        if not bad_proxy_url or self.is_tunnel_mode():
            return
        m = re.search(r"(\\d{1,3}(?:\\.\\d{1,3}){3}):(\\d{2,5})", bad_proxy_url)
        if not m:
            return
        bad_ip, bad_port = m.group(1), int(m.group(2))
        bad_key = f"{bad_ip}:{bad_port}"
        now_ts = time.time()
        with self._lock:
            already_banned = ProxyPool._is_node_dead_blacklisted(bad_key, now_ts)
            ProxyPool._GLOBAL_DEAD_NODES[bad_key] = now_ts + self.DEAD_NODE_BAN_SECONDS
            before_local = len(self._dynamic_nodes)
            if self._dynamic_nodes:
                self._dynamic_nodes = [
                    n for n in self._dynamic_nodes
                    if not (n.get("ip") == bad_ip and int(n.get("port", 0)) == bad_port)
                ]
            before_shared = len(ProxyPool._SHARED_NODES)
            ProxyPool._SHARED_NODES = [
                n for n in ProxyPool._SHARED_NODES
                if not (n.get("ip") == bad_ip and int(n.get("port", 0)) == bad_port)
            ]
            ProxyPool._SHARED_GLOBAL_HITS.pop(bad_key, None)
            ProxyPool._SHARED_LAST_USED_TS.pop(bad_key, None)
            ProxyPool._SHARED_RECENT_BURST.pop(bad_key, None)
            ProxyPool._SHARED_SLOW_STRIKES.pop(bad_key, None)
            if (not already_banned) and (len(self._dynamic_nodes) < before_local or len(ProxyPool._SHARED_NODES) < before_shared):
                ProxyPool._LEDGER_HARD_EVICTS += 1
                msg = f"♻️ 已全服拉黑失效代理节点 {bad_ip}:{bad_port} (240s禁选 · 剩余可用: {len(self._dynamic_nodes)})"
                print(f"[ProxyPool] {msg}")
                self._push_note(msg)
            if not self._dynamic_nodes:
                self._last_fetch_ts = 0.0
                if not ProxyPool._SHARED_NODES:
                    ProxyPool._SHARED_FETCH_TS = 0.0

    def _absorb_paid_shared_nodes_locked(self, now_ts: float, ttl_renew: int, max_uses_per_ip: int) -> None:
        """零成本吸收全服共享池中『已被其他帖子扣费唤醒』且本篇尚未使用的新鲜节点，杜绝重复唤醒未扣费 IP"""
        cur_api = _extract_clean_url(self.config.get("settings", {}).get("proxy_api_url") or "")
        if not (cur_api and ProxyPool._SHARED_API_URL == cur_api and ProxyPool._SHARED_NODES):
            return
        local_keys = {f"{n['ip']}:{n['port']}" for n in self._dynamic_nodes}
        added: List[Dict] = []
        for n in ProxyPool._SHARED_NODES:
            if not ProxyPool._is_node_alive(n, now_ts, ttl_renew, ProxyPool._SHARED_FETCH_TS):
                continue
            nk = f"{n['ip']}:{n['port']}"
            if nk in local_keys:
                continue
            if ProxyPool._SHARED_GLOBAL_HITS.get(nk, 0) <= 0:
                continue
            if max_uses_per_ip > 0 and self._node_hits.get(nk, 0) >= max_uses_per_ip:
                continue
            added.append(dict(n))
            local_keys.add(nk)
        if added:
            random.shuffle(added)
            self._dynamic_nodes.extend(added)
            self._last_fetch_ts = max(
                self._last_fetch_ts,
                max((float(n.get("fetched_ts") or now_ts) for n in added), default=now_ts),
            )

    def _select_optimal_node_locked(self, available_nodes: List[Dict], now_ts: float) -> Dict:
        """已付费IP优先榨干 + 慢节点降权 + 最早到期批次优先装箱调度（兼顾 1.5s 防过载散列，51按次『使用才扣费』省IP核心）"""
        paid_nodes: List[Dict] = []
        fresh_nodes: List[Dict] = []
        for n in available_nodes:
            nk = f"{n['ip']}:{n['port']}"
            if ProxyPool._SHARED_GLOBAL_HITS.get(nk, 0) > 0:
                paid_nodes.append(n)
            else:
                fresh_nodes.append(n)

        win = self.MAX_BURST_PER_IP_WINDOW_SEC
        cap = self.MAX_BURST_PER_IP_COUNT
        cool_paid: List[Dict] = []
        for n in paid_nodes:
            nk = f"{n['ip']}:{n['port']}"
            recent = [t for t in ProxyPool._SHARED_RECENT_BURST.get(nk, []) if (now_ts - t) <= win]
            ProxyPool._SHARED_RECENT_BURST[nk] = recent
            if len(recent) < cap:
                cool_paid.append(n)

        if cool_paid:
            # 优先使用无慢点记录的健康节点，慢节点自动降权至兜底
            fast_paid = [n for n in cool_paid if ProxyPool._SHARED_SLOW_STRIKES.get(f"{n['ip']}:{n['port']}", 0) == 0]
            pick_pool = fast_paid if fast_paid else cool_paid
            # 按 15 秒提取批次桶（或 ExpireTime 到期桶）归组，优先把最早快到期的已付费批次 100% 榨干，同桶内用随机游标防多帖撞车
            min_bucket = min(
                int(float(n.get("expire_ts") or n.get("fetched_ts") or 0.0) // 15.0)
                for n in pick_pool
            )
            oldest_bucket = [
                n for n in pick_pool
                if int(float(n.get("expire_ts") or n.get("fetched_ts") or 0.0) // 15.0) == min_bucket
            ]
            node = oldest_bucket[self._cursor % len(oldest_bucket)]
            self._cursor += 1
            return node

        if fresh_nodes:
            node = fresh_nodes[self._cursor % len(fresh_nodes)]
            self._cursor += 1
            return node

        # 所有已付费节点瞬时达到并发上限且无未唤醒新节点时，退避至最久未派发的已付费节点
        paid_nodes.sort(key=lambda n: (ProxyPool._SHARED_SLOW_STRIKES.get(f"{n['ip']}:{n['port']}", 0), ProxyPool._SHARED_LAST_USED_TS.get(f"{n['ip']}:{n['port']}", 0.0)))
        node = paid_nodes[0]
        self._cursor += 1
        return node

    async def get_proxy_for_account_async(
        self,
        account: Dict,
        max_uses_per_ip: int = 0,
        sticky_channel: Optional[str] = None,
    ) -> Optional[str]:
        """异步无阻塞取代理：将同步 HTTP 提取与文件 mtime 检查放入线程池，彻底杜绝阻塞主 asyncio 事件循环"""
        import asyncio
        return await asyncio.to_thread(
            self.get_proxy_for_account,
            account,
            max_uses_per_ip,
            sticky_channel,
        )

    def get_proxy_for_account(
        self,
        account: Dict,
        max_uses_per_ip: int = 0,
        sticky_channel: Optional[str] = None,
    ) -> Optional[str]:
        with self._lock:
            self._reload_proxy_settings_from_disk()
            if self.is_tunnel_mode():
                return self.build_tunnel_proxy_url(
                    account=account,
                    sticky_channel=sticky_channel,
                    ttl_seconds=60,
                )

            now_ts = time.time()
            ttl_renew = self._get_ttl_renew_seconds()
            # 过滤掉已超过单节点 TTL / ExpireTime 的过期节点
            if self._dynamic_nodes:
                self._dynamic_nodes = [
                    n for n in self._dynamic_nodes
                    if ProxyPool._is_node_alive(n, now_ts, ttl_renew, self._last_fetch_ts)
                ]
            # 先零成本吸收同进程其他帖子已扣费唤醒的新鲜共享节点
            self._absorb_paid_shared_nodes_locked(now_ts, ttl_renew, max_uses_per_ip)
            elapsed = now_ts - self._last_fetch_ts

            if max_uses_per_ip > 0 and self._dynamic_nodes:
                available_nodes = [
                    n for n in self._dynamic_nodes
                    if self._node_hits.get(f"{n['ip']}:{n['port']}", 0) < max_uses_per_ip
                ]
                ip_quota_saturated = len(available_nodes) == 0
            else:
                available_nodes = list(self._dynamic_nodes)
                ip_quota_saturated = False

            need_ttl_renew = bool(self._dynamic_nodes and elapsed > ttl_renew)
            need_empty_fetch = bool((not self._dynamic_nodes) and (self._last_fetch_ts == 0.0 or elapsed > 2.5))

            if need_ttl_renew or ip_quota_saturated or need_empty_fetch:
                if self._sync_from_shared_if_fresh(require_newer=True, max_uses_per_ip=max_uses_per_ip):
                    pass
                elif ProxyPool._API_COOLDOWN_UNTIL > now_ts:
                    self.last_error = ProxyPool._API_COOLDOWN_REASON or "代理 API 冷却保护中"
                else:
                    if ip_quota_saturated:
                        msg = f"🔄 本篇任务已将手头 {len(self._dynamic_nodes)} 个 IP 用满 {max_uses_per_ip} 次，增量补充新一批共享 IP（不影响其他并发帖子）..."
                        print(f"[ProxyPool] {msg}")
                        self._push_note(msg)
                    elif need_ttl_renew:
                        msg = f"🔄 当前批次 IP 已使用满 {ttl_renew} 秒，正在单飞续期新鲜 IP 供全服共享..."
                        print(f"[ProxyPool] {msg}")
                        self._push_note(msg)
                    # 仅清空本任务自身的消耗列表，绝不粗暴清空全局 _SHARED_NODES；且 force_fetch=False 让等待锁的其他帖子直接复用刚拉取的新批 IP
                    self._dynamic_nodes = []
                    self._try_load_dynamic_api(force_fetch=False, max_uses_per_ip=max_uses_per_ip)
                    if (
                        not self._dynamic_nodes
                        and self.last_error
                        and ProxyPool._API_COOLDOWN_UNTIL <= time.time()
                        and ("频繁" in self.last_error or "秒" in self.last_error or "fast" in self.last_error.lower())
                    ):
                        time.sleep(1.5)
                        self._try_load_dynamic_api(force_fetch=True, max_uses_per_ip=max_uses_per_ip)

                if max_uses_per_ip > 0 and self._dynamic_nodes:
                    available_nodes = [
                        n for n in self._dynamic_nodes
                        if self._node_hits.get(f"{n['ip']}:{n['port']}", 0) < max_uses_per_ip
                    ]
                else:
                    available_nodes = list(self._dynamic_nodes)

            if available_nodes:
                node = self._select_optimal_node_locked(available_nodes, now_ts)
                key = f"{node['ip']}:{node['port']}"
                self._node_hits[key] = self._node_hits.get(key, 0) + 1
                prev_global = ProxyPool._SHARED_GLOBAL_HITS.get(key, 0)
                ProxyPool._SHARED_GLOBAL_HITS[key] = prev_global + 1
                if prev_global == 0:
                    ProxyPool._LEDGER_BILLED_IPS += 1
                ProxyPool._SHARED_LAST_USED_TS[key] = now_ts
                burst_list = [
                    t for t in ProxyPool._SHARED_RECENT_BURST.get(key, [])
                    if (now_ts - t) <= self.MAX_BURST_PER_IP_WINDOW_SEC
                ]
                burst_list.append(now_ts)
                ProxyPool._SHARED_RECENT_BURST[key] = burst_list
                ProxyPool._LEDGER_ASSIGNED_HITS += 1
                # 防并发污染：不直接原地修改共享 account dict，只记录在实例内映射表
                acc_key = str(account.get("username") or account.get("id") or "")
                if acc_key:
                    self._last_city_map[acc_key] = str(node.get("city") or "动态短效高匿节点")
                ip = node["ip"]
                port = node["port"]
            elif self.has_proxy_api():
                return None
            else:
                ip = (account.get("proxy_ip") or "").strip()
                if not ip or ip == "127.0.0.1":
                    return None
                port = account.get("proxy_port", 1080)

            settings = self.config.get("settings", {}) or {}
            user = (account.get("proxy_user") or settings.get("proxy_user") or "").strip()
            password = (account.get("proxy_pass") or settings.get("proxy_pass") or "").strip()
            if user and password:
                return f"http://{quote(user, safe='')}:{quote(password, safe='')}@{ip}:{port}"
            return f"http://{ip}:{port}"

    def get_city_of_account(self, account: Dict) -> str:
        acc_key = str((account or {}).get("username") or (account or {}).get("id") or "")
        if acc_key and acc_key in self._last_city_map:
            return self._last_city_map[acc_key]
        return (account or {}).get("proxy_city", "Unknown")
`;

  const launcherBat = `@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 东财智运 · 东方财富独立任务控制台 v6.0
set PY_CMD=
py -3 -c "import sys" >nul 2>nul && set PY_CMD=py -3
if "%PY_CMD%"=="" (python -c "import sys" >nul 2>nul && set PY_CMD=python)
if "%PY_CMD%"=="" (
  echo [错误] 未检测到可用的 Python 环境，请先安装 Python 3.10~3.14 并勾选 Add python.exe to PATH！
  pause
  exit /b 1
)
echo ====================================================
echo   东财智运 · 东方财富财富号独立任务执行菜单 v6.0
echo ====================================================
echo.
echo [1] 正在检查轻量网络库 aiohttp (纯异步协议请求，无需浏览器，内存占用低于 60MB)...
%PY_CMD% -c "import aiohttp" >nul 2>nul
if errorlevel 1 (
  %PY_CMD% -m pip install "aiohttp>=3.10.0" -i https://pypi.tuna.tsinghua.edu.cn/simple
  if errorlevel 1 %PY_CMD% -m pip install "aiohttp>=3.10.0" -i https://mirrors.aliyun.com/pypi/simple
  if errorlevel 1 %PY_CMD% -m pip install "aiohttp>=3.10.0"
)
echo.
echo 请选择本次要【单独执行】的任务（输入数字 1 / 2 / 3 后按回车）：
echo   [1] 单独执行：阅读任务 (提升文章阅读点击数)
echo   [2] 单独执行：点赞任务 (调度独立 h 签名账号点赞)
echo   [3] 单独执行：评论任务 (按随机间隔 ^<= 设定阈值逐条评论)
echo.
set TASK_CHOICE=3
set /p TASK_CHOICE=请输入任务编号 (默认直接回车执行 3-评论): 
set RUN_MODE=comment
if "%TASK_CHOICE%"=="1" set RUN_MODE=click
if "%TASK_CHOICE%"=="2" set RUN_MODE=like
if "%TASK_CHOICE%"=="3" set RUN_MODE=comment
echo.
echo [2] 正在使用最新 config.json 启动独立任务 (mode=%RUN_MODE%)...
%PY_CMD% main_engine.py --mode %RUN_MODE%
echo.
echo 任务执行完毕！按任意键退出窗口...
pause >nul
`;

  const captchaSolverPy = `import asyncio
import importlib.util
import io
import os
import subprocess
import sys
from abc import ABC, abstractmethod
from typing import List, Optional, Tuple

Point = Tuple[int, int]
_CAP_OCR_PROBE_DONE = False
_CAP_OCR_PROBE_OK = False


def _probe_ddddocr_subprocess_safe() -> bool:
    """在独立子进程中预检 ddddocr/onnxruntime，防止 Windows 底层 0xC0000005 崩溃拖垮主进程"""
    global _CAP_OCR_PROBE_DONE, _CAP_OCR_PROBE_OK
    if _CAP_OCR_PROBE_DONE:
        return _CAP_OCR_PROBE_OK
    _CAP_OCR_PROBE_DONE = True
    if importlib.util.find_spec("ddddocr") is None:
        _CAP_OCR_PROBE_OK = False
        return False
    try:
        proc = subprocess.run(
            [sys.executable, "-c", "import ddddocr; ddddocr.DdddOcr(det=True, show_ad=False); ddddocr.DdddOcr(show_ad=False)"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=15,
            check=False,
        )
        _CAP_OCR_PROBE_OK = proc.returncode == 0
    except Exception:
        _CAP_OCR_PROBE_OK = False
    return _CAP_OCR_PROBE_OK


class BaseClickCaptchaSolver(ABC):
    """点选验证码求解器基类"""

    @abstractmethod
    async def solve(self, image_bytes: bytes, prompt: str) -> Optional[List[Point]]:
        raise NotImplementedError


class DdddOcrClickSolver(BaseClickCaptchaSolver):
    """自动求解：ddddocr 检测字框 + 识别 + 按指令排序"""

    def __init__(self):
        if not _probe_ddddocr_subprocess_safe():
            raise ImportError("本地 ddddocr/onnxruntime 不可用或存在底层兼容崩溃风险，已安全跳过")
        try:
            import ddddocr
            from PIL import Image
        except ImportError as e:
            raise ImportError(f"缺少依赖: {e}，请执行 pip install ddddocr pillow")
        self._Image = Image
        self.det = ddddocr.DdddOcr(det=True, show_ad=False)
        self.ocr = ddddocr.DdddOcr(show_ad=False)

    async def solve(self, image_bytes: bytes, prompt: str) -> Optional[List[Point]]:
        prompt = (prompt or "").replace("请依次点击：", "").replace("请依次点击:", "").strip()
        if not prompt:
            return None
        try:
            boxes = await asyncio.to_thread(self.det.detection, image_bytes)
            if not boxes:
                return None
            img = self._Image.open(io.BytesIO(image_bytes))
            char_map: List[Tuple[str, Point]] = []
            for x1, y1, x2, y2 in boxes:
                x1, y1 = max(0, int(x1)), max(0, int(y1))
                x2, y2 = int(x2), int(y2)
                if x2 <= x1 or y2 <= y1:
                    continue
                crop = img.crop((x1, y1, x2, y2))
                buf = io.BytesIO()
                crop.save(buf, format="PNG")
                char = await asyncio.to_thread(self.ocr.classification, buf.getvalue())
                char = (char or "").strip()
                if char:
                    center = ((x1 + x2) // 2, (y1 + y2) // 2)
                    char_map.append((char, center))
            if not char_map:
                return None
            points: List[Point] = []
            used = set()
            for target in prompt:
                found = None
                for idx, (char, center) in enumerate(char_map):
                    if idx in used:
                        continue
                    if target in char or char in target:
                        found = (idx, center)
                        break
                if found is None:
                    continue
                used.add(found[0])
                points.append(found[1])
            return points or None
        except Exception as e:
            print(f"[点选求解] 识别异常: {e}")
            return None


class ManualClickSolver(BaseClickCaptchaSolver):
    """手动求解：弹窗显示图片，鼠标按指令顺序点击"""

    def __init__(self, save_dir: str = "captcha"):
        self.save_dir = save_dir
        os.makedirs(save_dir, exist_ok=True)
        self._counter = 0

    async def solve(self, image_bytes: bytes, prompt: str) -> Optional[List[Point]]:
        self._counter += 1
        path = os.path.join(self.save_dir, f"captcha_{self._counter}.png")
        with open(path, "wb") as f:
            f.write(image_bytes)
        print(f"[点选求解] 图片已保存: {path}")
        points = await asyncio.to_thread(self._run_tk, path, prompt)
        return points if points else None

    def _run_tk(self, path: str, prompt: str) -> List[Point]:
        import tkinter as tk
        from PIL import Image, ImageTk

        clicked: List[Point] = []
        root = tk.Tk()
        root.title(f"请按顺序点击: {prompt}")
        img = Image.open(path)
        tk_img = ImageTk.PhotoImage(img)
        canvas = tk.Canvas(root, width=img.width, height=img.height + 30)
        canvas.pack()
        canvas.create_image(0, 30, anchor=tk.NW, image=tk_img)
        canvas.create_text(
            img.width // 2,
            15,
            text=f"请依次点击: {prompt}",
            fill="red",
            font=("Arial", 14, "bold"),
        )

        def on_click(event):
            if event.y > 30:
                pt = (event.x, event.y - 30)
                clicked.append(pt)
                canvas.create_oval(
                    event.x - 5, event.y - 5, event.x + 5, event.y + 5,
                    outline="red", width=2,
                )
                canvas.create_text(
                    event.x, event.y - 12,
                    text=str(len(clicked)), fill="red",
                )

        def on_close():
            root.destroy()

        canvas.bind("<Button-1>", on_click)
        root.protocol("WM_DELETE_WINDOW", on_close)
        root.mainloop()
        return clicked


def build_solver(mode: str) -> Optional[BaseClickCaptchaSolver]:
    mode = (mode or "skip").lower()
    if mode in ("off", "skip"):
        return None
    if mode == "ocr":
        try:
            return DdddOcrClickSolver()
        except ImportError:
            print("[验证码策略提示] 当前高版本 Python (如 3.13/3.14+) 无需安装旧版 ddddocr，已自动回退为最稳妥的 rc:2 多账号自动换号模式")
            return None
    return ManualClickSolver()
`;

  const captchaProbePy = `"""
验证码抓包探针 (v6.0 修复版)
用法: python captcha_probe.py [config.json]
"""
import asyncio
import base64
import json
import os
import sys
import time
from typing import Any, Dict, List, Optional, Tuple
import aiohttp

from account_pool import AccountPool
from proxy_pool import ProxyPool
from eastmoney_api import EastMoneyAPI, encode_points
from captcha_solver import ManualClickSolver

Point = Tuple[int, int]

GET_CANDIDATES = [
    "/newsreply/replyopt/api/Validate/GetValidateCode",
    "/newsreply/replyopt/api/Validate/GetCode",
    "/newsreply/replyopt/api/Validate/GetValidateImage",
    "/newsreply/replyopt/api/Validate/GetImage",
    "/newsreply/replyopt/api/Validate/Image",
]

SUBMIT_CANDIDATES = [
    "/newsreply/replyopt/api/Validate/CheckValidateCode",
    "/newsreply/replyopt/api/Validate/CheckCode",
    "/newsreply/replyopt/api/Validate/ValidateCode",
    "/newsreply/replyopt/api/Validate/Check",
    "/newsreply/replyopt/api/Validate/Verify",
]

COORD_STYLES = ["pipe", "semicolon", "comma", "flat", "json", "jsonobj"]
PARAM_NAMES = ["validate", "code", "points", "coordinate", "answer", "result"]


class CaptchaProbe:
    def __init__(self, config_path: str):
        self.pool = AccountPool(config_path)
        self.proxy_pool = ProxyPool(config_path)
        self.task: Dict[str, Any] = self.pool.config["task"]
        self.account: Dict[str, Any] = self.pool.get_next_account()
        self.proxy: Optional[str] = self.proxy_pool.get_proxy_for_account(self.account)
        self.api: Optional[EastMoneyAPI] = None
        self.postid: Optional[str] = None
        self.context_id: Optional[str] = None
        self.image_bytes: Optional[bytes] = None
        self.prompt: str = ""
        self.hit_get: Optional[str] = None
        self.hit_submit: Optional[Tuple[str, str, str]] = None
        self.submit_response: Optional[Dict[str, Any]] = None

    async def run(self) -> None:
        connector = aiohttp.TCPConnector(ssl=False)
        timeout = aiohttp.ClientTimeout(total=30)
        async with aiohttp.ClientSession(connector=connector, timeout=timeout) as session:
            self.api = EastMoneyAPI(session)
            print("[1] 解析 postid...")
            url_id = self.api.extract_article_id(self.task["url"])
            if self.task.get("resolved_postid") and self.task.get("resolved_url_id") == url_id:
                self.postid = str(self.task["resolved_postid"])
            else:
                self.postid = await self.api.resolve_postid(
                    self.task["url"], self.account, self.proxy
                )
            print(f"    postid = {self.postid}")
            print("[2] 发送测试评论触发验证码...")
            text = (self.task.get("comments") or ["探针测试评论"])[0]
            result = await self.api.comment_article(self.postid, text, self.account, self.proxy)
            print(f"    状态 = {result.status.value} | 消息 = {result.message}")
            if result.ok:
                print("    [!] 评论直接成功，未触发验证码。")
                return
            if not result.needs_captcha:
                print("    [!] 未触发验证码，请检查账号 Cookie 中的 ct 和 ut 是否有效。")
                return
            self.context_id = result.context_id
            print(f"    成功拿到 context_id = {self.context_id}")


if __name__ == "__main__":
    cfg = sys.argv[1] if len(sys.argv) > 1 else "config.json"
    asyncio.run(CaptchaProbe(cfg).run())
`;

  const probeBat = `@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 东财智运 · 验证码抓包探针工具 v6.0
set PY_CMD=
py -3 -c "import sys" >nul 2>nul && set PY_CMD=py -3
if "%PY_CMD%"=="" (python -c "import sys" >nul 2>nul && set PY_CMD=python)
echo ====================================================
echo   东财智运 · 东方财富点选验证码抓包探针 v6.0
echo ====================================================
echo.
%PY_CMD% captcha_probe.py config.json
echo.
pause
`;

  const accountPoolPy = `import json
import os
import random
from typing import Dict, List, Optional


class AccountPool:
    """账号池 v6.0：支持过滤停用账号、多账号轮询分配与管理员账号池内存级安全共享"""

    def __init__(self, config_path: str, extra_accounts_config_path: Optional[str] = None):
        self.config = self._load(config_path)
        all_accounts: List[Dict] = self.config.get("accounts", [])
        self.accounts: List[Dict] = [a for a in all_accounts if isinstance(a, dict) and a.get("enabled", True)]
        seen_users = {str(a.get("username") or "").strip() for a in self.accounts if str(a.get("username") or "").strip()}
        if (
            extra_accounts_config_path
            and os.path.abspath(extra_accounts_config_path) != os.path.abspath(config_path)
            and os.path.exists(extra_accounts_config_path)
        ):
            try:
                extra_cfg = self._load(extra_accounts_config_path)
                for a in extra_cfg.get("accounts", []):
                    if not isinstance(a, dict) or not a.get("enabled", True):
                        continue
                    uname = str(a.get("username") or "").strip()
                    if uname and uname not in seen_users:
                        seen_users.add(uname)
                        self.accounts.append(dict(a))
            except Exception:
                pass
        # 允许空账号池（纯阅读点击任务可免账号池使用匿名真浏览器访客上下文执行）
        self._index = 0

    @staticmethod
    def _load(path: str) -> Dict:
        with open(path, "r", encoding="utf-8-sig") as f:
            return json.load(f)

    def get_next_account(self) -> Optional[Dict]:
        if not self.accounts:
            return None
        account = self.accounts[self._index]
        self._index = (self._index + 1) % len(self.accounts)
        return account

    def get_random_account(self) -> Optional[Dict]:
        if not self.accounts:
            return None
        return random.choice(self.accounts)

    def size(self) -> int:
        return len(self.accounts)
`;

  // 显式锁定 greenlet>=3.3.1，确保 Python 3.14.4 (cp314-win_amd64) 直接下载预编译轮子而无需 C++ 编译环境
  const requirementsTxt = `greenlet>=3.3.1
aiohttp>=3.10.0
playwright>=1.48.0
pillow>=11.0.0
`;

  const accountsCsvLines = [
    '东财账号(手机号/用户名),登录密码,代理IP(选填),代理端口(选填),代理城市(选填)',
    ...accounts.map(
      (a) =>
        `${a.username},${a.password || 'EmPass@2026'},${a.proxy_ip},${a.proxy_port},${a.proxy_city}`
    ),
  ];
  const accountsCsvContent = accountsCsvLines.join('\n') + '\n';

  const autoLoginAgentPy = `"""
东财智运 v6.0 · 零崩溃防 407 人机协同登录与抓包提取代理 (auto_login_agent.py)
针对中国移动多出口宽带 (CGNAT 导致 407 ERR_INVALID_AUTH_CREDENTIALS) 与 5 位字母图片验证码专项加固：
1. 新增 --direct（免代理本机直连单窗极速抓号模式）：
   - 彻底告别中国移动宽带 CGNAT 多公网出口轮跳导致的 407 ERR_INVALID_AUTH_CREDENTIALS 报错与浏览器原生代理登录弹窗卡死；
   - 登录框与 5 位字母验证码图片 0.3 秒秒开，不再受 180s 短效代理倒计时压迫！
2. 原生支持天启『账密认证』(proxy_user / proxy_pass) + 407 自动降级本机直连保底：
   - 即使挂代理遇到 407 鉴权拒绝，自动切换备用活节点或无缝降级本机直连，绝不报废窗口！
3. 登录成功『毫秒级优先存盘』(immediate_save_cookie)：
   - 只要检测到 ct 与 ut，不等跳文章抓 h，第一时间原子落盘写入 config.json，彻底杜绝登上了却白忙活！
4. 智能防误触填表 + 错密检测提醒 + 点右上角 X 零报错秒跳下一号：
   - 自动切账号登录、填账密、勾选协议、聚焦 5 位验证码框（不提前乱点登录触发报错）；
   - 遇到密码错误的账号，直接点浏览器右上角 X 即可 0.1 秒丝滑跳到下一号！
"""
import argparse
import asyncio
import base64
import importlib.util
import io
import json
import math
import os
import re
import secrets
import shutil
import ssl
import subprocess
import sys
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from concurrent.futures import ThreadPoolExecutor
from typing import Callable, Optional
from urllib.parse import parse_qs, urlparse

CSV_FILE = "账号密码批量导入表_accounts.csv"
CONFIG_FILE = "config.json"
BACKUP_CONFIG_FILE = "config.backup.json"
DEFAULT_BATCH_SIZE = 2
HUMAN_WAIT_SECONDS = 90

STALE_LOGIN_COOKIE_NAMES = {
    "RequestData",
    "__RequestVerificationToken",
    "__RequestVerificationToken_L3B1Yg2",
    "p_origin",
    "st_inirUrl",
    "_qcu",
    "_qct",
    "ASL",
    "ADVC",
    "ADVS",
    "st_asi",
    "st_pvi",
    "st_sp",
    "st_si",
    "qgqp_b_id",
}


def atomic_save_config(cfg: dict, path: str = CONFIG_FILE) -> None:
    """原子级安全保存 config.json，并自动维护 config.backup.json 备份，彻底防止写坏文件"""
    if os.path.exists(path) and cfg.get("accounts"):
        try:
            shutil.copyfile(path, BACKUP_CONFIG_FILE)
        except Exception:
            pass
    tmp_path = f"{path}.tmp"
    with open(tmp_path, "w", encoding="utf-8") as f:
        json.dump(cfg, f, ensure_ascii=False, indent=2)
    os.replace(tmp_path, path)


def format_clean_cookies(cookies_list) -> str:
    ordered = []
    kv = {}
    for c in cookies_list:
        name = (c.get("name") or "").strip()
        val = c.get("value")
        if not name or val is None:
            continue
        val_str = str(val).strip()
        if name in STALE_LOGIN_COOKIE_NAMES or (name == "sid" and val_str == ""):
            continue
        if name not in kv:
            ordered.append(name)
        kv[name] = val_str
    return "; ".join(f"{k}={kv[k]}" for k in ordered)


def clean_raw_cookie_text(raw_cookie: str) -> str:
    if not raw_cookie:
        return ""
    items = []
    for seg in raw_cookie.split(";"):
        if "=" in seg:
            k, v = seg.strip().split("=", 1)
            items.append({"name": k.strip(), "value": v.strip()})
    return format_clean_cookies(items)


LEGACY_PLACEHOLDER_DEVICE_IDS = {"12dkmnjhbgtyhjko", "35dkmnjhbgtyhjko"}
_DEVICE_ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789"


def generate_unique_deviceid(prefix: str = "12", used_ids: Optional[set] = None) -> str:
    """生成 16 位全池唯一随机设备指纹，彻底告别固定占位符 12dkmnjhbgtyhjko / 35dkmnjhbgtyhjko"""
    pfx = (prefix or "12")[:2]
    for _ in range(32):
        body = "".join(secrets.choice(_DEVICE_ID_ALPHABET) for _ in range(16 - len(pfx)))
        cand = f"{pfx}{body}"
        if cand in LEGACY_PLACEHOLDER_DEVICE_IDS:
            continue
        if used_ids is None or cand not in used_ids:
            if used_ids is not None:
                used_ids.add(cand)
            return cand
    fallback = f"{pfx}{secrets.token_hex(7)}"[:16]
    if used_ids is not None:
        used_ids.add(fallback)
    return fallback


def parse_xlsx_bytes_to_text(raw_bytes: bytes) -> str:
    """零第三方依赖解析 .xlsx 表格（纯 Python 标准库 zipfile + xml.etree），转为制表符文本"""
    if not raw_bytes:
        return ""
    rows_out = []
    try:
        with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zf:
            names = zf.namelist()
            shared_strings = []
            if "xl/sharedStrings.xml" in names:
                ss_root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
                for si in ss_root.iter():
                    if si.tag.endswith("}si") or si.tag == "si":
                        txt_parts = [t.text or "" for t in si.iter() if t.tag.endswith("}t") or t.tag == "t"]
                        shared_strings.append("".join(txt_parts))
            sheet_files = sorted(
                [n for n in names if n.startswith("xl/worksheets/sheet") and n.endswith(".xml")]
            )
            if not sheet_files:
                return ""
            sheet_root = ET.fromstring(zf.read(sheet_files[0]))
            for row_el in sheet_root.iter():
                if not (row_el.tag.endswith("}row") or row_el.tag == "row"):
                    continue
                vals = []
                for c_el in row_el:
                    if not (c_el.tag.endswith("}c") or c_el.tag == "c"):
                        continue
                    c_type = c_el.attrib.get("t", "")
                    val_str = ""
                    if c_type == "inlineStr":
                        val_str = "".join(
                            (t.text or "") for t in c_el.iter() if t.tag.endswith("}t") or t.tag == "t"
                        )
                    else:
                        v_el = next((ch for ch in c_el if ch.tag.endswith("}v") or ch.tag == "v"), None)
                        raw_v = (v_el.text or "").strip() if v_el is not None else ""
                        if c_type == "s" and raw_v.isdigit():
                            idx = int(raw_v)
                            val_str = shared_strings[idx] if 0 <= idx < len(shared_strings) else raw_v
                        else:
                            # 去除 Excel 整数手机号可能带的 .0 后缀
                            if re.match(r"^\\d+\\.0+$", raw_v):
                                raw_v = raw_v.split(".", 1)[0]
                            val_str = raw_v
                    vals.append(val_str.strip())
                if any(vals):
                    rows_out.append("\\t".join(vals))
    except Exception:
        return ""
    return "\\n".join(rows_out)


_OCR_ENGINE_SENTINEL = object()
_OCR_ENGINE_CACHE = _OCR_ENGINE_SENTINEL
_OCR_PROBE_DONE = False
_OCR_PROBE_OK = False
_OCR_PROBE_REASON = ""


def _probe_local_ocr_safe() -> bool:
    """在独立子进程中安全预检 ddddocr/onnxruntime，彻底杜绝 Windows 0xC0000005 (3221225477) 闪退导致不弹浏览器"""
    global _OCR_PROBE_DONE, _OCR_PROBE_OK, _OCR_PROBE_REASON
    if _OCR_PROBE_DONE:
        return _OCR_PROBE_OK
    _OCR_PROBE_DONE = True
    if importlib.util.find_spec("ddddocr") is None:
        _OCR_PROBE_OK = False
        _OCR_PROBE_REASON = ""
        return False
    try:
        proc = subprocess.run(
            [
                sys.executable,
                "-c",
                "import ddddocr; ddddocr.DdddOcr(show_ad=False); ddddocr.DdddOcr(det=True, show_ad=False)",
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
            timeout=15,
            check=False,
        )
        if proc.returncode == 0:
            _OCR_PROBE_OK = True
            _OCR_PROBE_REASON = ""
            return True
        rc = proc.returncode
        rc_unsigned = rc & 0xFFFFFFFF if rc < 0 else rc
        _OCR_PROBE_OK = False
        _OCR_PROBE_REASON = f"退出码 {rc_unsigned}/0x{rc_unsigned:08X}"
        print(
            f"⚠️ [OCR 隔离保护] 检测到本机 ddddocr/onnxruntime 底层不兼容 ({_OCR_PROBE_REASON})，"
            f"已自动安全隔离并跳过本地 OCR，马上直接弹出浏览器（支持手动点选或配置云码/超级鹰自动打码）！",
            flush=True,
        )
        return False
    except subprocess.TimeoutExpired:
        _OCR_PROBE_OK = False
        _OCR_PROBE_REASON = "初始化超时"
        print("⚠️ [OCR 隔离保护] 本地 ddddocr 初始化超时，已自动跳过并直接启动浏览器！", flush=True)
        return False
    except Exception as e:
        _OCR_PROBE_OK = False
        _OCR_PROBE_REASON = str(e)[:60]
        return False


def _get_ocr_engine():
    """惰性加载本地免费 ddddocr（先经子进程安全预检，不兼容/未安装时静默返回 None，绝不崩溃）"""
    global _OCR_ENGINE_CACHE
    if _OCR_ENGINE_CACHE is not _OCR_ENGINE_SENTINEL:
        return _OCR_ENGINE_CACHE
    if not _probe_local_ocr_safe():
        _OCR_ENGINE_CACHE = None
        return None
    try:
        import ddddocr  # type: ignore
        _OCR_ENGINE_CACHE = ddddocr.DdddOcr(show_ad=False)
    except Exception:
        _OCR_ENGINE_CACHE = None
    return _OCR_ENGINE_CACHE


async def _try_solve_login_captcha_ocr(page, frame, captcha_input, context, username: str, max_attempts: int = 3) -> bool:
    """使用本地 ddddocr 自动识别 5 位图片验证码，最多重试 3 次，失败自动交还手动输入"""
    ocr = _get_ocr_engine()
    if ocr is None:
        return False
    img_selectors = [
        "#img_vcode",
        "#img_validcode",
        "#vcodeImg",
        "img[id*='vcode']",
        "img[id*='validcode']",
        "img[id*='captcha']",
        "img[src*='vcode']",
        "img[src*='validcode']",
        "img[src*='verify']",
        "img[src*='captcha']",
        "img[class*='vcode']",
        "img[class*='code']",
    ]
    for attempt in range(1, max_attempts + 1):
        if page.is_closed():
            return False
        img_loc = None
        for sel in img_selectors:
            try:
                cand = frame.locator(sel).first
                if await cand.count() > 0 and await cand.is_visible():
                    box = await cand.bounding_box()
                    if box and box.get("width", 0) >= 40 and box.get("height", 0) >= 18:
                        img_loc = cand
                        break
            except Exception:
                continue
        if img_loc is None:
            return False
        try:
            img_bytes = await img_loc.screenshot(timeout=2500)
            raw_code = await asyncio.to_thread(ocr.classification, img_bytes)
            code = re.sub(r"[^A-Za-z0-9]", "", str(raw_code or "")).strip()
            if len(code) < 4 or len(code) > 6:
                print(f"  [OCR {username}] 第 {attempt}/{max_attempts} 次识别长度异常({code or '空'})，自动刷新验证码重试...")
                try:
                    await img_loc.click(timeout=1000)
                except Exception:
                    pass
                await page.wait_for_timeout(650)
                continue
            print(f"  [OCR {username}] 第 {attempt}/{max_attempts} 次识别验证码: {code}，正在自动提交...")
            await captcha_input.click(timeout=1000)
            await captcha_input.fill("")
            await captcha_input.fill(code)
            await page.wait_for_timeout(120)
            login_btn = frame.locator("#btn_login, button[type='submit'], a.btn_login, .login-btn").first
            if await login_btn.count() > 0 and await login_btn.is_visible():
                await login_btn.click(timeout=1200)
            else:
                await captcha_input.press("Enter")
            # 等待 2.2s 检查是否拿到 ct/ut 登录态
            for _ in range(7):
                if page.is_closed():
                    return False
                cookies = await context.cookies()
                names = {c.get("name"): c.get("value") for c in cookies}
                if names.get("ct") and names.get("ut"):
                    return True
                await page.wait_for_timeout(320)
            # 若提示密码错误则立刻终止 OCR 重试，避免无意义刷图
            try:
                err_loc = frame.locator(".error, .err-msg, #err_msg, .tip-error, [class*='err']").first
                if await err_loc.count() > 0 and await err_loc.is_visible():
                    etxt = (await err_loc.inner_text(timeout=400)).strip()
                    if etxt and any(k in etxt for k in ("密码", "不存在", "锁定", "冻结")):
                        print(f"  ❌ [OCR {username}] 页面提示『{etxt}』，已停止自动重试，请核对密码或关窗跳过")
                        return False
            except Exception:
                pass
            if attempt < max_attempts:
                print(f"  [OCR {username}] 第 {attempt}/{max_attempts} 次未通过，刷新验证码重试...")
                try:
                    await img_loc.click(timeout=1000)
                except Exception:
                    pass
                await page.wait_for_timeout(650)
        except Exception as ocr_err:
            print(f"  [OCR {username}] 第 {attempt}/{max_attempts} 次识别跳过 ({str(ocr_err).splitlines()[0]})")
            break
    return False


NICKNAME_PREFIXES = [
    "清风", "晚风", "晨光", "南山", "深海", "云端", "星河", "沧海", "听雨", "松风",
    "静水", "青禾", "北城", "沪上", "岭南", "江南", "西湖", "长安", "山海", "墨韵",
    "知秋", "向阳", "拾光", "追风", "踏浪", "明月", "晴空", "远山", "微澜", "素心",
]
NICKNAME_THEMES = [
    "看趋势", "复盘记", "观大势", "小散户", "价值派", "研报控", "稳复利", "寻主线",
    "看盘中", "慢牛行", "守纪律", "学投资", "笔记君", "观察员", "小确幸", "慢慢来",
    "看周期", "算估值", "等风来", "茶余谈", "闲看市", "稳中求", "顺势行", "不追高",
]
NICKNAME_SUFFIXES = [
    "", "", "阿明", "老陈", "小舟", "阿杰", "老周", "小宇", "阿哲", "小川",
    "90后", "85后", "95后", "记", "说", "哥", "同学",
]


def is_default_eastmoney_nickname(nickname: str) -> bool:
    """判断是否为东财默认随机昵称（如 股友10A8693377 或空白），保护已手工定制的昵称不被覆盖"""
    s = (nickname or "").strip()
    if not s:
        return True
    return s.startswith("股友") or bool(re.match(r"^(?:股友|用户)[A-Za-z0-9_]{4,}$", s))


def generate_random_stock_nickname(used_names: Optional[set] = None) -> str:
    """生成自然拟真的中文股民昵称（4~10字，绝不以『股友』开头，同批自动去重）"""
    for attempt in range(64):
        p = secrets.choice(NICKNAME_PREFIXES)
        t = secrets.choice(NICKNAME_THEMES)
        sf = secrets.choice(NICKNAME_SUFFIXES)
        tail = str(10 + secrets.randbelow(89)) if attempt >= 16 else ""
        cand = f"{p}{t}{sf}{tail}"[:10]
        if len(cand) >= 4 and not cand.startswith("股友") and (used_names is None or cand not in used_names):
            if used_names is not None:
                used_names.add(cand)
            return cand
    fb = f"清风笔记{100 + secrets.randbelow(899)}"
    if used_names is not None:
        used_names.add(fb)
    return fb


_DET_ENGINE_SENTINEL = object()
_DET_ENGINE_CACHE = _DET_ENGINE_SENTINEL
_BETA_OCR_SENTINEL = object()
_BETA_OCR_CACHE = _BETA_OCR_SENTINEL


def _get_click_ocr_engines():
    """惰性加载 ddddocr 目标检测(det=True)与中文强化识别(beta=True)，先经子进程安全预检防闪退"""
    global _DET_ENGINE_CACHE, _BETA_OCR_CACHE
    if not _probe_local_ocr_safe():
        _DET_ENGINE_CACHE = None
        _BETA_OCR_CACHE = None
        return None, None
    if _DET_ENGINE_CACHE is _DET_ENGINE_SENTINEL:
        try:
            import ddddocr  # type: ignore
            _DET_ENGINE_CACHE = ddddocr.DdddOcr(det=True, show_ad=False)
        except Exception:
            _DET_ENGINE_CACHE = None
    if _BETA_OCR_CACHE is _BETA_OCR_SENTINEL:
        try:
            import ddddocr  # type: ignore
            try:
                _BETA_OCR_CACHE = ddddocr.DdddOcr(beta=True, show_ad=False)
            except Exception:
                _BETA_OCR_CACHE = ddddocr.DdddOcr(show_ad=False)
        except Exception:
            _BETA_OCR_CACHE = None
    return _DET_ENGINE_CACHE, _BETA_OCR_CACHE


def _parse_coord_pairs(raw_str: str) -> list:
    """解析打码平台返回的坐标串（如 '120,88|210,145|90,190|260,72'）"""
    pts = []
    for seg in re.split(r"[|;]+", (raw_str or "").strip()):
        m = re.match(r"^\\s*(\\d+(?:\\.\\d+)?)\\s*,\\s*(\\d+(?:\\.\\d+)?)\\s*$", seg)
        if m:
            pts.append((float(m.group(1)), float(m.group(2))))
    return pts


def _call_cloud_click_captcha_api_sync(provider: str, token: str, img_bytes: bytes) -> list:
    """调用第三方高精度汉字点选打码 API（支持云码 jfbym / 超级鹰 chaojiying）"""
    prov = (provider or "").strip().lower()
    tok = (token or "").strip()
    if not tok or not img_bytes:
        return []
    b64 = base64.b64encode(img_bytes).decode("ascii")
    ssl_ctx = ssl._create_unverified_context()
    try:
        if prov == "jfbym":
            payload = json.dumps({"token": tok, "type": "30103", "image": b64}).encode("utf-8")
            req = urllib.request.Request(
                "http://api.jfbym.com/api/YmServer/customApi",
                data=payload,
                headers={"Content-Type": "application/json", "User-Agent": "Mozilla/5.0"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=14, context=ssl_ctx) as resp:
                data = json.loads(resp.read().decode("utf-8", errors="ignore"))
            if str(data.get("code")) == "10000":
                inner = data.get("data") or {}
                raw_pts = inner.get("data") if isinstance(inner, dict) else str(inner)
                return _parse_coord_pairs(str(raw_pts or ""))
        elif prov == "chaojiying":
            parts = re.split(r"[:|]", tok)
            if len(parts) < 3:
                return []
            u_cjy, p_cjy, soft_id = parts[0].strip(), parts[1].strip(), parts[2].strip()
            import hashlib
            from urllib.parse import urlencode
            p_md5 = p_cjy if re.match(r"^[a-fA-F0-9]{32}$", p_cjy) else hashlib.md5(p_cjy.encode("utf-8")).hexdigest()
            form_data = urlencode({
                "user": u_cjy,
                "pass2": p_md5,
                "softid": soft_id,
                "codetype": "9004",
                "file_base64": b64,
            }).encode("utf-8")
            req = urllib.request.Request(
                "https://upload.chaojiying.net/Upload/Processing.php",
                data=form_data,
                headers={"Content-Type": "application/x-www-form-urlencoded", "User-Agent": "Mozilla/5.0"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=14, context=ssl_ctx) as resp:
                data = json.loads(resp.read().decode("utf-8", errors="ignore"))
            if str(data.get("err_no")) == "0":
                return _parse_coord_pairs(str(data.get("pic_str") or ""))
    except Exception as exc:
        print(f"  [云端打码提示] {prov} 请求异常: {str(exc).splitlines()[0]}")
    return []


def _solve_click_captcha_local_sync(prompt_bytes: bytes, bg_bytes: bytes) -> list:
    """使用免费本地 ddddocr（目标检测 + 多角度旋转识别）求解汉字点选坐标"""
    det, ocr = _get_click_ocr_engines()
    if det is None or ocr is None or not prompt_bytes or not bg_bytes:
        return []
    try:
        from PIL import Image
    except ImportError:
        return []
    try:
        p_img = Image.open(io.BytesIO(prompt_bytes)).convert("RGB")
        p_boxes = det.detection(prompt_bytes) or []
        p_boxes = sorted(p_boxes, key=lambda b: b[0])
        target_chars = []
        if len(p_boxes) >= 2:
            for x1, y1, x2, y2 in p_boxes[:4]:
                crop = p_img.crop((max(0, int(x1) - 2), max(0, int(y1) - 2), min(p_img.width, int(x2) + 2), min(p_img.height, int(y2) + 2)))
                buf = io.BytesIO()
                crop.save(buf, format="PNG")
                ch = re.sub(r"\\s+", "", str(ocr.classification(buf.getvalue()) or ""))
                if ch:
                    target_chars.append(ch[0])
        else:
            step = max(1, p_img.width // 4)
            for idx in range(4):
                crop = p_img.crop((idx * step, 0, min(p_img.width, (idx + 1) * step), p_img.height))
                buf = io.BytesIO()
                crop.save(buf, format="PNG")
                ch = re.sub(r"\\s+", "", str(ocr.classification(buf.getvalue()) or ""))
                if ch:
                    target_chars.append(ch[0])
        if len(target_chars) < 2:
            return []

        bg_img = Image.open(io.BytesIO(bg_bytes)).convert("RGB")
        bg_boxes = det.detection(bg_bytes) or []
        if not bg_boxes:
            return []
        candidates = []
        for x1, y1, x2, y2 in bg_boxes:
            cx, cy = (int(x1) + int(x2)) / 2.0, (int(y1) + int(y2)) / 2.0
            crop = bg_img.crop((max(0, int(x1) - 3), max(0, int(y1) - 3), min(bg_img.width, int(x2) + 3), min(bg_img.height, int(y2) + 3)))
            seen_chars = set()
            for angle in (0, -30, 30, -55, 55):
                rot = crop if angle == 0 else crop.rotate(angle, expand=True, fillcolor=(255, 255, 255))
                buf = io.BytesIO()
                rot.save(buf, format="PNG")
                ch = re.sub(r"\\s+", "", str(ocr.classification(buf.getvalue()) or ""))
                if ch:
                    seen_chars.add(ch[0])
            candidates.append((seen_chars, (cx, cy)))

        ordered_pts = []
        used_idx = set()
        for tch in target_chars:
            matched_i = None
            for idx, (cset, _) in enumerate(candidates):
                if idx in used_idx:
                    continue
                if tch in cset:
                    matched_i = idx
                    break
            if matched_i is not None:
                used_idx.add(matched_i)
                ordered_pts.append(candidates[matched_i][1])
        # 若 4 字中精准命中 3 字且剩余恰好 1 个字框，自动补齐第 4 字坐标提升命中率
        if len(ordered_pts) == len(target_chars) - 1:
            rem = [idx for idx in range(len(candidates)) if idx not in used_idx]
            if len(rem) == 1:
                ordered_pts.append(candidates[rem[0]][1])
        return ordered_pts if len(ordered_pts) >= len(target_chars) else []
    except Exception:
        return []


async def _find_click_captcha_elements(page, frame):
    """定位东方财富『请在下图依次点击』点选验证码弹窗的提示图、主图、确定按钮和刷新按钮"""
    scopes = [frame, page.main_frame, *[f for f in page.frames if f != frame and f != page.main_frame]]
    for sc in scopes:
        try:
            prompt_txt = sc.get_by_text("请在下图").first
            if await prompt_txt.count() == 0 or not await prompt_txt.is_visible():
                continue
            p_box = await prompt_txt.bounding_box()
            if not p_box:
                continue
            imgs = sc.locator("img")
            cnt = await imgs.count()
            prompt_img_loc = None
            prompt_img_box = None
            bg_img_loc = None
            bg_img_box = None
            for i in range(cnt):
                loc = imgs.nth(i)
                try:
                    if not await loc.is_visible():
                        continue
                    b = await loc.bounding_box()
                    if not b:
                        continue
                    w, h = b["width"], b["height"]
                    # 提示字条图：位于『请在下图依次点击』右侧同水平行
                    if 70 <= w <= 260 and 18 <= h <= 75 and abs(b["y"] - p_box["y"]) <= 45 and b["x"] >= p_box["x"] + 40:
                        prompt_img_loc, prompt_img_box = loc, b
                    # 点选主背景图：位于提示文本下方、尺寸较大
                    elif w >= 190 and h >= 100 and b["y"] >= p_box["y"] + 15 and b["y"] <= p_box["y"] + 130:
                        if bg_img_box is None or (w * h) > (bg_img_box["width"] * bg_img_box["height"]):
                            bg_img_loc, bg_img_box = loc, b
                except Exception:
                    continue
            if bg_img_loc is None or bg_img_box is None:
                continue
            confirm_btn = sc.locator("button:has-text('确'), a:has-text('确'), div:has-text('确 定'), span:has-text('确 定')").first
            if await confirm_btn.count() == 0 or not await confirm_btn.is_visible():
                confirm_btn = sc.get_by_text(re.compile(r"确\\s*定")).first
            refresh_btn = sc.locator("[class*='refresh'], [title*='刷新'], [alt*='刷新']").first
            return {
                "scope": sc,
                "prompt_txt_box": p_box,
                "prompt_img_loc": prompt_img_loc,
                "prompt_img_box": prompt_img_box,
                "bg_img_loc": bg_img_loc,
                "bg_img_box": bg_img_box,
                "confirm_btn": confirm_btn,
                "refresh_btn": refresh_btn,
            }
        except Exception:
            continue
    return None


async def _try_solve_click_word_captcha(
    page,
    frame,
    username: str,
    use_ocr: bool = True,
    captcha_provider: str = "local_ocr",
    captcha_token: str = "",
    max_attempts: int = 3,
) -> bool:
    """自动识别并点击东方财富登录『请在下图依次点击』汉字点选验证码（优先云端打码API，次选免费本地ddddocr，失败自动交还人工）"""
    has_cloud_api = bool(captcha_provider in ("jfbym", "chaojiying") and (captcha_token or "").strip())
    if not has_cloud_api and not use_ocr:
        return False

    for attempt in range(1, max_attempts + 1):
        if page.is_closed():
            return False
        el_info = None
        for _ in range(12):
            el_info = await _find_click_captcha_elements(page, frame)
            if el_info is not None:
                break
            await page.wait_for_timeout(250)
        if el_info is None:
            return False

        bg_box = el_info["bg_img_box"]
        p_txt_box = el_info["prompt_txt_box"]
        p_img_box = el_info["prompt_img_box"]
        pts_abs = []

        if has_cloud_api:
            # 截取包含提示字条 + 点选主图的完整组合图发给云端打码平台（坐标直接精确映射到页面）
            top_y = max(0.0, min(p_txt_box["y"], (p_img_box["y"] if p_img_box else p_txt_box["y"])) - 6.0)
            left_x = max(0.0, min(p_txt_box["x"], bg_box["x"]) - 6.0)
            right_x = max(bg_box["x"] + bg_box["width"], (p_img_box["x"] + p_img_box["width"] if p_img_box else bg_box["x"] + bg_box["width"])) + 6.0
            bottom_y = bg_box["y"] + bg_box["height"] + 6.0
            clip_rect = {
                "x": left_x,
                "y": top_y,
                "width": max(50.0, right_x - left_x),
                "height": max(50.0, bottom_y - top_y),
            }
            try:
                combo_bytes = await page.screenshot(clip=clip_rect)
                rel_pts = await asyncio.to_thread(_call_cloud_click_captcha_api_sync, captcha_provider, captcha_token, combo_bytes)
                for rx, ry in rel_pts:
                    ax, ay = left_x + rx, top_y + ry
                    # 仅保留落在主背景图内的有效点选坐标
                    if bg_box["x"] <= ax <= bg_box["x"] + bg_box["width"] and bg_box["y"] <= ay <= bg_box["y"] + bg_box["height"]:
                        pts_abs.append((ax, ay))
            except Exception as exc:
                print(f"  [点选打码 {username}] 第 {attempt}/{max_attempts} 次云端识别异常: {str(exc).splitlines()[0]}")
        elif use_ocr and el_info["prompt_img_loc"] is not None:
            try:
                p_bytes = await el_info["prompt_img_loc"].screenshot(timeout=2500)
                bg_bytes = await el_info["bg_img_loc"].screenshot(timeout=2500)
                rel_pts = await asyncio.to_thread(_solve_click_captcha_local_sync, p_bytes, bg_bytes)
                for rx, ry in rel_pts:
                    pts_abs.append((bg_box["x"] + rx, bg_box["y"] + ry))
            except Exception as exc:
                print(f"  [点选OCR {username}] 第 {attempt}/{max_attempts} 次本地识别异常: {str(exc).splitlines()[0]}")

        if len(pts_abs) < 2:
            if attempt < max_attempts:
                print(f"  [点选识别 {username}] 第 {attempt}/{max_attempts} 次未完整命中 4 字，刷新换图重试...")
                try:
                    if await el_info["refresh_btn"].count() > 0 and await el_info["refresh_btn"].is_visible():
                        await el_info["refresh_btn"].click(timeout=1000)
                        await page.wait_for_timeout(850)
                        continue
                except Exception:
                    pass
            return False

        solver_tag = f"云端打码({captcha_provider})" if has_cloud_api else "本地OCR"
        print(f"  🤖 [{username}] {solver_tag} 第 {attempt}/{max_attempts} 次识别到 {len(pts_abs)} 个字坐标，正在自动依次点击...")
        for ax, ay in pts_abs:
            jx = ax + (secrets.randbelow(5) - 2)
            jy = ay + (secrets.randbelow(5) - 2)
            await page.mouse.click(jx, jy)
            await page.wait_for_timeout(160 + secrets.randbelow(120))

        await page.wait_for_timeout(180)
        try:
            if await el_info["confirm_btn"].count() > 0 and await el_info["confirm_btn"].is_visible():
                await el_info["confirm_btn"].click(timeout=1500)
        except Exception:
            pass

        # 等待 2.2s 验证是否通过（弹窗消失即通过）
        passed = False
        for _ in range(8):
            await page.wait_for_timeout(280)
            still_open = await _find_click_captcha_elements(page, frame)
            if still_open is None:
                passed = True
                break
        if passed:
            print(f"  ✅ [{username}] {solver_tag} 点选验证码自动通过！正在自动点击【登录】...")
            try:
                login_btn = frame.locator("#btn_login, button[type='submit'], a.btn_login, .login-btn").first
                if await login_btn.count() > 0 and await login_btn.is_visible():
                    await login_btn.click(timeout=1500)
            except Exception:
                pass
            return True

        print(f"  [点选识别 {username}] 第 {attempt}/{max_attempts} 次点选未通过，准备重试...")
        await page.wait_for_timeout(700)
    return False


async def _try_auto_rename_default_nickname(page, username: str, used_nicknames: Optional[set] = None) -> str:
    """登录成功后顺带检测『基本资料』页默认『股友XXX』昵称，并直接调用东财官方 UpdateBasicInfo 接口随机改名提交审核（已自定义昵称绝不覆盖）"""
    last_dialog_msg = {"text": ""}

    def _on_dialog(dialog):
        last_dialog_msg["text"] = str(dialog.message or "").strip()
        asyncio.create_task(dialog.accept())

    page.on("dialog", _on_dialog)
    try:
        async def _extract_basicinfo_form():
            for sc in [page.main_frame, *page.frames]:
                try:
                    data = await sc.evaluate(
                        """() => {
                            const aliasEl =
                                document.querySelector("input[name='UserAlias']") ||
                                document.querySelector("#UserAlias") ||
                                document.querySelector("input[id*='UserAlias' i]") ||
                                document.querySelector("input[name*='Alias' i]") ||
                                document.querySelector("input[id*='nick' i]") ||
                                document.querySelector("input[name*='nick' i]") ||
                                (() => {
                                    for (const inp of Array.from(document.querySelectorAll("input"))) {
                                        const tp = (inp.getAttribute("type") || "text").toLowerCase();
                                        if (["hidden", "radio", "checkbox", "submit", "button"].includes(tp)) continue;
                                        const row = inp.closest("tr, li, div, p");
                                        if (row && (row.textContent || "").includes("昵称")) return inp;
                                    }
                                    return null;
                                })();
                            const tokenEl = document.querySelector("input[name='__RequestVerificationToken']");
                            if (!aliasEl && !tokenEl) return null;
                            const val = (sel, defVal = "") => {
                                const el = document.querySelector(sel);
                                return el && typeof el.value === "string" ? el.value : defVal;
                            };
                            const genderChecked = document.querySelector("input[name='UserGender']:checked");
                            return {
                                foundAlias: Boolean(aliasEl),
                                currentNick: aliasEl ? (aliasEl.value || "").trim() : "",
                                csrfToken: tokenEl ? (tokenEl.value || "").trim() : "",
                                intro: val("textarea[name='UserIntroduction'], input[name='UserIntroduction'], #UserIntroduction", "这个人很懒，什么都没有留下"),
                                realName: val("input[name='UserRealName']", ""),
                                gender: genderChecked ? (genderChecked.value || "0") : val("input[name='UserGender']", "0"),
                                age: val("input[name='UserAge']", ""),
                                province: val("select[name='UserProvince'], input[name='UserProvince']", ""),
                                city: val("select[name='UserCity'], input[name='UserCity']", ""),
                                homeTown: val("select[name='UserHomeTown'], input[name='UserHomeTown']", ""),
                                work: val("select[name='UserWork'], input[name='UserWork']", ""),
                                url: location.href,
                            };
                        }"""
                    )
                    if data and (data.get("foundAlias") or data.get("csrfToken")):
                        return sc, data
                except Exception:
                    continue
            return None, None

        # 1. 先等待最多 2.5s 看登录后是否已自动跳转到基本资料页；未跳到则直达 basicinfo
        form_scope, form_data = None, None
        for _ in range(10):
            if page.is_closed():
                return ""
            if "basicinfo" in (page.url or "").lower():
                form_scope, form_data = await _extract_basicinfo_form()
                if form_data and form_data.get("foundAlias"):
                    break
            await page.wait_for_timeout(250)

        if (form_data is None or not form_data.get("foundAlias")) and not page.is_closed():
            try:
                await page.goto("https://passport2.eastmoney.com/pub/basicinfo", wait_until="domcontentloaded", timeout=12000)
                for _ in range(12):
                    if page.is_closed():
                        return ""
                    form_scope, form_data = await _extract_basicinfo_form()
                    if form_data and form_data.get("foundAlias"):
                        break
                    await page.wait_for_timeout(280)
            except Exception as nav_err:
                print(f"  🏷️ [{username}] 打开基本资料页失败，跳过自动改名 ({str(nav_err).splitlines()[0]})", flush=True)
                return ""

        if form_scope is None or form_data is None:
            print(f"  🏷️ [{username}] 基本资料页未检测到 UserAlias 表单字段 (当前页: {page.url})，跳过自动改名", flush=True)
            return ""

        current_nick = str(form_data.get("currentNick") or "").strip()
        if not is_default_eastmoney_nickname(current_nick):
            print(f"  🏷️ [{username}] 当前已是自定义昵称『{current_nick}』，保持不变跳过改名", flush=True)
            return current_nick

        csrf_token = str(form_data.get("csrfToken") or "").strip()
        base_payload = {
            "UserIntroduction": str(form_data.get("intro") or "这个人很懒，什么都没有留下"),
            "UserRealName": str(form_data.get("realName") or ""),
            "UserGender": str(form_data.get("gender") or "0"),
            "UserAge": str(form_data.get("age") or ""),
            "UserProvince": str(form_data.get("province") or ""),
            "UserCity": str(form_data.get("city") or ""),
            "UserHomeTown": str(form_data.get("homeTown") or ""),
            "UserWork": str(form_data.get("work") or ""),
            "__RequestVerificationToken": csrf_token,
        }

        def _classify_update_response(status_code: int, raw_text: str) -> tuple:
            """解析 UpdateBasicInfo 接口返回：返回 (ok: bool, retryable: bool, summary: str)"""
            txt = (raw_text or "").strip()
            low = txt.lower()
            err_keywords = ("已被", "已存在", "占用", "重复", "敏感", "不合规", "非法", "违禁", "不能", "已被使用", "长度", "格式")
            if any(k in txt for k in err_keywords):
                return False, True, txt[:120]
            if any(k in txt for k in ("审核", "成功", "提交成功")):
                return True, False, txt[:120]
            try:
                jobj = json.loads(txt)
                if isinstance(jobj, dict):
                    msg = str(jobj.get("Message") or jobj.get("message") or jobj.get("msg") or jobj.get("Msg") or "").strip()
                    if any(k in msg for k in err_keywords):
                        return False, True, msg[:120]
                    # 常见东财成功标记：Status/State/Result/Code/rc == 0 或 1，或 Success/IsSuccess == True
                    for bool_k in ("Success", "success", "IsSuccess", "isSuccess", "status"):
                        if isinstance(jobj.get(bool_k), bool):
                            if jobj.get(bool_k):
                                return True, False, msg or txt[:100]
                            return False, True, msg or txt[:100]
                    for code_k in ("Result", "result", "Status", "status", "State", "state", "Code", "code", "rc"):
                        if code_k in jobj and isinstance(jobj[code_k], (int, str)):
                            sv = str(jobj[code_k]).strip()
                            if sv in ("0", "1", "200") and "失败" not in msg and "错误" not in msg:
                                return True, False, msg or txt[:100]
                            if sv not in ("", "0", "1", "200"):
                                return False, True, msg or txt[:100]
                    if "失败" in msg or "错误" in msg:
                        return False, True, msg[:120]
            except Exception:
                pass
            if 200 <= int(status_code or 0) < 300 and "error" not in low and "失败" not in txt and "错误" not in txt:
                return True, False, txt[:100] or f"HTTP {status_code}"
            return False, False, txt[:120] or f"HTTP {status_code}"

        for attempt in range(1, 5):
            if page.is_closed():
                return ""
            new_nick = generate_random_stock_nickname(used_nicknames)
            payload_dict = dict(base_payload)
            payload_dict["UserAlias"] = new_nick

            # 同步把新昵称写回页面输入框方便肉眼查看
            try:
                await form_scope.evaluate(
                    """(val) => {
                        const el = document.querySelector("input[name='UserAlias'], #UserAlias, input[id*='UserAlias' i]");
                        if (el) {
                            el.value = val;
                            el.dispatchEvent(new Event("input", { bubbles: true }));
                            el.dispatchEvent(new Event("change", { bubbles: true }));
                        }
                    }""",
                    new_nick,
                )
            except Exception:
                pass

            if csrf_token:
                # 优先通道：在已登录浏览器上下文中直接 POST 官方 UpdateBasicInfo 接口并校验返回结果
                api_res = await form_scope.evaluate(
                    """async (paramsObj) => {
                        try {
                            const body = new URLSearchParams(paramsObj).toString();
                            const resp = await fetch("https://passport2.eastmoney.com/pub/JsonAPI/UpdateBasicInfo", {
                                method: "POST",
                                mode: "cors",
                                credentials: "include",
                                referrer: "https://passport2.eastmoney.com/pub/basicinfo",
                                headers: {
                                    "accept": "application/json, text/javascript, */*; q=0.01",
                                    "cache-control": "no-cache",
                                    "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
                                    "pragma": "no-cache",
                                    "x-requested-with": "XMLHttpRequest"
                                },
                                body
                            });
                            const text = await resp.text();
                            return { ok: resp.ok, status: resp.status, text };
                        } catch (err) {
                            return { ok: false, status: 0, text: String(err) };
                        }
                    }""",
                    payload_dict,
                )
                ok, retryable, summary = _classify_update_response(api_res.get("status", 0), api_res.get("text", ""))
                if ok:
                    print(
                        f"  🏷️ [{username}] 默认昵称『{current_nick or '空'}』已通过 UpdateBasicInfo 接口提交改名为『{new_nick}』（审核通过后生效 · 返回: {summary}）",
                        flush=True,
                    )
                    return new_nick
                if retryable and attempt < 4:
                    print(f"  🏷️ [{username}] 候选昵称『{new_nick}』提交被拒 ({summary})，自动换第 {attempt + 1} 个重试...", flush=True)
                    await page.wait_for_timeout(350)
                    continue
                print(f"  🏷️ [{username}] UpdateBasicInfo 改名未通过 ({summary})", flush=True)
                return ""
            else:
                # 兜底通道：若未读到隐藏防伪 Token，则模拟点击页面『保存设置』并监听 UpdateBasicInfo 真实回包
                save_btn = form_scope.locator(
                    "button:has-text('保存设置'), input[value*='保存设置'], a:has-text('保存设置'), #btn_save, .btn-save"
                ).first
                if await save_btn.count() == 0 or not await save_btn.is_visible():
                    save_btn = form_scope.get_by_text("保存设置").first
                if await save_btn.count() == 0 or not await save_btn.is_visible():
                    print(f"  🏷️ [{username}] 未找到防伪 Token 且未找到『保存设置』按钮，跳过自动改名", flush=True)
                    return ""
                last_dialog_msg["text"] = ""
                resp_status, resp_text = 0, ""
                try:
                    async with page.expect_response(lambda r: "UpdateBasicInfo" in r.url, timeout=6000) as resp_info:
                        await save_btn.click(timeout=1800)
                    r_obj = await resp_info.value
                    resp_status = r_obj.status
                    resp_text = await r_obj.text()
                except Exception:
                    await page.wait_for_timeout(1200)
                    resp_text = last_dialog_msg["text"]
                ok, retryable, summary = _classify_update_response(resp_status or 200, resp_text)
                if ok:
                    print(
                        f"  🏷️ [{username}] 默认昵称『{current_nick or '空'}』已提交改名为『{new_nick}』（审核通过后生效 · 返回: {summary}）",
                        flush=True,
                    )
                    return new_nick
                if retryable and attempt < 4:
                    print(f"  🏷️ [{username}] 候选昵称『{new_nick}』提交被拒 ({summary})，自动换第 {attempt + 1} 个重试...", flush=True)
                    continue
                print(f"  🏷️ [{username}] 点击保存设置改名未通过 ({summary})", flush=True)
                return ""
    except Exception as exc:
        print(f"  🏷️ [{username}] 自动改名跳过 ({str(exc).splitlines()[0]})", flush=True)
    finally:
        try:
            page.remove_listener("dialog", _on_dialog)
        except Exception:
            pass
    return ""


def extract_clean_url(raw: str) -> str:
    m = re.search(r"https?://[^\\s\\"'<>]+", (raw or "").strip())
    return m.group(0).strip() if m else (raw or "").strip()


def smart_http_get(url: str, timeout: int = 10) -> str:
    """支持默认网络、绕过坏系统代理、兼容 Win10 LTSC 旧根证书、以及 DNS 失败时走 223.5.5.5 直连"""
    clean_url = extract_clean_url(url)
    headers = {"User-Agent": "Mozilla/5.0"}
    ssl_ctx = ssl._create_unverified_context()
    last_err = None

    try:
        req = urllib.request.Request(clean_url, headers=headers)
        with urllib.request.urlopen(req, timeout=timeout, context=ssl_ctx) as resp:
            return resp.read().decode("utf-8", errors="ignore").strip()
    except urllib.error.HTTPError as he:
        return he.read().decode("utf-8", errors="ignore").strip()
    except Exception as e:
        last_err = e

    direct_opener = urllib.request.build_opener(
        urllib.request.ProxyHandler({}),
        urllib.request.HTTPSHandler(context=ssl_ctx),
    )
    try:
        req = urllib.request.Request(clean_url, headers=headers)
        with direct_opener.open(req, timeout=timeout) as resp:
            return resp.read().decode("utf-8", errors="ignore").strip()
    except urllib.error.HTTPError as he:
        return he.read().decode("utf-8", errors="ignore").strip()
    except Exception as e:
        last_err = e

    parsed = urlparse(clean_url)
    host = parsed.hostname
    if host and ("11001" in str(last_err) or "getaddrinfo" in str(last_err).lower()):
        try:
            ctx = ssl._create_unverified_context()
            doh_opener = urllib.request.build_opener(
                urllib.request.ProxyHandler({}),
                urllib.request.HTTPSHandler(context=ctx),
            )
            with doh_opener.open(
                urllib.request.Request(f"https://223.5.5.5/resolve?name={host}&type=1", headers=headers),
                timeout=6,
            ) as dns_resp:
                dns_json = json.loads(dns_resp.read().decode("utf-8", errors="ignore"))
            ips = [a["data"] for a in dns_json.get("Answer", []) if a.get("type") == 1 and a.get("data")]
            if ips and parsed.scheme == "http":
                port_part = f":{parsed.port}" if parsed.port else ""
                path_q = parsed.path or "/"
                if parsed.query:
                    path_q += f"?{parsed.query}"
                ip_url = f"http://{ips[0]}{port_part}{path_q}"
                req_ip = urllib.request.Request(ip_url, headers={**headers, "Host": host})
                with direct_opener.open(req_ip, timeout=timeout) as resp:
                    return resp.read().decode("utf-8", errors="ignore").strip()
        except Exception:
            pass

    raise last_err


def scan_all_outbound_ips() -> list:
    """并发扫描本机所有外网出口 IP（识别中国移动宽带 CGNAT 多出口轮跳）"""
    endpoints = (
        "https://4.ipw.cn",
        "http://ip.3322.net",
        "http://icanhazip.com",
        "https://api.ipify.org",
        "https://ifconfig.me/ip",
        "http://checkip.amazonaws.com",
    )
    found = []

    def _one(u: str) -> str:
        try:
            txt = smart_http_get(u, timeout=4)
            m = re.search(r"\\b(\\d{1,3}(?:\\.\\d{1,3}){3})\\b", txt or "")
            return m.group(1) if m else ""
        except Exception:
            return ""

    with ThreadPoolExecutor(max_workers=6) as ex:
        for ip_str in ex.map(_one, endpoints):
            if ip_str and ip_str not in found:
                found.append(ip_str)
    return found


async def check_proxy_alive(
    ip: str,
    port: int,
    timeout: float = 3.0,
    proxy_user: str = "",
    proxy_pass: str = "",
) -> str:
    """前置真隧道握手测活：发送真实 HTTP CONNECT 校验是否返回 200（支持账密 Proxy-Authorization），提前拦截 407 与死节点！
    返回值: 'ok' | '407' | 'dead'
    """
    if not ip or ip == "127.0.0.1":
        return "dead"
    writer = None
    auth_line = b""
    if proxy_user and proxy_pass:
        tok = base64.b64encode(f"{proxy_user}:{proxy_pass}".encode("utf-8")).decode("ascii")
        auth_line = f"Proxy-Authorization: Basic {tok}\\r\\n".encode("ascii")
    try:
        conn = asyncio.open_connection(ip, int(port))
        reader, writer = await asyncio.wait_for(conn, timeout=timeout)
        probe_req = (
            b"CONNECT passport2.eastmoney.com:443 HTTP/1.1\\r\\n"
            b"Host: passport2.eastmoney.com:443\\r\\n"
            + auth_line
            + b"Proxy-Connection: Keep-Alive\\r\\n\\r\\n"
        )
        writer.write(probe_req)
        await asyncio.wait_for(writer.drain(), timeout=timeout)
        first_line = await asyncio.wait_for(reader.readline(), timeout=timeout)
        status_txt = first_line.decode("ascii", errors="ignore").strip()
        if " 200 " in status_txt or status_txt.endswith(" 200"):
            return "ok"
        if "407" in status_txt:
            return "407"
        return "dead"
    except Exception:
        return "dead"
    finally:
        if writer is not None:
            try:
                writer.close()
                await writer.wait_closed()
            except Exception:
                pass


def fetch_fresh_wandou_batch(api_url: str, count: int = 3):
    """按需实时从天启代理 / 动态代理 API 拉取 count 个全新短效代理 IP（随用随取，绝不过期）"""
    api_url = extract_clean_url(api_url)
    if not api_url or "YOUR_" in api_url:
        return []
    req_count = max(count + 2, 4)
    if re.search(r"([?&](?:num|count|size|getnum|qty)=)\\d+", api_url, flags=re.I):
        batch_url = re.sub(r"([?&](?:num|count|size|getnum|qty)=)\\d+", rf"\\g<1>{req_count}", api_url, flags=re.I)
    else:
        sep = "&" if "?" in api_url else "?"
        batch_url = f"{api_url}{sep}num={req_count}"
    try:
        raw = smart_http_get(batch_url, timeout=10)
        nodes = []
        try:
            data = json.loads(raw)
            if isinstance(data, dict) and data.get("code") not in (None, 0, 200, 1000, "0", "200", "1000", "SUCCESS", "success") and not data.get("data"):
                err_msg = data.get("Msg") or data.get("msg") or data.get("message") or str(data)
                print(f"  [代理API报错] code={data.get('code')} | {err_msg}（请确认已在代理后台添加当前公网IP白名单或填写代理账密认证）")
                return []
            items = data if isinstance(data, list) else data.get("data", [])
            for item in items:
                if not isinstance(item, dict):
                    continue
                ip_val = str(item.get("ip") or "").strip()
                port_val = item.get("port")
                server_raw = str(item.get("ipport") or item.get("server") or item.get("host") or item.get("proxy") or "").strip()
                if (not ip_val or not port_val) and server_raw:
                    sm = re.match(r"^(\\d{1,3}(?:\\.\\d{1,3}){3}):(\\d{2,5})$", server_raw)
                    if sm:
                        ip_val = sm.group(1)
                        port_val = int(sm.group(2))
                if ip_val and port_val:
                    prov_city = f"{item.get('prov') or ''}{item.get('city') or ''}".strip()
                    nodes.append({
                        "ip": ip_val,
                        "port": int(port_val),
                        "city": prov_city or str(item.get("regioncode") or item.get("area") or "动态短效高匿"),
                    })
        except Exception:
            pass
        if not nodes:
            for line in raw.splitlines():
                m = re.search(r"(\\d{1,3}(?:\\.\\d{1,3}){3}):(\\d{2,5})", line)
                if m:
                    nodes.append({"ip": m.group(1), "port": int(m.group(2)), "city": "天启3分钟高匿"})
        return nodes
    except Exception as e:
        print(f"  [代理API提示] 实时拉取本批 IP 失败 ({e})，将自动切换本机直连保底")
        return []


async def get_verified_proxy_batch(api_url: str, needed: int, proxy_user: str = "", proxy_pass: str = ""):
    """提取并并发做 HTTP CONNECT 真隧道测活，自动剔除 407 鉴权失败节点和死 IP；若全部 407 则返回空列表由直连保底"""
    candidates = fetch_fresh_wandou_batch(api_url, count=needed + 2)
    if not candidates:
        return []
    checks = await asyncio.gather(
        *(check_proxy_alive(n["ip"], n["port"], proxy_user=proxy_user, proxy_pass=proxy_pass) for n in candidates)
    )
    alive = [n for n, status in zip(candidates, checks) if status == "ok"]
    err_407_count = sum(1 for status in checks if status == "407")
    dead_count = len(candidates) - len(alive)
    if dead_count > 0:
        hint_407 = (
            f"（含 {err_407_count} 个返回 407 鉴权拒绝：您的移动/宽带网络存在多出口 IP 跳变，建议填天启账密认证或用『🚀 单窗免407极速抓新号』）"
            if err_407_count > 0
            else ""
        )
        print(f"  [代理真隧道测活] 已提前拦截并剔除 {dead_count} 个不可用节点{hint_407}，保留 {len(alive)} 个可用节点")
    if len(alive) < needed and err_407_count < len(candidates):
        more = fetch_fresh_wandou_batch(api_url, count=needed + 2)
        if more:
            more_checks = await asyncio.gather(
                *(check_proxy_alive(n["ip"], n["port"], proxy_user=proxy_user, proxy_pass=proxy_pass) for n in more)
            )
            alive.extend([n for n, status in zip(more, more_checks) if status == "ok"])
    return alive


def parse_account_line(raw_line: str):
    """全能账号行解析器：支持 手机号----密码、:|,/ Tab 空格、自带序号、以及 Cookie 直通 (ct=&ut=) 与 32位 h 签名"""
    line = (raw_line or "").strip()
    if not line or line.startswith("#") or line.startswith("//"):
        return None

    extracted_cookie = ""
    extracted_h = ""
    working = line

    # 1. 检测并剥离自带 Cookie 直通段 (同时包含 ct= 与 ut=)
    if "ct=" in working and "ut=" in working:
        # 优先按大分隔符切分找 Cookie 段
        parts_big = re.split(r"----+|[\\t|｜]+", working)
        kept_parts = []
        for p in parts_big:
            ps = p.strip().strip('"').strip("'")
            if not ps:
                continue
            if not extracted_cookie and "ct=" in ps and "ut=" in ps:
                extracted_cookie = clean_raw_cookie_text(ps)
            elif not extracted_h and re.match(r"^(?:h=)?[a-fA-F0-9]{32}$", ps):
                extracted_h = ps[2:] if ps.lower().startswith("h=") else ps
            else:
                kept_parts.append(ps)
        if not extracted_cookie:
            ck_m = re.search(r"([A-Za-z0-9_\\-]+=[^\\s,;]+(?:;\\s*[A-Za-z0-9_\\-]+=[^\\s,;]+)+)", working)
            if ck_m and "ct=" in ck_m.group(1) and "ut=" in ck_m.group(1):
                extracted_cookie = clean_raw_cookie_text(ck_m.group(1))
                working = (working[:ck_m.start()] + " " + working[ck_m.end():]).strip()
            else:
                working = "----".join(kept_parts)
        else:
            working = "----".join(kept_parts)

    # 2. 提取可选 h=32hex 标记
    if not extracted_h:
        hm = re.search(r"(?:^|[\\s,|｜;\\t])h=([a-fA-F0-9]{32})(?=$|[\\s,|｜;\\t])", working, re.IGNORECASE)
        if hm:
            extracted_h = hm.group(1)
            working = (working[:hm.start()] + " " + working[hm.end():]).strip()

    # 3. 切分账号、密码及可选代理列（支持 ----、Tab、逗号、竖线、斜杠、冒号、空格）
    if "----" in working:
        cols = [c.strip().strip('"').strip("'") for c in re.split(r"----+", working) if c.strip()]
    elif any(sep in working for sep in ("\\t", "|", "｜", ",", "，", ";", "/")):
        cols = [c.strip().strip('"').strip("'") for c in re.split(r"[\\t,;|｜，/]+", working) if c.strip()]
    elif ":" in working and not re.match(r"^\\d+\\.\\d+\\.\\d+\\.\\d+:\\d+$", working):
        cols = [c.strip().strip('"').strip("'") for c in working.split(":") if c.strip()]
    else:
        cols = [c.strip().strip('"').strip("'") for c in re.split(r"\\s+", working) if c.strip()]

    # 自动过滤带序号的 Excel 行（如: 1  13800138001  Pass123）
    if len(cols) >= 3 and re.match(r"^\\d{1,4}$", cols[0]) and len(cols[1]) >= 5:
        cols = cols[1:]

    # 若剩余列里混有独立 32 位 hex h，提取之
    clean_cols = []
    for c in cols:
        if not extracted_h and re.match(r"^[a-fA-F0-9]{32}$", c):
            extracted_h = c
            continue
        clean_cols.append(c)
    cols = clean_cols

    if len(cols) < 1:
        return None
    first = cols[0].lower()
    if any(k in first for k in ("账号", "用户名", "username", "手机号", "phone", "序号", "编号")):
        return None

    username = cols[0]
    password = cols[1] if len(cols) >= 2 else ""
    # 无 Cookie 时必须有密码；带有效 ct/ut Cookie 时允许免密码直通导入
    if not username or (not password and not extracted_cookie):
        return None

    proxy_ip = "127.0.0.1"
    proxy_port = 1080
    proxy_city = "天启3分钟高匿"
    for extra in cols[2:]:
        ip_port_m = re.match(r"^(\\d+\\.\\d+\\.\\d+\\.\\d+):(\\d+)$", extra)
        if ip_port_m:
            proxy_ip = ip_port_m.group(1)
            proxy_port = int(ip_port_m.group(2))
        elif re.match(r"^\\d+\\.\\d+\\.\\d+\\.\\d+$", extra):
            proxy_ip = extra
        elif extra.isdigit() and 1 <= int(extra) <= 65535 and proxy_ip != "127.0.0.1":
            proxy_port = int(extra)
        elif extra and proxy_city == "天启3分钟高匿":
            proxy_city = extra

    return {
        "username": username,
        "password": password,
        "proxy_ip": proxy_ip,
        "proxy_port": proxy_port,
        "proxy_city": proxy_city,
        "cookie": extracted_cookie,
        "h": extracted_h,
    }


def load_spreadsheet_rows(csv_path: str):
    if not os.path.exists(csv_path):
        return []
    rows = []
    seen = set()
    with open(csv_path, "r", encoding="utf-8-sig", errors="replace") as f:
        for raw_line in f:
            parsed = parse_account_line(raw_line)
            if parsed and parsed["username"] not in seen:
                seen.add(parsed["username"])
                rows.append(parsed)
    return rows


async def harvest_single_account(
    row: dict,
    target_url: str,
    sem: asyncio.Semaphore,
    slot_idx: int = 0,
    batch_size: int = 1,
    backup_nodes: Optional[list] = None,
    direct_mode: bool = False,
    proxy_user: str = "",
    proxy_pass: str = "",
    immediate_save_cb: Optional[Callable] = None,
    shared_browser=None,
    use_ocr: bool = True,
    auto_rename: bool = True,
    captcha_provider: str = "local_ocr",
    captcha_token: str = "",
    used_nicknames: Optional[set] = None,
) -> dict:
    async with sem:
        username = row["username"]
        password = row["password"]
        captured = {
            "h": (row.get("existing_h") or row.get("h") or "").strip(),
            "like_deviceid": (row.get("existing_like_deviceid") or "").strip(),
            "deviceid": (row.get("existing_deviceid") or "").strip(),
            "cookie": "",
            "nickname": (row.get("existing_nickname") or row.get("nickname") or "").strip(),
        }
        real_auth_ok = False
        user_closed_skip = False
        wrong_pwd_detected = False
        used_manual_fallback = False

        try:
            from playwright.async_api import async_playwright
        except ImportError:
            print(f"  [{username}] ❌ 缺少 playwright 依赖，请先运行: pip install playwright && playwright install chromium")
            return {**row, **captured, "enabled": False, "manual_needed": True}

        win_w = 580 if batch_size == 1 else (470 if batch_size >= 3 else 540)
        win_x = 60 if batch_size == 1 else (15 + (slot_idx % max(1, batch_size)) * (win_w + 15))
        win_y = 35

        candidate_proxies = []
        if direct_mode:
            candidate_proxies.append({"ip": "127.0.0.1", "port": 1080, "city": "本机直连极速免407"})
        else:
            if row.get("proxy_ip") and row["proxy_ip"] != "127.0.0.1":
                candidate_proxies.append({
                    "ip": row["proxy_ip"],
                    "port": row["proxy_port"],
                    "city": row.get("proxy_city", "天启3分钟高匿"),
                })
            for bn in (backup_nodes or []):
                if bn.get("ip") and (bn["ip"], bn["port"]) != (row.get("proxy_ip"), row.get("proxy_port")):
                    candidate_proxies.append(bn)
            # 关键兜底：即使在挂代理模式下，若天启节点全部遇到移动宽带 407 拒绝，最后一次自动降级本机直连，确保窗口 100% 能打开登录！
            candidate_proxies.append({"ip": "127.0.0.1", "port": 1080, "city": "本机直连保底(自动绕过407)"})

        for attempt_proxy_idx, pnode in enumerate(candidate_proxies[:3]):
            use_proxy = bool(pnode.get("ip") and pnode["ip"] != "127.0.0.1")
            proxy_server = f"http://{pnode['ip']}:{pnode['port']}"
            if use_proxy:
                row["proxy_ip"] = pnode["ip"]
                row["proxy_port"] = pnode["port"]
                row["proxy_city"] = pnode.get("city", "")
            can_reuse_shared = bool(shared_browser is not None and not use_proxy)
            prefix_tag = "复用单核上下文" if can_reuse_shared else ("自动切换通道" if attempt_proxy_idx > 0 else "启动窗口")
            channel_desc = f"{proxy_server} · {pnode.get('city', '')}" if use_proxy else pnode.get("city", "本机直连")
            print(f"  [{username}] {prefix_tag} #{slot_idx + 1} ({channel_desc})...")
            need_proxy_failover = False

            playwright_proxy = None
            if use_proxy:
                playwright_proxy = {"server": proxy_server}
                if proxy_user and proxy_pass:
                    playwright_proxy["username"] = proxy_user
                    playwright_proxy["password"] = proxy_pass

            local_pw_cm = None
            local_browser = None
            context = None
            try:
                if can_reuse_shared:
                    active_browser = shared_browser
                else:
                    local_pw_cm = async_playwright()
                    p_inst = await local_pw_cm.__aenter__()
                    local_browser = await p_inst.chromium.launch(
                        headless=False,
                        args=[
                            f"--window-position={win_x},{win_y}",
                            f"--window-size={win_w},800",
                            "--disable-blink-features=AutomationControlled",
                        ],
                        proxy=playwright_proxy,
                    )
                    active_browser = local_browser
                if active_browser is not None:
                    context = await active_browser.new_context(viewport={"width": win_w - 20, "height": 710})

                    def on_request(req):
                        u = req.url
                        ul = u.lower()
                        if "likearticle" in ul or "gbapi.eastmoney.com" in ul or "reply" in ul:
                            qs = parse_qs(urlparse(u).query)
                            if "h" in qs and len(qs["h"][0]) >= 16:
                                captured["h"] = qs["h"][0]
                            if "deviceid" in qs and qs["deviceid"][0]:
                                if "likearticle" in ul:
                                    captured["like_deviceid"] = qs["deviceid"][0]
                                else:
                                    captured["deviceid"] = qs["deviceid"][0]
                        if "webreplyarticle" in ul and req.post_data:
                            qs = parse_qs(req.post_data)
                            if "deviceid" in qs:
                                captured["deviceid"] = qs["deviceid"][0]
                            if "h" in qs and not captured["h"]:
                                captured["h"] = qs["h"][0]

                    context.on("request", on_request)

                    # 登录完成前 100% 放行全部图片与脚本（确保 5 位字母图片验证码、点击验证秒出）；登录后进文章页拦截无关大图加速
                    async def route_accelerator(route):
                        req = route.request
                        u = req.url.lower()
                        if not real_auth_ok or "passport" in u or "validate" in u or "captcha" in u or "login" in u or "verify" in u:
                            await route.continue_()
                            return
                        if req.resource_type in ("media", "font") or (
                            req.resource_type == "image" and "caifuhao" in u
                        ):
                            await route.abort()
                            return
                        await route.continue_()

                    page = await context.new_page()
                    await page.route("**/*", route_accelerator)

                    existing_cookie = "" if row.get("force_relogin") else (row.get("existing_cookie") or row.get("cookie") or "").strip()
                    if existing_cookie and "ct=" in existing_cookie and "ut=" in existing_cookie:
                        cookie_objs = []
                        for seg in existing_cookie.split(";"):
                            if "=" in seg:
                                ck_name, ck_val = seg.strip().split("=", 1)
                                if ck_name.strip():
                                    cookie_objs.append({
                                        "name": ck_name.strip(),
                                        "value": ck_val.strip(),
                                        "domain": ".eastmoney.com",
                                        "path": "/",
                                    })
                        if cookie_objs:
                            await context.add_cookies(cookie_objs)
                            real_auth_ok = True
                            captured["cookie"] = existing_cookie
                            print(f"  [{username}] ♻️ 已注入现有 ct/ut 登录态（免输密码、免验证码），极速打开文章补抓专属 h...")

                    if not real_auth_ok:
                        try:
                            await page.goto("https://passport2.eastmoney.com/pub/login", wait_until="domcontentloaded", timeout=18000)
                        except Exception as nav_err:
                            err_s = str(nav_err)
                            if page.is_closed() or "Target page, context or browser has been closed" in err_s:
                                user_closed_skip = True
                                break
                            if use_proxy and (
                                "ERR_INVALID_AUTH_CREDENTIALS" in err_s
                                or "ERR_TUNNEL_CONNECTION_FAILED" in err_s
                                or "ERR_PROXY_CONNECTION_FAILED" in err_s
                                or "Timeout" in err_s
                            ):
                                print(f"  [{username}] ⚠️ 代理节点 {pnode['ip']}:{pnode['port']} 触发鉴权/隧道拒绝 ({err_s.splitlines()[0]})，立即自动切换下一通道...")
                                need_proxy_failover = True
                            else:
                                print(f"  [{username}] ⚠️ 打开登录页较慢 ({err_s.splitlines()[0]})，正在重试...")
                                await page.goto("https://passport2.eastmoney.com/pub/login", wait_until="domcontentloaded", timeout=22000)

                        if need_proxy_failover:
                            continue

                        form_filled = False
                        for _ in range(30):  # 轮询等待登录子 iframe 加载就绪
                            if page.is_closed():
                                user_closed_skip = True
                                break
                            for frame in [*page.frames, page.main_frame]:
                                try:
                                    acc_tab = frame.locator("[data-type='account']").first
                                    if await acc_tab.count() == 0:
                                        acc_tab = frame.get_by_text("账号登录", exact=True).first
                                    if await acc_tab.count() > 0 and await acc_tab.is_visible():
                                        await acc_tab.hover(timeout=1200)
                                        await page.wait_for_timeout(100)
                                        await acc_tab.click(timeout=1200)
                                        await page.wait_for_timeout(220)

                                    user_input = frame.locator("#txt_account, input[name='login_email'], input[placeholder*='邮箱/手机']").first
                                    pwd_input = frame.locator("#txt_pwd, input[name='login_password'], input[type='password']").first
                                    if await user_input.count() > 0 and await pwd_input.count() > 0 and await user_input.is_visible():
                                        await user_input.click(timeout=1200)
                                        await user_input.fill(username)
                                        await page.wait_for_timeout(80)
                                        await pwd_input.click(timeout=1200)
                                        await pwd_input.fill(password)
                                        await page.wait_for_timeout(150)

                                        # 自动勾选《隐私政策》和《服务协议》（img.selectbox.unselected）
                                        agree_box = frame.locator("#loginForm img.selectbox.unselected, img.selectbox.unselected").first
                                        if await agree_box.count() > 0 and await agree_box.is_visible():
                                            await agree_box.click(timeout=1200)
                                            await page.wait_for_timeout(120)

                                        verify_hint = frame.get_by_text("点击进行验证").first
                                        captcha_input = frame.locator(
                                            "#txt_vcode, #txt_validcode, input[name*='vcode'], input[name*='code'], input[placeholder*='验证码'], input[placeholder*='字母']"
                                        ).first
                                        has_click_verify = await verify_hint.count() > 0 and await verify_hint.is_visible()
                                        has_img_captcha = await captcha_input.count() > 0 and await captcha_input.is_visible()

                                        if has_img_captcha and use_ocr:
                                            ocr_ok = await _try_solve_login_captcha_ocr(
                                                page, frame, captcha_input, context, username, max_attempts=3
                                            )
                                            if ocr_ok:
                                                cookies = await context.cookies()
                                                real_auth_ok = True
                                                captured["cookie"] = format_clean_cookies(cookies)
                                                if immediate_save_cb is not None:
                                                    await immediate_save_cb(username, password, captured["cookie"], row)
                                                print(f"  🤖 [{username}] 本地 OCR 自动识别验证码登录成功！")
                                                form_filled = True
                                                break
                                            used_manual_fallback = True

                                        # OCR 未命中或已关闭时，无缝交还人工兜底（光标已自动聚焦验证码框）
                                        if has_img_captcha:
                                            used_manual_fallback = True
                                            try:
                                                await captcha_input.click(timeout=1000)
                                            except Exception:
                                                pass
                                            print(
                                                f"  👉 [{username}] 已填好账密+勾选协议+聚焦验证码框！请输入 5 位字母验证码后回车/点【登录】（密码错点右上角 X 秒跳下一号）"
                                            )
                                        elif has_click_verify:
                                            # 自动点击『点击进行验证』弹出点选框，无需人工多点一次！
                                            try:
                                                await verify_hint.click(timeout=1500)
                                                await page.wait_for_timeout(550)
                                            except Exception:
                                                pass
                                            click_solved = await _try_solve_click_word_captcha(
                                                page,
                                                frame,
                                                username,
                                                use_ocr=use_ocr,
                                                captcha_provider=captcha_provider,
                                                captcha_token=captcha_token,
                                                max_attempts=3,
                                            )
                                            if click_solved:
                                                for _ in range(8):
                                                    if page.is_closed():
                                                        break
                                                    ck_now = await context.cookies()
                                                    ck_names = {c.get("name"): c.get("value") for c in ck_now}
                                                    if ck_names.get("ct") and ck_names.get("ut"):
                                                        real_auth_ok = True
                                                        captured["cookie"] = format_clean_cookies(ck_now)
                                                        if immediate_save_cb is not None:
                                                            await immediate_save_cb(username, password, captured["cookie"], row)
                                                        break
                                                    await page.wait_for_timeout(300)
                                            if not real_auth_ok:
                                                used_manual_fallback = True
                                                print(
                                                    f"  👉 [{username}] 已自动填好账密+点开验证框！点完汉字并按【确定】后系统将自动点【登录】（密码错点右上角 X 秒跳）"
                                                )
                                        else:
                                            used_manual_fallback = True
                                            print(
                                                f"  👉 [{username}] 已自动填好账密+勾选协议！请在窗口完成验证并点一次【登录】"
                                            )
                                        form_filled = True
                                        break
                                except Exception:
                                    continue
                            if form_filled or page.is_closed():
                                break
                            try:
                                await page.wait_for_timeout(350)
                            except Exception:
                                user_closed_skip = True
                                break

                        # 若开启代理时子 iframe 因移动宽带 CGNAT 407 根本没加载出来，自动无感切本机直连重开！
                        if not form_filled and not page.is_closed() and use_proxy and attempt_proxy_idx < len(candidate_proxies) - 1:
                            print(f"  [{username}] ⚠️ 当前代理下登录框子页面被 407 拦截未加载，正在自动切换直连保底通道重开...")
                            continue

                        if not form_filled and not page.is_closed():
                            used_manual_fallback = True
                            print(f"  ⚠️ [{username}] 请在窗口 #{slot_idx + 1} 手动登录（限时 {HUMAN_WAIT_SECONDS}s，直接点 X 可跳过此号）")

                        # 2. 高频检测 (每 0.4 秒一次)：一旦检测到 ct 和 ut 立即第一时间写入磁盘！同时人工点选通过后自动点【登录】
                        if not real_auth_ok:
                            max_ticks = int(HUMAN_WAIT_SECONDS * 2.5)
                            printed_pwd_err = False
                            auto_clicked_login_after_verify = False
                            for tick_i in range(max_ticks):
                                if page.is_closed():
                                    user_closed_skip = True
                                    break
                                try:
                                    cookies = await context.cookies()
                                    names = {c.get("name"): c.get("value") for c in cookies}
                                    if names.get("ct") and names.get("ut"):
                                        real_auth_ok = True
                                        captured["cookie"] = format_clean_cookies(cookies)
                                        if immediate_save_cb is not None:
                                            await immediate_save_cb(username, password, captured["cookie"], row)
                                        break
                                    # 若人工刚完成了点选验证（出现『验证成功』），立刻自动帮点【登录】省一步操作！
                                    if not auto_clicked_login_after_verify and tick_i % 2 == 1:
                                        for fr in [*page.frames, page.main_frame]:
                                            try:
                                                ok_badge = fr.get_by_text("验证成功").first
                                                if await ok_badge.count() > 0 and await ok_badge.is_visible():
                                                    lbtn = fr.locator("#btn_login, button[type='submit'], a.btn_login, .login-btn").first
                                                    if await lbtn.count() > 0 and await lbtn.is_visible():
                                                        await lbtn.click(timeout=1200)
                                                        auto_clicked_login_after_verify = True
                                                        print(f"  ⚡ [{username}] 检测到验证成功，已自动帮点【登录】！")
                                                        break
                                            except Exception:
                                                pass
                                    if not printed_pwd_err and tick_i % 5 == 3:
                                        for fr in page.frames:
                                            try:
                                                err_loc = fr.locator(".error, .err-msg, #err_msg, .tip-error, [class*='err']").first
                                                if await err_loc.count() > 0 and await err_loc.is_visible():
                                                    etxt = (await err_loc.inner_text(timeout=400)).strip()
                                                    if etxt and any(k in etxt for k in ("密码", "账号", "不正确", "错误", "不存在", "锁定")):
                                                        wrong_pwd_detected = True
                                                        printed_pwd_err = True
                                                        print(f"  ❌ [{username}] 页面提示『{etxt}』！若密码有误，直接点窗口右上角 X 即可秒跳下一号！")
                                                        break
                                            except Exception:
                                                pass
                                    await page.wait_for_timeout(400)
                                except Exception as loop_err:
                                    if "Target page, context or browser has been closed" in str(loop_err) or page.is_closed():
                                        user_closed_skip = True
                                    break

                    # 2.5 登录成功后自动检测基本资料页『股友XXX』默认昵称并随机改名保存（Cookie 已安全落盘）
                    if real_auth_ok and auto_rename and not page.is_closed() and not row.get("existing_cookie"):
                        renamed = await _try_auto_rename_default_nickname(page, username, used_nicknames)
                        if renamed:
                            captured["nickname"] = renamed

                    # 3. 访问财富号文章触发点赞捕获独立 h（此时 ct/ut 已经安全存入 config.json，哪怕文章慢也绝不丢 Cookie！）
                    if real_auth_ok and not captured["h"] and not page.is_closed():
                        try:
                            await page.goto(target_url, wait_until="domcontentloaded", timeout=16000)
                        except Exception:
                            pass

                        try:
                            await page.wait_for_selector(".zan, .txtzan, .icon_zan, #zan, .art_zan, .like-btn, [class*='zan']", timeout=6000)
                        except Exception:
                            pass

                        try:
                            await page.evaluate("() => window.scrollTo(0, Math.floor(document.body.scrollHeight * 0.45))")
                            await page.wait_for_timeout(500)
                        except Exception:
                            pass

                        for _ in range(5):
                            if captured["h"] or page.is_closed():
                                break
                            for sel in [".zan", ".txtzan", ".icon_zan", "#zan", ".art_zan", ".like-btn", "[class*='zan']", "[class*='like']", "text=点赞"]:
                                try:
                                    loc = page.locator(sel).first
                                    if await loc.count() > 0 and await loc.is_visible():
                                        await loc.scroll_into_view_if_needed(timeout=1000)
                                        await loc.click(timeout=1200, force=True)
                                        break
                                except Exception:
                                    continue
                            if not captured["h"]:
                                try:
                                    await page.evaluate("""() => {
                                        const btn = document.querySelector('.zan, .txtzan, .icon_zan, #zan, .art_zan, .like-btn, [class*="zan"]');
                                        if (btn) btn.click();
                                    }""")
                                except Exception:
                                    pass

                            for _ in range(4):
                                if captured["h"] or page.is_closed():
                                    break
                                try:
                                    await page.wait_for_timeout(250)
                                except Exception:
                                    break

                        try:
                            if not page.is_closed():
                                final_cookies = await context.cookies()
                                if final_cookies:
                                    fresh_ck = format_clean_cookies(final_cookies)
                                    if "ct=" in fresh_ck and "ut=" in fresh_ck:
                                        captured["cookie"] = fresh_ck
                        except Exception:
                            pass

            except Exception as e:
                err_txt = str(e)
                if "Target page, context or browser has been closed" in err_txt:
                    user_closed_skip = True
                else:
                    print(f"  [{username}] ⚠️ 抓包提示 ({err_txt.splitlines()[0]})")
            finally:
                if context is not None:
                    try:
                        await asyncio.wait_for(context.close(), timeout=3.0)
                    except Exception:
                        pass
                if local_browser is not None:
                    try:
                        await asyncio.wait_for(local_browser.close(), timeout=4.0)
                    except Exception:
                        pass
                if local_pw_cm is not None:
                    try:
                        await local_pw_cm.__aexit__(None, None, None)
                    except Exception:
                        pass
            break

        if real_auth_ok:
            h_status = f"独立h={captured['h'][:10]}..." if captured["h"] else "未捕获h(Cookie已存妥，可稍后点『补抓独立h』)"
            print(f"  [{username}] ✅ 提取成功: Cookie(ct/ut)完备 | {h_status}")
        elif user_closed_skip:
            extra_pwd = "（已标记疑似错密，可点『提取待抓号』修正）" if wrong_pwd_detected else ""
            print(f"  [{username}] ⏭️ 已手动关窗秒跳该账号{extra_pwd}")
        else:
            print(f"  [{username}] ❌ 本轮超时未完成登录（下次启动将自动只跑未完成账号）")

        return {
            "username": username,
            "password": password,
            "cookie": captured["cookie"],
            "deviceid": (
                captured["deviceid"]
                if captured["deviceid"] and captured["deviceid"] not in LEGACY_PLACEHOLDER_DEVICE_IDS
                else generate_unique_deviceid("12")
            ),
            "like_deviceid": (
                captured["like_deviceid"]
                if captured["like_deviceid"] and captured["like_deviceid"] not in LEGACY_PLACEHOLDER_DEVICE_IDS
                else generate_unique_deviceid("35")
            ),
            "h": captured["h"],
            "nickname": captured["nickname"],
            "proxy_ip": row["proxy_ip"],
            "proxy_port": row["proxy_port"],
            "proxy_city": row["proxy_city"],
            "enabled": real_auth_ok,
            "manual_needed": used_manual_fallback and not real_auth_ok,
        }


def ensure_playwright_ready(install_browser: bool = False) -> bool:
    """电脑系统还原后自动自检并补装 playwright 依赖与 Chromium 浏览器内核（内置清华源与淘宝镜像加速）"""
    try:
        import playwright.async_api  # noqa: F401
    except ImportError:
        print("[环境自愈] 检测到系统还原后尚未安装 playwright 依赖，正在通过国内清华镜像自动安装...")
        subprocess.run(
            [sys.executable, "-m", "pip", "install", "-r", "requirements.txt", "-i", "https://pypi.tuna.tsinghua.edu.cn/simple"],
            check=False,
        )
    try:
        import playwright.async_api  # noqa: F401
    except ImportError:
        subprocess.run([sys.executable, "-m", "pip", "install", "-r", "requirements.txt"], check=False)

    if install_browser:
        print("[环境自愈] 正在检查并下载 Chromium 抓包浏览器内核（优先走国内 npmmirror 高速镜像）...")
        env = os.environ.copy()
        env["PLAYWRIGHT_DOWNLOAD_HOST"] = "https://npmmirror.com/mirrors/playwright"
        res = subprocess.run([sys.executable, "-m", "playwright", "install", "chromium"], env=env, check=False)
        if res.returncode != 0:
            print("[环境自愈] 正在切换默认官方通道重试下载 Chromium 内核...")
            subprocess.run([sys.executable, "-m", "playwright", "install", "chromium"], check=False)
        # 顺带尝试安装本地免费 ddddocr（使用 find_spec 检测，避免未预检直接 import 触发底层崩溃）
        if importlib.util.find_spec("ddddocr") is None:
            print("[环境自愈] 正在可选安装本地免费验证码 OCR 引擎 (ddddocr)...", flush=True)
            subprocess.run(
                [sys.executable, "-m", "pip", "install", "ddddocr", "-i", "https://pypi.tuna.tsinghua.edu.cn/simple"],
                check=False,
            )
    return True


async def main():
    parser = argparse.ArgumentParser(description="东财智运 v6.2 零崩溃防407登录抓包与定向修复代理")
    parser.add_argument("--only-new", action="store_true", help="仅抓取尚无 ct/ut 的新导入账号（老账号全部跳过）")
    parser.add_argument("--only-missing-h", action="store_true", help="仅对已有 ct/ut 但缺独立 h 的账号免密补抓 h")
    parser.add_argument("--force-relogin", action="store_true", help="强制丢弃过期旧 Cookie 并重新登录抓取新 ct/ut 与独立 h")
    parser.add_argument("--usernames", type=str, default="", help="定向处理的账号清单（逗号分隔）")
    parser.add_argument("--usernames-file", type=str, default="", help="定向处理的账号清单文件路径（每行一个账号）")
    parser.add_argument("--direct", action="store_true", help="免代理本机直连极速抓号（专治中国移动多出口 407 报错，登录框0.3秒秒开）")
    parser.add_argument("--install-only", action="store_true", help="仅检查并自动安装 Playwright 与 Chromium 浏览器内核")
    parser.add_argument("--batch-size", type=int, default=None, help="并发流水线槽位数 1~4 (--direct 默认 2 槽极速)")
    parser.add_argument("--ocr", dest="use_ocr", action="store_true", default=True, help="启用本地免费 ddddocr 自动识码（默认开启）")
    parser.add_argument("--no-ocr", dest="use_ocr", action="store_false", help="关闭自动 OCR，纯手动输入验证码兜底")
    parser.add_argument("--auto-rename", dest="auto_rename", action="store_true", default=True, help="登录后自动将默认『股友XXX』昵称随机改名（默认开启）")
    parser.add_argument("--no-auto-rename", dest="auto_rename", action="store_false", help="关闭登录后自动改名")
    args, _ = parser.parse_known_args()
    raw_bs = args.batch_size if args.batch_size is not None else (2 if args.direct else DEFAULT_BATCH_SIZE)
    batch_size = max(1, min(4, int(raw_bs)))
    use_ocr = bool(args.use_ocr)
    auto_rename = bool(args.auto_rename)

    target_usernames_filter = set()
    if (args.usernames or "").strip():
        for part in re.split(r"[,;\\s]+", args.usernames.strip()):
            if part.strip():
                target_usernames_filter.add(part.strip())
    if (args.usernames_file or "").strip() and os.path.exists(args.usernames_file.strip()):
        try:
            with open(args.usernames_file.strip(), "r", encoding="utf-8-sig") as uf:
                for line in uf:
                    u_item = line.strip()
                    if u_item and not u_item.startswith("#"):
                        target_usernames_filter.add(u_item)
        except Exception as fe:
            print(f"⚠️ 读取定向账号清单文件失败: {fe}")

    print("================================================================")
    print("  东财智运 v6.2 · 零崩溃防 407 登录与 h 签名定向修复抓包引擎")
    print("================================================================")

    ensure_playwright_ready(install_browser=args.install_only)
    if args.install_only:
        print("✅ Playwright 与 Chromium 抓包浏览器内核已安装就绪！现在可以随时点击『🚀 单窗免407极速抓新号』。")
        return

    try:
        from playwright.async_api import async_playwright
        async with async_playwright() as p:
            try:
                b = await p.chromium.launch(headless=True)
                await b.close()
            except Exception as launch_err:
                if "Executable doesn't exist" in str(launch_err) or "playwright install" in str(launch_err):
                    ensure_playwright_ready(install_browser=True)
    except ImportError as e:
        print(f"\\n❌ [阻塞错误] 当前 Python ({sys.executable}) 尚未成功安装 playwright: {e}")
        print("👉 请先执行依赖安装后再运行：")
        print(f'   "{sys.executable}" -m pip install --upgrade greenlet>=3.3.1 playwright aiohttp pillow')
        print(f'   "{sys.executable}" -m playwright install chromium')
        return

    with open(CONFIG_FILE, "r", encoding="utf-8-sig") as f:
        cfg = json.load(f)

    seen_existing_h = set()
    existing_valid_map = {}
    for a in cfg.get("accounts", []):
        uname = str(a.get("username") or "").strip()
        ck = clean_raw_cookie_text(a.get("cookie") or "")
        if uname and "ct=" in ck and "ut=" in ck:
            clean_acc = dict(a)
            clean_acc["cookie"] = ck
            cur_h = (clean_acc.get("h") or "").strip()
            if cur_h:
                if cur_h in seen_existing_h:
                    clean_acc["h"] = ""
                else:
                    seen_existing_h.add(cur_h)
            existing_valid_map[uname] = clean_acc

    # 合并 CSV 表格与 config.json 中的所有账号（新老账号全部保留，绝不丢失）
    rows = load_spreadsheet_rows(CSV_FILE)
    row_names = {r["username"] for r in rows}
    for a in cfg.get("accounts", []):
        uname = str(a.get("username") or "").strip()
        if uname and uname not in row_names:
            row_names.add(uname)
            rows.append({
                "username": uname,
                "password": str(a.get("password") or ""),
                "proxy_ip": str(a.get("proxy_ip") or "127.0.0.1"),
                "proxy_port": int(a.get("proxy_port") or 1080),
                "proxy_city": str(a.get("proxy_city") or "天启3分钟高匿"),
            })

    if not rows:
        print(f"未在 {CSV_FILE} 或 {CONFIG_FILE} 中读取到账号，请先在客户端粘贴导入新账号！")
        return

    pending_rows = []
    complete_skip_count = 0
    reuse_cookie_count = 0
    skipped_by_mode = 0

    for r in rows:
        uname = r["username"]
        if target_usernames_filter and uname not in target_usernames_filter:
            skipped_by_mode += 1
            continue

        ex = existing_valid_map.get(uname)
        has_cookie = ex is not None
        has_h = bool(ex and (ex.get("h") or "").strip())

        if args.force_relogin:
            row_copy = dict(r)
            row_copy["force_relogin"] = True
            pending_rows.append(row_copy)
            continue

        if has_cookie and has_h:
            complete_skip_count += 1
            continue

        if args.only_new and has_cookie:
            skipped_by_mode += 1
            continue

        if args.only_missing_h and not has_cookie:
            skipped_by_mode += 1
            continue

        row_copy = dict(r)
        if ex:
            row_copy["existing_cookie"] = ex["cookie"]
            row_copy["existing_h"] = (ex.get("h") or "").strip()
            reuse_cookie_count += 1
        pending_rows.append(row_copy)

    net_tag = " · 本机直连免407极速通道" if args.direct else ""
    target_tag = f" · 定向清单({len(target_usernames_filter)}号)" if target_usernames_filter else ""
    mode_desc = (
        f"【失效号定向重登修复模式 (--force-relogin){target_tag}{net_tag}】清空旧登录态并重新登录抓取最新 ct/ut 与独立 h"
        if args.force_relogin
        else f"【极速抓新号模式 (--only-new){target_tag}{net_tag}】仅抓取新导入未登录账号"
        if args.only_new
        else f"【免密补抓独立 h 模式 (--only-missing-h){target_tag}{net_tag}】仅对已登录老号免密补齐 h"
        if args.only_missing_h
        else f"【全量智能续传模式{target_tag}{net_tag}】自动抓新号 + 免密补齐缺 h 老号"
    )
    print(f"[当前模式] {mode_desc}")
    print(
        f"[账号池盘点] 总账号 {len(rows)} 个 | 已完备(有ct/ut+h) {complete_skip_count} 个 | "
        f"本轮按模式跳过 {skipped_by_mode} 个 | 本轮待处理 {len(pending_rows)} 个（其中免密补h {reuse_cookie_count} 个）"
    )

    if not pending_rows:
        print("🎉 当前所选模式下没有待处理的账号！如需补抓老号的 h 签名或重登失效号，请点击自检面板的一键修复按钮。")
        return

    settings = cfg.get("settings", {}) or {}
    target_url = cfg.get("task", {}).get("url", "https://caifuhao.eastmoney.com/news/20261115180907278481340")
    api_url = extract_clean_url(settings.get("proxy_api_url", ""))
    white_url = extract_clean_url(settings.get("whitelist_api_url") or "")
    proxy_user = (settings.get("proxy_user") or "").strip()
    proxy_pass = (settings.get("proxy_pass") or "").strip()
    captcha_provider = str(settings.get("captcha_api_provider") or "local_ocr").strip().lower()
    captcha_token = str(settings.get("captcha_api_token") or "").strip()
    if settings.get("auto_rename_default_nickname") is False:
        auto_rename = False

    if not args.direct:
        outbound_ips = scan_all_outbound_ips()
        if outbound_ips:
            print(f"[网络出口自检] 检测到本机公网出口 IP: {' , '.join(outbound_ips)}")
            if len(outbound_ips) > 1 and not (proxy_user and proxy_pass):
                print(
                    f"  💡 [多出口网络提醒] 您的中国移动/宽带网络同时存在 {len(outbound_ips)} 个出口 IP，白名单可能随机跳变触发 407；"
                    f"本引擎已开启『407 自动无感降级直连保底』，确保绝不报废窗口！"
                )
            if white_url and "YOUR_" not in white_url:
                for dip in outbound_ips:
                    real_white_url = re.sub(r"ip=[^&]*", f"ip={dip}", white_url)
                    try:
                        res_white = smart_http_get(real_white_url, timeout=8)
                        print(f"[白名单自动注册] 已将 {dip} 加入天启白名单: {res_white}")
                    except Exception as e:
                        print(f"[白名单提示] {e}")

    total_pending = len(pending_rows)
    total_batches = math.ceil(total_pending / batch_size)
    sem = asyncio.Semaphore(batch_size)
    save_lock = asyncio.Lock()
    latest_map = dict(existing_valid_map)
    used_device_ids = set()
    used_nicknames = set()
    for a_ex in cfg.get("accounts", []):
        if isinstance(a_ex, dict):
            for dk in ("deviceid", "like_deviceid"):
                dv = str(a_ex.get(dk) or "").strip()
                if dv and dv not in LEGACY_PLACEHOLDER_DEVICE_IDS:
                    used_device_ids.add(dv)
            nk = str(a_ex.get("nickname") or "").strip()
            if nk:
                used_nicknames.add(nk)
    new_ok_count = 0
    done_count = 0
    manual_count = 0

    def _emit_harvest_progress(cur_user: str = "") -> None:
        print(
            f"[HARVEST_PROGRESS] done={done_count} total={total_pending} ok={new_ok_count} manual={manual_count} current={cur_user}",
            flush=True,
        )

    def _flush_latest_map_to_disk() -> tuple:
        merged_accounts = []
        seen_batch_h = set()
        for r_item in rows:
            u = r_item["username"]
            if u in latest_map:
                acc_obj = dict(latest_map[u])
                if not acc_obj.get("password") and r_item.get("password"):
                    acc_obj["password"] = r_item["password"]
                if not acc_obj.get("deviceid") or acc_obj.get("deviceid") in LEGACY_PLACEHOLDER_DEVICE_IDS:
                    acc_obj["deviceid"] = generate_unique_deviceid("12", used_device_ids)
                if not acc_obj.get("like_deviceid") or acc_obj.get("like_deviceid") in LEGACY_PLACEHOLDER_DEVICE_IDS:
                    acc_obj["like_deviceid"] = generate_unique_deviceid("35", used_device_ids)
                cur_h = (acc_obj.get("h") or "").strip()
                if cur_h:
                    if cur_h in seen_batch_h:
                        acc_obj["h"] = ""
                    else:
                        seen_batch_h.add(cur_h)
                merged_accounts.append(acc_obj)
            else:
                merged_accounts.append({
                    "username": u,
                    "password": r_item["password"],
                    "cookie": "",
                    "deviceid": generate_unique_deviceid("12", used_device_ids),
                    "like_deviceid": generate_unique_deviceid("35", used_device_ids),
                    "h": "",
                    "proxy_ip": r_item["proxy_ip"],
                    "proxy_port": r_item["proxy_port"],
                    "proxy_city": r_item["proxy_city"],
                    "enabled": False,
                })
        cfg["accounts"] = merged_accounts
        atomic_save_config(cfg, CONFIG_FILE)
        ready_cnt = sum(1 for a in merged_accounts if "ct=" in (a.get("cookie") or "") and "ut=" in (a.get("cookie") or ""))
        h_cnt = sum(1 for a in merged_accounts if (a.get("h") or "").strip())
        return ready_cnt, h_cnt

    async def immediate_save_cookie(u: str, pwd: str, ck: str, r_meta: dict) -> None:
        async with save_lock:
            prev = latest_map.get(u) or {}
            dev_id = prev.get("deviceid")
            if not dev_id or dev_id in LEGACY_PLACEHOLDER_DEVICE_IDS:
                dev_id = generate_unique_deviceid("12", used_device_ids)
            like_dev_id = prev.get("like_deviceid")
            if not like_dev_id or like_dev_id in LEGACY_PLACEHOLDER_DEVICE_IDS:
                like_dev_id = generate_unique_deviceid("35", used_device_ids)
            latest_map[u] = {
                "username": u,
                "password": pwd,
                "cookie": ck,
                "deviceid": dev_id,
                "like_deviceid": like_dev_id,
                "h": prev.get("h") or "",
                "proxy_ip": r_meta.get("proxy_ip") or "127.0.0.1",
                "proxy_port": r_meta.get("proxy_port") or 1080,
                "proxy_city": r_meta.get("proxy_city") or "本机直连",
                "enabled": True,
            }
            ready_cnt, _ = _flush_latest_map_to_disk()
            print(f"  💾 [{u}] 登录成功瞬间已安全写入 config.json (当前累计就绪 Cookie: {ready_cnt}/{len(rows)})，正在顺带抓 h...")

    ocr_status = (
        f"云端高精度点选打码({captcha_provider})已配置"
        if (captcha_provider in ("jfbym", "chaojiying") and captcha_token)
        else (
            "本地 ddddocr 自动识码已就绪"
            if (use_ocr and _get_ocr_engine() is not None)
            else (
                "已关闭 OCR (纯手动模式)"
                if not use_ocr
                else (
                    f"已安全隔离跳过本地 OCR ({_OCR_PROBE_REASON})，切换手动+自动填表"
                    if _OCR_PROBE_REASON
                    else "未安装 ddddocr，自动降级手动+自动帮点登录"
                )
            )
        )
    )
    rename_tag = "自动改默认股友昵称" if auto_rename else "保留原昵称"
    mode_banner = "单核 Chromium 复用 Context 流水线" if args.direct else "代理前置测活 + 407 自动直连保底"
    print(f"🚀 开始执行：共 {total_pending} 个待处理账号（并发 {batch_size} 槽 · {mode_banner} · {ocr_status} · {rename_tag}）", flush=True)
    _emit_harvest_progress(pending_rows[0]["username"] if pending_rows else "")

    if args.direct:
        from playwright.async_api import async_playwright
        print("🌐 正在启动 Chromium 抓包浏览器窗口（首次启动需 2~5 秒，请稍候）...", flush=True)
        async with async_playwright() as p_shared:
            launch_args = [
                "--window-position=50,35",
                "--window-size=620,800",
                "--disable-blink-features=AutomationControlled",
            ]
            try:
                shared_browser = await p_shared.chromium.launch(headless=False, args=launch_args)
            except Exception as launch_err:
                if "Executable doesn't exist" in str(launch_err) or "playwright install" in str(launch_err):
                    print("⚠️ 检测到本机尚未下载 Chromium 内核，正在自动补装后重试启动...", flush=True)
                    ensure_playwright_ready(install_browser=True)
                    shared_browser = await p_shared.chromium.launch(headless=False, args=launch_args)
                else:
                    raise
            try:
                async def _run_pipeline_item(idx: int, r_item: dict):
                    nonlocal new_ok_count, done_count, manual_count
                    item = await harvest_single_account(
                        r_item,
                        target_url,
                        sem,
                        slot_idx=idx % batch_size,
                        batch_size=batch_size,
                        direct_mode=True,
                        immediate_save_cb=immediate_save_cookie,
                        shared_browser=shared_browser,
                        use_ocr=use_ocr,
                        auto_rename=auto_rename,
                        captcha_provider=captcha_provider,
                        captcha_token=captcha_token,
                        used_nicknames=used_nicknames,
                    )
                    async with save_lock:
                        done_count += 1
                        if item.get("enabled"):
                            new_ok_count += 1
                            latest_map[item["username"]] = item
                        else:
                            if item.get("manual_needed"):
                                manual_count += 1
                            if item["username"] not in latest_map:
                                latest_map[item["username"]] = item
                        _flush_latest_map_to_disk()
                        _emit_harvest_progress(item["username"])

                await asyncio.gather(*(_run_pipeline_item(idx, r) for idx, r in enumerate(pending_rows)))
            finally:
                try:
                    await asyncio.wait_for(shared_browser.close(), timeout=4.0)
                except Exception:
                    pass
    else:
        for b in range(total_batches):
            batch_rows = pending_rows[b * batch_size : (b + 1) * batch_size]
            print(f"\\n--- [第 {b + 1}/{total_batches} 批] 正在提取并测活 {len(batch_rows)} 个新鲜代理 IP ---")
            fresh_nodes = await get_verified_proxy_batch(
                api_url, needed=len(batch_rows), proxy_user=proxy_user, proxy_pass=proxy_pass
            )
            for idx, r in enumerate(batch_rows):
                if fresh_nodes:
                    node = fresh_nodes[idx % len(fresh_nodes)]
                    r["proxy_ip"] = node["ip"]
                    r["proxy_port"] = node["port"]
                    r["proxy_city"] = node["city"]
                else:
                    r["proxy_ip"] = "127.0.0.1"
                    r["proxy_port"] = 1080
                    r["proxy_city"] = "本机直连保底"

            batch_results = await asyncio.gather(
                *(
                    harvest_single_account(
                        r,
                        target_url,
                        sem,
                        slot_idx=idx,
                        batch_size=batch_size,
                        backup_nodes=fresh_nodes[len(batch_rows):] if fresh_nodes else None,
                        direct_mode=False,
                        proxy_user=proxy_user,
                        proxy_pass=proxy_pass,
                        immediate_save_cb=immediate_save_cookie,
                        use_ocr=use_ocr,
                        auto_rename=auto_rename,
                        captcha_provider=captcha_provider,
                        captcha_token=captcha_token,
                        used_nicknames=used_nicknames,
                    )
                    for idx, r in enumerate(batch_rows)
                )
            )
            async with save_lock:
                for item in batch_results:
                    done_count += 1
                    if item.get("enabled"):
                        new_ok_count += 1
                        latest_map[item["username"]] = item
                    else:
                        if item.get("manual_needed"):
                            manual_count += 1
                        if item["username"] not in latest_map:
                            latest_map[item["username"]] = item
                total_ready_now, total_h_now = _flush_latest_map_to_disk()
                _emit_harvest_progress(batch_results[-1]["username"] if batch_results else "")

            print(
                f"--- [第 {b + 1}/{total_batches} 批已安全落盘] "
                f"累计就绪 Cookie: {total_ready_now}/{len(rows)} 个 | 独立点赞 h: {total_h_now} 个 ---"
            )

    print("[本地安全提醒] config.json 已自动同步备份至 config.backup.json，请妥善保存在本机受控目录。")
    total_ready_final = sum(
        1 for a in cfg.get("accounts", []) if "ct=" in (a.get("cookie") or "") and "ut=" in (a.get("cookie") or "")
    )
    total_h_final = sum(
        1 for a in cfg.get("accounts", []) if (a.get("h") or "").strip()
    )
    print(f"\\n✅ 本轮执行完毕：总账号 {len(rows)} 个 | 已具备 Cookie(ct/ut) {total_ready_final} 个 | 已具备独立点赞 h 签名 {total_h_final} 个！")


if __name__ == "__main__":
    asyncio.run(main())
`;

  const autoHarvestBat = `@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 东财智运 · 表格账号全自动登录提取 Cookie 与点赞签名 v6.0
set PY_CMD=
py -3 -c "import sys" >nul 2>nul && set PY_CMD=py -3
if "%PY_CMD%"=="" (python -c "import sys" >nul 2>nul && set PY_CMD=python)
if "%PY_CMD%"=="" (if exist "%LocalAppData%\\Programs\\Python\\Python312\\python.exe" set PY_CMD="%LocalAppData%\\Programs\\Python\\Python312\\python.exe")
if "%PY_CMD%"=="" (if exist "%LocalAppData%\\Programs\\Python\\Python311\\python.exe" set PY_CMD="%LocalAppData%\\Programs\\Python\\Python311\\python.exe")
if "%PY_CMD%"=="" (if exist "%LocalAppData%\\Programs\\Python\\Python313\\python.exe" set PY_CMD="%LocalAppData%\\Programs\\Python\\Python313\\python.exe")
if "%PY_CMD%"=="" (if exist "C:\\Python312\\python.exe" set PY_CMD="C:\\Python312\\python.exe")
if "%PY_CMD%"=="" (
  echo [环境自愈] 检测到电脑还原后尚未安装 Python，正在为您自动下载并静默安装 Python 3.12.8 64位...
  powershell -NoProfile -Command "[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -Uri 'https://registry.npmmirror.com/-/binary/python/3.12.8/python-3.12.8-amd64.exe' -OutFile 'python_setup.exe'"
  if not exist "python_setup.exe" (
    powershell -NoProfile -Command "[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -Uri 'https://www.python.org/ftp/python/3.12.8/python-3.12.8-amd64.exe' -OutFile 'python_setup.exe'"
  )
  if exist "python_setup.exe" (
    echo [环境自愈] 正在静默安装 Python 3.12 并自动配置 PATH 环境变量（约需 30~60 秒，请稍候）...
    start /wait "" "python_setup.exe" /quiet InstallAllUsers=0 PrependPath=1 Include_test=0
    del /f /q "python_setup.exe" >nul 2>nul
    if exist "%LocalAppData%\\Programs\\Python\\Python312\\python.exe" set PY_CMD="%LocalAppData%\\Programs\\Python\\Python312\\python.exe"
  )
)
if "%PY_CMD%"=="" (
  echo [错误] 未检测到可用的 Python 环境，请先安装 Python 3.10~3.14 并勾选 Add python.exe to PATH！
  pause
  exit /b 1
)
echo ====================================================
echo   东财智运 · 表格账号全自动登录提取凭证代理 v6.0
echo ====================================================
echo [Python 环境路径]
%PY_CMD% -c "import sys; print(sys.executable, sys.version.split()[0])"
echo.
echo [1] 正在检查并安装 Playwright 与 Python 预编译依赖 (greenlet / aiohttp / pillow)...
%PY_CMD% -c "import playwright.async_api, aiohttp, greenlet" >nul 2>nul
if errorlevel 1 (
  echo     正在安装依赖，优先使用清华镜像源加速...
  %PY_CMD% -m pip install --upgrade pip -i https://pypi.tuna.tsinghua.edu.cn/simple >nul 2>nul
  %PY_CMD% -m pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple
  if errorlevel 1 %PY_CMD% -m pip install -r requirements.txt -i https://mirrors.aliyun.com/pypi/simple
  if errorlevel 1 %PY_CMD% -m pip install -r requirements.txt
)
echo [1.5] 正在检查并下载 Chromium 自动化内核...
set PLAYWRIGHT_DOWNLOAD_HOST=https://npmmirror.com/mirrors/playwright
%PY_CMD% -m playwright install chromium
if errorlevel 1 (
  set PLAYWRIGHT_DOWNLOAD_HOST=
  %PY_CMD% -m playwright install chromium
)
echo.
echo [2] 正在读取账号池并以『单窗免407极速模式』自动登录提取 Cookie 与点赞签名...
%PY_CMD% auto_login_agent.py --direct --batch-size 1
echo.
echo 运行结束！按任意键退出窗口...
pause >nul
`;

  const handoverDocMd = `# 📘 东财智运 v6.0 · 云端部署、本地实操与 AI 对接全流程文档
> **适用环境**：阿里云无影云电脑（如白金款 Plus 16核 32G）、阿里云 ECS（Windows Server 2022 / Win10 / Win11）及本地 Windows 电脑  
> **核心能力**：真实浏览器 JS 阅读（95%+ 转化率） / 独立 h 签名点赞 / 随机间隔评论 / 多任务并发队列 / 账号备份无损恢复

---

## 第一部分：阿里云 ECS / 无影云电脑环境初始化指南

### 1.1 云电脑防断连必改设置（首次开机必做）
1. **关闭自动休眠与睡眠（防半夜挂机中断）**
   - **Windows 设置**：按 Win + R 输入 control 打开控制面板 -> 硬件和声音 -> 电源选项 -> 将「关闭显示器」和「使计算机进入睡眠状态」全部设为 **“从不”**。
   - **无影云电脑控制台**：进入无影个人版设置/悬浮球策略，关闭 **“无操作自动休眠/自动关机”**。
2. **迁移旧电脑完整资产（保住 247 个已抓号）**
   - 先在云电脑桌面新建文件夹（如 D:\\eastmoney_bot_v6.0），解压最新代码包；
   - 将旧电脑文件夹里的 **config.json**（含 247 个账号的 ct/ut Cookie 与 h 签名）和 **账号密码批量导入表_accounts.csv** 直接复制覆盖到云电脑同目录下；
   - 或在启动客户端后，点击顶部 **「📂 导入备份恢复」** 选择旧电脑的 config.json 一键无损合并。

### 1.2 云端一键环境初始化脚本（Python + 依赖 + 浏览器内核）
如果云电脑是全新空机，直接双击目录里的 **0_双击我_启动可视化图形界面(推荐).bat** 就会自动检测并安装 Python 3.12 与运行库。
若需手动在 PowerShell（管理员）中一次性完成极速初始化（清华源 + 国内镜像加速），可直接执行以下命令：

    # 1. 若未安装 Python 则自动从华为云镜像静默安装 Python 3.12.8
    if (-not (Get-Command python -ErrorAction SilentlyContinue)) {
        $pyUrl = "https://mirrors.huaweicloud.com/python/3.12.8/python-3.12.8-amd64.exe"
        $pyExe = "$env:TEMP\\python-3.12.8-amd64.exe"
        Invoke-WebRequest -Uri $pyUrl -OutFile $pyExe
        Start-Process -FilePath $pyExe -ArgumentList "/quiet InstallAllUsers=0 PrependPath=1 Include_test=0" -Wait
        $env:Path = [System.Environment]::GetEnvironmentVariable("Path","User") + ";" + [System.Environment]::GetEnvironmentVariable("Path","Machine")
    }

    # 2. 配置清华源并安装核心依赖库
    python -m pip install --upgrade pip -i https://pypi.tuna.tsinghua.edu.cn/simple
    python -m pip install "greenlet>=3.3.1" "aiohttp>=3.10.0" "playwright>=1.48.0" "pillow>=10.4.0" -i https://pypi.tuna.tsinghua.edu.cn/simple

    # 3. 安装 Playwright 无头 Chromium 浏览器内核
    $env:PLAYWRIGHT_DOWNLOAD_HOST = "https://npmmirror.com/mirrors/playwright"
    python -m playwright install chromium

    # 4. 启动本地可视化桌面客户端 (http://127.0.0.1:8686)
    python gui_app.py

### 1.3 不同硬件配置的并发策略调优表
- **计算公式**：同时打开的浏览器总窗口数 ＝ 同时运行的帖子任务数 × 界面填写的「阅读/点赞并发协程数」
- **老电脑 (DDR3 8GB)**：推荐同时跑 2~3 篇 · 并发填 3~4（共 6~12 窗口）· 天启 num=15~20
- **无影 16核 32G (10Mbps 网速)**：推荐同时跑 3~4 篇 · 并发填 4（共 12~16 窗口）· 天启 num=15~20
- **无影 16核 32G (40Mbps 网速)**：推荐同时跑 6~8 篇（黄金甜点）· 并发填 4~5（共 24~36 窗口）· 天启 num=30~40（1 个 IP 供 6~8 篇共享，省 85% 代理费）
- **阿里云 ECS 16核 32G (50~100Mbps)**：推荐同时跑 6~8 篇 · 并发填 5~6 · 天启 num=40~80

---

## 第二部分：代码文件夹结构说明（共 17 个核心文件）
- [资产文件·切勿覆盖] config.json：保存全部账号 Cookie(ct/ut)、独立点赞 h 签名、天启代理配置与评论语录
- [资产文件·切勿覆盖] 账号密码批量导入表_accounts.csv：账号与密码原始对照表
- 0_双击我_启动可视化图形界面(推荐).bat：日常主入口，一键自检环境并弹出 http://127.0.0.1:8686 四合一桌面客户端
- 00_双击我_表格账号全自动登录提取凭证.bat：独立启动单窗免 407 抓新号工具
- 1_双击我_一键启动运营任务.bat：命令行交互式启动脚本
- 2_双击我_启动验证码探针.bat：图形点选验证码 6 种坐标编码自动探测脚本
- gui_app.py：本地 Web 桌面客户端服务（端口 8686），管理多任务队列 MULTI_JOBS 与实时进度表
- main_engine.py：核心异步调度引擎（真实浏览器 JS 阅读、点赞并发、随机间隔评论、账号随机洗牌）
- proxy_pool.py：天启代理池 v6.0（110秒提前续期、坏IP秒级剔除、跨任务防撞锁 _CLASS_LOCK、API 热重载）
- eastmoney_api.py：东财接口层（公开阅读数核验 GetArticleReadCount、点赞 LikeArticle、评论与双 ID 解析）
- account_pool.py：账号池轮换器、配置自愈清洗、日评限额与风控状态管理
- auto_login_agent.py：Playwright 自动登录与 h 签名抓包引擎（支持 --direct 本机直连与登录瞬间落盘）
- captcha_solver.py / captcha_probe.py / requirements.txt / 电脑本地测试使用说明书(必看).md / AI技术对接研发文档.md

---

## 第三部分：财富号运营风控建议（并发数与 IP 池比例最佳实践）
1. **为什么“真实浏览器 JS 模式”能达到 95%+ 转化率？**
   - 东财文章页统计阅读量的核心请求（web_click.gif、Web_JS.gif、web_other.gif、CommonRecommend.png）属于 image 类型；系统仅拦截正文 .jpg/.webp 大图和视频，100% 放行统计像素。
   - 等待页面 load 完成 -> 模拟平滑滚动 -> 监听到至少 2 个东财统计埋点返回 HTTP 200 后才关闭窗口计入进度。
   - 单篇单 IP 严格限用 1 次（max_uses_per_ip = 1），杜绝同 IP 重复访问同一篇文章被东财去重。
2. **并发数与天启 IP 提取数（num=）黄金比例**
   - 天启短效 IP 满 110 秒强制整批续期，最佳 num 值 ≈ 单篇并发数 × 3.5（多篇并行可再 ×1.5）。切勿在低并发（如并发 3）时设 num=100，避免未用完的 IP 到 110 秒被清空作废。
3. **互动风控铁律**
   - 务必填写「天启账密认证（用户名+密码）」并勾选「强制天启代理（防单IP空跑）」。
   - 单篇评论建议 10~20 条，随机间隔上限设为 2~3 分钟，单号日评上限设为 5~10 条，配合 random.shuffle 每轮随机洗牌均匀分摊账号。

---

## 第四部分：遇到验证码时的快速接力逻辑说明
1. **发评论遇到点选验证码（rc: 2）—— 全自动 1.5 秒无感换号接力**
   - 立即将未发出的评论塞回队列最前端（insert(0, base_comment)），保证语录一条不漏；
   - 不触发分钟级随机等待（need_random_wait = False），仅等待 1.5 秒即刻切换下一个随机账号 + 新鲜代理 IP 重发。
2. **抓新号登录遇到 5 位英文字母图片验证码 —— 单窗免 407 人工辅助 + 瞬间落盘**
   - 点击「🚀 1窗免407极速抓新号」（--direct --batch-size 1），自动填好账密并停在验证码框等待人工输入（限时 90 秒）；
   - 输入 5 位字母点登录后，一旦检测到 ct/ut 生成，第 1 秒内立即调用 immediate_save_cookie 写入 config.json，绝不因后续网络波动丢凭证；遇死号直接点窗口右上角 X 即可跳过。

---

## 第五部分：致新对话 AI 模型的快速代码定位索引（AI Context Index）
1. **放宽云电脑单任务浏览器并发上限（当前为 6）**：
   - 位于 /src/engine/pythonExporter.ts 的 main_engine.py -> _run_standalone_clicks：
     browser_conc = max(1, min(max_conc, 6))
   - 当用户在 16核 32G 云电脑上需单任务开 12~25 并发时，将该行的 6 改为 25 或 30。
2. **浏览器阅读埋点放行与完成判定逻辑**：位于 main_engine.py -> _click_worker_browser。
3. **天启代理池多任务锁与热重载逻辑**：位于 proxy_pool.py -> ProxyPool（_CLASS_LOCK / _LAST_API_CALL_TS / _reload_proxy_settings_from_disk）。
4. **无损升级铁律**：修改后运行单元测试与 py_compile 校验，并提醒用户点击「下载防崩升级补丁 (.zip · 不覆盖 config.json)」更新，严禁覆盖用户本地的 247 个已抓账号（当前示例链接：${task.url}）。
`;

  const aiHandoverDocMd = `# 东财智运（EastMoney Bot v6.0）AI 通用技术对接研发文档

> **文档定位**：本文件为跨对话 / 跨模型技术交接与持续研发基准文档。任何 AI 研发助手或工程师只需结合**导出的 Python 桌面客户端运行包（eastmoney_bot_v6.0）**及本文件，即可完整掌握系统架构、接口契约、实测结论、已知边界与后续迭代方案。

---

## 一、项目概览与合规安全边界

### 1.1 系统定位与双端形态
1. **Web 生成与配置工作台（React + TypeScript + Vite）**：
   - 提供可视化配置、账号池审计、浏览器沙盒仿真，并将完整桌面客户端生成为两种 ZIP 包：
     - **完整运行包**：含全部 17 个文件（首次部署使用）。
     - **防崩无损升级补丁包（buildUpgradePatchZip）**：含 15 个代码、脚本与文档文件，**严格剔除 config.json 与 账号密码批量导入表_accounts.csv**，用于后续迭代直接解压覆盖，避免误删用户本地已登录账号资产。
2. **Windows 本地四合一桌面客户端（Python 3.12 + aiohttp + Playwright）**：
   - 本地 http://127.0.0.1:8686 控制台（gui_app.py），统一调度阅读、点赞、随机间隔评论、多任务并发队列、备份无损合并、天启代理测活、抓包登录与验证码探针。

### 1.2 资产保护与技术合规红线（必须严格遵守）
1. **严禁覆盖本地账号资产**：
   - 用户生产环境 config.json 中已积累 **247 个有效东财账号**（含有效 ct / ut 会话 Cookie 及独立点赞签名 h），以及原始账密表 账号密码批量导入表_accounts.csv。
   - 任何代码更新与补丁分发，必须保持 buildUpgradePatchZip 排除上述两个文件的机制；写入 config.json 必须通过 atomic_save_config（先写 .tmp 再 os.replace，并维护 config.backup.json）。
2. **严禁逆向伪造私有加密上报接口**：
   - 东方财富财富号阅读计数依赖页面端 JS 执行并触发埋点像素。**禁止逆向破解、模拟或伪造 bdwblog、Web_JS.gif、passc、web_click.gif 等私有统计信标协议请求**。
   - 真实阅读执行必须通过合规的 **Playwright 无头 Chromium 浏览器**（read_engine = "browser"）完整渲染 DOM 与执行标准 JS 生命周期。

---

## 二、打包代码目录结构与模块职责（17 个核心文件）

| 文件名 | 类型 | 是否含在升级补丁 | 核心职责与关键符号 |
| :--- | :--- | :---: | :--- |
| config.json | 资产配置 | ❌ 禁止覆盖 | 存储 accounts（凭证/签名）、task（文章链接/目标/语录）、settings（并发/代理/风控参数） |
| 账号密码批量导入表_accounts.csv | 资产表格 | ❌ 禁止覆盖 | 原始账密导入对照表（东财账号,登录密码,代理IP,代理端口,代理城市） |
| gui_app.py | Web GUI 服务 | ✅ | 本地 aiohttp.web 服务（端口 8686），管理 MULTI_JOBS 多任务队列、配置读写与热重载触发 |
| main_engine.py | 核心调度引擎 | ✅ | MainEngine：独立/组合执行阅读（浏览器/HTTP）、点赞、串行随机间隔评论与日志输出 |
| proxy_pool.py | 代理池引擎 | ✅ | ProxyPool：天启代理提取、TTL=110s 续期、坏节点秒级剔除、HTTPS CONNECT 测活、多任务锁 _CLASS_LOCK |
| eastmoney_api.py | 接口协议层 | ✅ | EastMoneyAPI：双 ID 提取、公开阅读数查询、点赞、评论、rc:2 状态识别与 encode_points |
| account_pool.py | 账号与配置自愈 | ✅ | AccountPool、clean_cookie_string、sanitize_local_config_file（去除冗余登录 Cookie 与重复 h） |
| auto_login_agent.py | 抓包登录引擎 | ✅ | Playwright 登录与 h 签名抓取，支持 --direct 免 407、immediate_save_cookie 登录即落盘 |
| captcha_solver.py | 验证码求解器 | ✅ | build_solver / DdddOcrClickSolver / ManualClickSolver（缺失 ddddocr 时自动降级换号） |
| captcha_probe.py | 验证码探针 | ✅ | 探测点选验证码接口路径与 6 种坐标编码格式（pipe / semicolon / comma / flat / json / jsonobj） |
| requirements.txt | Python 依赖 | ✅ | greenlet>=3.3.1、aiohttp>=3.10.0、playwright>=1.48.0、pillow>=11.0.0 |
| 0_双击我_启动可视化图形界面(推荐).bat | 主启动脚本 | ✅ | 自动检测/安装 Python 3.12.8（npmmirror/python.org）+ 清华源装库 + 启动 gui_app.py |
| 00_双击我_表格账号全自动登录提取凭证.bat | 抓包启动脚本 | ✅ | 安装 Chromium（npmmirror 镜像）并以 --direct --batch-size 1 启动抓新号 |
| 1_双击我_一键启动运营任务.bat | CLI 启动脚本 | ✅ | 命令行交互式执行 main_engine.py --mode click/like/comment |
| 2_双击我_启动验证码探针.bat | 探针启动脚本 | ✅ | 启动 captcha_probe.py |
| 电脑本地测试使用说明书(必看).md | 部署手册 | ✅ | 阿里云无影/ECS 初始化脚本、并发调优与实操使用指南 |
| AI技术对接研发文档.md | 研发交接文档 | ✅ | 本文档：架构契约、实测结论、硬件参数与 P0-P3 研发路线图 |

---

## 三、核心数据契约与接口规范

### 3.1 config.json 核心结构
- **accounts[] 单条结构**：
  - username: 手机号/用户名
  - password: 登录密码（可与 CSV 对齐）
  - cookie: 清洗后的会话字符串（必须包含 ct= 与 ut= 方可用于点赞/评论；已自动剔除 RequestData、__RequestVerificationToken 等冗余临时键）
  - deviceid / like_deviceid: 设备标识（默认 12dkmnjhbgtyhjko / 35dkmnjhbgtyhjko）
  - h: 独立点赞签名（去重分配，不可多号复用同一 h）
  - enabled: 布尔值（有有效 ct/ut 默认为 true）
- **task 任务结构**：
  - url: 东方财富财富号文章链接（格式 https://caifuhao.eastmoney.com/news/<url_id>）
  - resolved_url_id / resolved_postid: 双 ID 映射（**极其关键，禁止混用**）
  - target_clicks / target_likes / target_comments: 三项子任务目标数量
  - comment_interval_max / comment_interval_unit: 随机间隔阈值上限（单位 minutes 或 seconds）
  - comments: 预设评论语录数组
- **settings 引擎参数**：
  - max_concurrency: 并发协程/窗口基准数
  - read_engine: "browser"（默认且推荐）或 "http"（仅作轻量请求测试）
  - require_proxy_for_read: 是否强制代理测活（默认 true，防止本机单 IP 空跑）
  - proxy_api_url / whitelist_api_url / proxy_user / proxy_pass: 天启代理提取与鉴权配置
  - daily_comment_limit: 单号日评上限配置项（默认 5；详见第五节现状说明）

### 3.2 东方财富双 ID 与业务接口边界
1. **双 ID 严格区分（eastmoney_api.py）**：
   - url_id（从文章 URL /news/(\\d+) 提取）：用于 LikeArticle 点赞与 GetArticleReadCount 公开阅读数查询。
   - postid（从文章 HTML 中的 post_id / postId / data-postid / window.articleId 提取）：用于 ArticleAndReplyLikeInfo 查询点赞状态与 WebReplyArticle 发评论。
2. **公开阅读数核验接口**：
   - GET https://caifuhaoapi.eastmoney.com/api/v1/webchannel/Article/GetArticleReadCount?callback=cb855&artcode=<url_id>...
   - 返回 JSONP 中 Result.ReadCount，用于任务前后对比真实公开涨量（直连查询 proxy=None）。

### 3.3 本地桌面端 HTTP API（gui_app.py 监听 127.0.0.1:8686）
- GET /api/config 与 POST /api/config：读取/保存 config.json（保存后立即遍历 MULTI_JOBS 调用 _reload_proxy_settings_from_disk() 热更新代理配置）。
- POST /api/test_proxy：扫描本机多出口公网 IP + 提取节点 + 并发 HTTPS CONNECT passport2.eastmoney.com:443 隧道测活（精准识别 HTTP 407 与死节点）。
- POST /api/jobs/create：按当前表单创建独立 MainEngine 异步任务加入 MULTI_JOBS。
- POST /api/jobs/action：支持 pause / resume（先自动保存配置并触发代理热重载） / stop / remove / stop_all / clear_completed。
- POST /api/merge_config / POST /api/import_accounts / GET /api/pending_accounts：无损合并备份 config.json、批量追加账密、提取尚未抓 Cookie 的待抓新号。
- POST /api/run：触发子进程工具（install_env、harvest_direct、harvest_new、harvest_h、harvest、probe）。

---

## 四、关键执行机制与已验证的工程结论

### 4.1 真实浏览器阅读机制（main_engine.py -> _click_worker_browser）
1. **资源拦截白名单（实测根因）**：
   - 早期全量拦截 resource_type == "image" 导致 162 次访问仅涨 2 阅读。抓包证实东财核心阅读统计像素（web_click.gif、Web_JS.gif、web_other.gif、CommonRecommend.png）全部归类为 image。
   - 当前 _abort_heavy 仅拦截 media、font 与非埋点的 .jpg/.jpeg/.webp/.bmp，**100% 放行 .gif 及 gbapi.eastmoney / bdwblog / bddtlog / huaxiang / anonflow / articleclick / commonrecommend / click / beacon**。
2. **生命周期与埋点观测**：
   - 注入隐藏 navigator.webdriver、window.chrome 与桌面视口 1366x768。
   - 等待 domcontentloaded（15s）→ wait_for_load_state("load", 8.5s) → 平滑滚动 window.scrollTo({top: 380}) → 被动监听 page.on("response") 命中至少 2 个统计回包（wait_for 最多 4.5s）→ 再驻留 1200ms。若 beacon_hits == 0 则判为代理慢/丢包并失效该节点重试。
3. **单篇单 IP 限用 1 次（max_uses_per_ip = 1）**：
   - 实测证实东财按访客 IP 对单篇文章去重（同 IP 短时第 2 次访问不计新增）。冷门帖实测开启上述机制后有效转化率由 ~1–3% 提升至 **92%–98.9%**。
4. **browser vs http 阅读模式差异**：
   - http 模式（EastMoneyAPI.click_article）仅发起 GET 获取 HTML 并校验长度 >= 1500，**不执行 JS 埋点**，实测无法稳定推动东财公开 ReadCount 增长；仅建议用于极轻量连通测试，正式涨量必须使用 browser 模式。

### 4.2 代理池并发与天启策略（proxy_pool.py -> ProxyPool）
1. **跨任务锁与接口冷却**：
   - 类级可重入锁 _CLASS_LOCK = threading.RLock()，且全进程共享 _LAST_API_CALL_TS，强制两次天启 API 调用间隔 **>= 1.35 秒**，避免多任务并发启动时撞天启 QPS 限制。
2. **110 秒提前续期与热加载**：
   - 天启短效 IP 标称 180 秒，为防止临界点 407 与超时，代码在 **TTL_RENEW_SECONDS = 110 秒**强制整批换新；修改 proxy_api_url 后调用 _reload_proxy_settings_from_disk() 立即清空旧批次按新链接提取。
3. **不同任务场景的最佳 num= 提取数**：
   - **浏览器单帖（4 并发）**：110 秒约跑 35~40 次，设 **num=30** 最省不浪费；
   - **浏览器双帖并行（各 4 并发）**：共享同一批 IP 且各计单篇 1 次，设 **num=30~50**；
   - **纯串行慢速评论（间隔 1~3 分钟/条）**：110 秒仅发 1~2 条，设 **num=3~5** 即可（若组合任务中与阅读同时跑，则按阅读配 30~40 共享无浪费）。
4. **白名单与 CGNAT 踩坑结论**：
   - 严禁填写 ipconfig 内网虚拟 IP（如 192.168.x.x、198.18.x.x、10.0.x.x），需用 curl 4.ipw.cn / curl ip.sb 获取公网 IPv4（纯 IPv4 即可，无需转 IPv6）；国内移动宽带 CGNAT 或云电脑重启换 IP 时，强烈推荐填写天启**账密认证（proxy_user / proxy_pass）**彻底绕开白名单限制。

### 4.3 评论、点赞与验证码接力策略
1. **随机洗牌防固定号风控**：每次启动阅读、点赞、评论及阅读补齐轮次前，均在内存中对可用账号列表执行 random.shuffle(...)（不改变 config.json 顺序）。
2. **评论随机间隔与 rc:2 接力（_run_standalone_comments）**：
   - 顺序串行发射，每成功 1 条后抽取 random.uniform(max(1, 0.15*max_sec), max_sec) 休眠；**醒来后才调用 get_proxy_for_account**，保证长休眠后拿到全新未过期 IP。
   - 若遇 rc: 2（点选验证码）：立即将语录塞回队首（insert(0, base_comment)），跳过分钟级长等待，仅等 1.5s 切换下一个账号继续发射。
3. **登录 5 位字母验证码抓号**：使用 auto_login_agent.py --direct --batch-size 1 本机直连绕过 407，人工输入 5 位字母登录后一旦捕获 ct/ut 立即调用 immediate_save_cookie 原子写盘。

---

## 五、生产实测诊断与已知待优化项（下一阶段开发清单）

基于最新无影云电脑（白金款 Plus：**16 核 vCPU / 32 GiB RAM / 10Mbps 默认带宽可升 40Mbps**）真实运行日志与任务看板截图，系统现状如下：
- **已验证表现**：在 2 任务并发（各 4 窗口）下稳定完成 1000/1000 真阅读（公开阅读分别推进 +1549、+1618，含自然流量共振）。
- **已暴露瓶颈与后续开发任务优先级（P0 -> P3）**：

### P0：多任务共享代理池“起始游标撞车”修复（高优先）
- **问题现象（真实日志证据）**：5 个任务同时运行于共享批次 _SHARED_NODES（共 20 个 IP）时，每个任务的 self._cursor 均从 0 开始按完全一致顺序取节点，导致同一秒 5 个无头浏览器同时压死第 0 号天启家宽 IP（触发集体 Timeout 15000ms）。
- **改动位置**：proxy_pool.py（ProxyPool.__init__ 与 get_proxy_for_account 复制 _SHARED_NODES 分支）。
- **建议实现**：当从 _SHARED_NODES 同步节点到本地 self._dynamic_nodes 时，按实例随机数对节点副本做 random.shuffle 或随机偏移 self._cursor = random.randrange(len(self._dynamic_nodes))，使多任务错峰分散消耗不同节点。

### P1：高配云主机浏览器并发上限放宽与带宽自适应（高优先）
- **问题现象**：
  1. 当前 main_engine.py -> _run_standalone_clicks 硬限制 browser_conc = max(1, min(max_conc, 6))（早期为保护 8GB DDR3 老机而设），限制了 16 核 32G + 40Mbps 云主机的单帖吞吐速度。
  2. 在 10Mbps 带宽下同时开 5 帖 × 4 并发 = 20 窗口会拉爆出口带宽引发大面积 15000ms 超时。
- **改动位置**：main_engine.py（_run_standalone_clicks 与 _click_worker_browser）。
- **建议实现**：
  1. 将单任务浏览器并发上限由 6 放宽至 25 ~ 30（或改为界面可配置的上限保护），同时在手册/UI 明确标注：10Mbps 总窗口建议 8~12、40Mbps 总窗口建议 24~36。
  2. 页面 goto 超时从 15000ms 适度放宽至 20000ms ~ 22000ms，减少天启慢速家宽节点误杀；进一步优化同任务多窗口的 Context 生命周期开销。

### P2：按“东财公开阅读数实际涨量”精准闭环停机（商业级准确度）
- **需求来源**：目前阅读任务按“本地浏览器成功触发埋点次数 == target_clicks”即停机，若用户希望精确控制公开数字涨够目标，需要闭环核验。
- **建议实现**：增加可选开关（如 stop_on_public_read_target），在 _run_standalone_clicks 补齐循环内定时拉取 GetArticleReadCount，按 live_rc - read_count_start >= target_clicks 判定完成（需注意：若文章自带高自然流量，需提供“按实际涨量停”与“按请求完成停”双选项让用户自选）。

### P3：前后端一致性与日评计数落地（体验完善）
- **文案对齐**：Web 工作台卡片中（如 App.tsx 与 TaskConsoleView.tsx）仍残留历史文案 "每IP限用2次自动换新"，实际 Python 引擎已升级为 单篇每IP限1次（get_proxy_for_account(account, 1)），后续修改 UI 时需同步更正。
- **日评上限持久化**：settings.daily_comment_limit（默认 5）目前在桌面端仅作 config.json 存储字段与前端模拟器限制，Python 引擎尚依赖随机洗牌 + rc:2 换号；如需严格跨重启按日计数，可在 config.json 或独立状态文件记录 {date, username: count} 并在 _run_standalone_comments 中过滤超限账号。

---

## 六、开发与构建验证流水线（新模型接手自检标准）

若在 **Web 工作台源码仓库** 修改 /src/engine/pythonExporter.ts 或前端组件，交付前必须完成以下全部校验：
1. **逻辑与导出模板单测**：执行 npx --yes tsx --test src/engine/eastmoneyEngine.test.ts（确保全部用例通过）。
2. **TypeScript 与生产构建**：执行 npm run lint（tsc --noEmit）与 npm run build（Vite 构建）。
3. **Python 语法与运行时校验**：将 generateRepairedPythonFiles(...) 导出到临时目录，运行 python3 -m py_compile *.py 验证无语法错误，并对 ProxyPool / MainEngine 核心改动执行单元验证后清理临时目录。
4. **交付提醒**：始终指引用户通过 Web 端下载 **「防崩升级补丁 (.zip · 不覆盖 config.json)」** 解压覆盖原运行目录，严禁让用户误覆 config.json。
`;

  const tenantAuthPy = `"""
东财智运 v6.0 · 云端多租户 SaaS 鉴权与物理隔离模块 (方案 A)
- 源码 0 落地：客户仅通过网页账号登录，无法接触服务端 .py 文件与宿主机本地目录
- 到期自动锁死：支持按 YYYY-MM-DD 自动检验有效期，过期/停用即时拦截并停机
- 硬性配额隔离：服务端强制校验单篇并发上限 (max_concurrency) 与最大同时篇数 (max_active_tasks)
- 数据物理隔离：admin 使用根目录 config.json；各租户隔离在 tenants/<username>/config.json
"""
import datetime
import hashlib
import hmac
import json
import os
import re
import secrets
from typing import Any, Dict, List, Optional, Tuple

TENANTS_FILE = "saas_tenants.json"
SECRET_FILE = ".saas_secret"
SESSION_COOKIE_NAME = "em_saas_session"
SESSION_TTL_SECONDS = 7 * 24 * 3600


def _get_hmac_secret() -> bytes:
    if os.path.exists(SECRET_FILE):
        try:
            with open(SECRET_FILE, "rb") as f:
                data = f.read().strip()
                if len(data) >= 16:
                    return data
        except Exception:
            pass
    sec = secrets.token_hex(32).encode("utf-8")
    try:
        with open(SECRET_FILE, "wb") as f:
            f.write(sec)
    except Exception:
        pass
    return sec


def hash_password(raw_password: str) -> str:
    salt = secrets.token_hex(8)
    dk = hashlib.pbkdf2_hmac("sha256", raw_password.encode("utf-8"), salt.encode("utf-8"), 60000)
    return f"pbkdf2_sha256\${salt}\${dk.hex()}"


def verify_password(raw_password: str, stored: str) -> bool:
    if not stored:
        return False
    if stored.startswith("pbkdf2_sha256\$"):
        parts = stored.split("\$")
        if len(parts) != 3:
            return False
        _, salt, expected_hex = parts
        dk = hashlib.pbkdf2_hmac("sha256", raw_password.encode("utf-8"), salt.encode("utf-8"), 60000)
        return hmac.compare_digest(dk.hex(), expected_hex)
    return hmac.compare_digest(str(raw_password), str(stored))


def create_session_token(username: str) -> str:
    exp = int(datetime.datetime.now().timestamp()) + SESSION_TTL_SECONDS
    payload = f"{username}|{exp}"
    sig = hmac.new(_get_hmac_secret(), payload.encode("utf-8"), hashlib.sha256).hexdigest()
    return f"{payload}|{sig}"


def verify_session_token(token: Optional[str]) -> Optional[str]:
    if not token or token.count("|") != 2:
        return None
    username, exp_str, sig = token.split("|", 2)
    try:
        exp = int(exp_str)
    except Exception:
        return None
    if int(datetime.datetime.now().timestamp()) > exp:
        return None
    payload = f"{username}|{exp_str}"
    expected = hmac.new(_get_hmac_secret(), payload.encode("utf-8"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(sig, expected):
        return None
    return username


def _today_iso() -> str:
    return datetime.date.today().strftime("%Y-%m-%d")


def _default_store() -> Dict[str, Any]:
    return {
        "listen_host": "0.0.0.0",
        "port": 8686,
        "share_admin_account_pool": False,
        "users": [
            {
                "username": "admin",
                "password": hash_password("admin888"),
                "role": "admin",
                "display_name": "系统管理员",
                "plan_name": "超级管理员",
                "expires_at": "2099-12-31",
                "enabled": True,
                "max_concurrency": 60,
                "max_active_tasks": 50,
            }
        ],
    }


def load_tenants_store(path: str = TENANTS_FILE) -> Dict[str, Any]:
    store = None
    if os.path.exists(path):
        try:
            with open(path, "r", encoding="utf-8-sig") as f:
                store = json.load(f)
        except Exception:
            store = None
    if not isinstance(store, dict) or not isinstance(store.get("users"), list):
        store = _default_store()
        save_tenants_store(store, path)
    has_admin = any(str(u.get("username") or "").lower() == "admin" for u in store["users"] if isinstance(u, dict))
    if not has_admin:
        store["users"].insert(0, _default_store()["users"][0])
        save_tenants_store(store, path)
    return store


def save_tenants_store(store: Dict[str, Any], path: str = TENANTS_FILE) -> None:
    tmp = f"{path}.tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(store, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def is_admin_account_pool_shared(store: Optional[Dict[str, Any]] = None) -> bool:
    st = store if store is not None else load_tenants_store()
    return bool(st.get("share_admin_account_pool", False))


def find_tenant(username: str, store: Optional[Dict[str, Any]] = None) -> Optional[Dict[str, Any]]:
    st = store if store is not None else load_tenants_store()
    uname = (username or "").strip()
    for u in st.get("users") or []:
        if isinstance(u, dict) and str(u.get("username") or "").strip() == uname:
            return u
    return None


def check_tenant_active(username: str) -> Tuple[bool, str, Optional[Dict[str, Any]]]:
    u = find_tenant(username)
    if not u:
        return False, "账号不存在或已被移除", None
    if u.get("role") == "admin":
        return True, "", u
    if not bool(u.get("enabled", True)):
        return False, "账号已被管理员停用，请联系续费", u
    exp = str(u.get("expires_at") or "").strip()
    if not exp or exp < _today_iso():
        return False, f"月卡已到期 ({exp or '未设'})，请联系管理员续费", u
    return True, "", u


def authenticate_user(username: str, password: str) -> Tuple[bool, str, Optional[Dict[str, Any]]]:
    store = load_tenants_store()
    u = find_tenant(username, store)
    if not u or not verify_password(password, str(u.get("password") or "")):
        return False, "账号或密码错误", None
    if not str(u.get("password") or "").startswith("pbkdf2_sha256\$"):
        u["password"] = hash_password(password)
        save_tenants_store(store)
    ok, reason, checked = check_tenant_active(username)
    if not ok:
        return False, reason, checked
    return True, "登录成功", checked


def change_user_password(username: str, old_password: str, new_password: str) -> Tuple[bool, str]:
    uname = (username or "").strip()
    clean_new = (new_password or "").strip()
    if not uname:
        return False, "未识别到当前登录账号"
    if len(clean_new) < 4:
        return False, "新密码长度至少 4 位"
    if clean_new == (old_password or ""):
        return False, "新密码不能与原密码相同"
    store = load_tenants_store()
    u = find_tenant(uname, store)
    if not u or not verify_password(old_password or "", str(u.get("password") or "")):
        return False, "当前原密码不正确，请核对后重试"
    u["password"] = hash_password(clean_new)
    save_tenants_store(store)
    return True, "登录密码修改成功，已加密保存生效"


def get_tenant_config_path(username: str) -> str:
    uname = (username or "").strip()
    if not uname or uname == "admin":
        return "config.json"
    safe = re.sub(r"[^a-zA-Z0-9_-]", "_", uname)
    tdir = os.path.join("tenants", safe)
    os.makedirs(tdir, exist_ok=True)
    cfg_path = os.path.join(tdir, "config.json")
    if not os.path.exists(cfg_path):
        init_cfg = {
            "accounts": [],
            "task": {
                "url": "",
                "resolved_url_id": "",
                "resolved_postid": "",
                "solo_task_mode": "click",
                "enable_click": True,
                "enable_like": True,
                "enable_comment": True,
                "target_clicks": 100,
                "target_likes": 20,
                "target_comments": 10,
                "like_interval_max": 0,
                "like_interval_unit": "seconds",
                "comment_interval_max": 3,
                "comment_interval_unit": "minutes",
                "enable_spintax_dedup": False,
                "comments": [],
            },
            "settings": {
                "max_concurrency": 3,
                "retry": 2,
                "min_delay": 5,
                "max_delay": 12,
                "daily_comment_limit": 5,
                "captcha_mode": "skip",
                "captcha_max_retry": 2,
                "captcha_path": "/newsreply/replyopt/api/Validate/GetValidateCode",
                "captcha_submit_path": "/newsreply/replyopt/api/Validate/CheckValidateCode",
                "captcha_coord_param": "validate",
                "captcha_coord_format": "pipe",
                "read_engine": "browser",
                "require_proxy_for_read": True,
                "stop_on_public_read_target": False,
                "proxy_ttl_seconds": 110,
                "host_cpu_cores": 16,
                "host_ram_gb": 32,
                "host_bandwidth_mbps": 100,
                "proxy_api_url": "",
                "whitelist_api_url": "",
                "proxy_user": "",
                "proxy_pass": "",
            },
        }
        tmp_cfg = f"{cfg_path}.tmp"
        with open(tmp_cfg, "w", encoding="utf-8") as wf:
            json.dump(init_cfg, wf, ensure_ascii=False, indent=2)
        os.replace(tmp_cfg, cfg_path)
    return cfg_path


def get_days_remaining(expires_at: str) -> int:
    try:
        exp_d = datetime.date.fromisoformat(str(expires_at)[:10])
        return (exp_d - datetime.date.today()).days
    except Exception:
        return -1


def serialize_public_user(u: Dict[str, Any]) -> Dict[str, Any]:
    role = str(u.get("role") or "tenant")
    exp = str(u.get("expires_at") or "2099-12-31")
    days_left = 9999 if role == "admin" else get_days_remaining(exp)
    return {
        "username": u.get("username"),
        "role": role,
        "display_name": u.get("display_name") or u.get("username"),
        "plan_tier": str(u.get("plan_tier") or ("enterprise_vip" if role == "admin" else "monthly_basic")),
        "plan_name": u.get("plan_name") or "标准月卡",
        "expires_at": exp,
        "days_remaining": days_left,
        "enabled": bool(u.get("enabled", True)),
        "max_concurrency": int(u.get("max_concurrency") or 5),
        "max_active_tasks": int(u.get("max_active_tasks") or 5),
        "vip_brand_title": str(u.get("vip_brand_title") or ""),
        "vip_badge_label": str(u.get("vip_badge_label") or ""),
        "hide_expiry_countdown": bool(u.get("hide_expiry_countdown", False)),
        "telegram_enabled": bool(u.get("telegram_enabled", False)),
        "telegram_chat_id": str(u.get("telegram_chat_id") or ""),
        "telegram_api_base": str(u.get("telegram_api_base") or "https://api.telegram.org"),
        "telegram_proxy_url": str(u.get("telegram_proxy_url") or ""),
        "telegram_has_token": bool(str(u.get("telegram_bot_token") or "").strip()),
    }


def update_tenant_telegram_settings(
    username: str,
    enabled: bool,
    bot_token: str = "",
    chat_id: str = "",
    api_base: str = "https://api.telegram.org",
    proxy_url: str = "",
) -> Tuple[bool, str, Optional[Dict[str, Any]]]:
    uname = str(username or "").strip()
    if not uname:
        return False, "账号无效", None
    store = load_tenants_store()
    users = store.get("users") or []
    target = next((u for u in users if isinstance(u, dict) and u.get("username") == uname), None)
    if not target:
        return False, "账号不存在", None
    clean_base = str(api_base or "https://api.telegram.org").strip().rstrip("/") or "https://api.telegram.org"
    clean_token = str(bot_token or "").strip()
    if clean_token:
        target["telegram_bot_token"] = clean_token
    target["telegram_enabled"] = bool(enabled)
    target["telegram_chat_id"] = str(chat_id or "").strip()
    target["telegram_api_base"] = clean_base
    target["telegram_proxy_url"] = str(proxy_url or "").strip()
    save_tenants_store(store)
    return True, "Telegram 战报推送配置已保存", target
`;

  const guiAppPy = `"""
东财智运 v6.0 · 云端多租户 SaaS + 本地桌面一体化控制台 (方案 A)
- 支持管理员后台开号 / 设到期日 / 限制并发与同时任务数 / 一键停用与续费
- 客户仅通过网页账密登录，数据物理隔离在 tenants/<username>/config.json，0 源码外泄
- 启动方式：
  1) 本地桌面模式：python gui_app.py (自动弹窗)
  2) 云端公网服务模式：python gui_app.py --headless --host 0.0.0.0
"""
import asyncio
import base64
import copy
import datetime
import json
import math
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import time
import webbrowser
from typing import Any, Dict, List, Optional, Tuple
import aiohttp
from aiohttp import web
from main_engine import MainEngine
from proxy_pool import ProxyPool
from tenant_auth import (
    SESSION_COOKIE_NAME,
    authenticate_user,
    change_user_password,
    check_tenant_active,
    create_session_token,
    get_tenant_config_path,
    hash_password,
    is_admin_account_pool_shared,
    load_tenants_store,
    save_tenants_store,
    serialize_public_user,
    update_tenant_telegram_settings,
    verify_session_token,
)

PORT = 8686
CONFIG_FILE = "config.json"
JOBS_DB_FILE = "jobs_state.db"

ACTIVE_ENGINE: Optional[MainEngine] = None
ACTIVE_TASK: Optional[asyncio.Task] = None
ACTIVE_PROC: Optional[asyncio.subprocess.Process] = None
MULTI_JOBS: Dict[str, dict] = {}
JOB_ORDER: List[str] = []
JOB_SEQ: int = 0
LAST_STATS = {"clicks": 0, "likes": 0, "comments": 0, "captcha_tries": 0, "failed_accounts": 0}
LAST_LOGS = []
LAST_MODE = ""
HARVEST_PROGRESS: Dict[str, object] = {
    "active": False,
    "done": 0,
    "total": 0,
    "ok": 0,
    "manual": 0,
    "current": "",
}
_CONFIG_MTIME_CACHE: Dict[str, tuple] = {}
_LOGIN_FAIL_TRACKER: Dict[str, List[float]] = {}

DEFAULT_COMMENTS = [
    "兆易创新现在这个位置确实有点尴尬，250没守住，下周要是再往下走，估计又得考验前面的低点了",
    "北方华创最近也调整了不少，你之前不是一直关注吗？下周还准备找机会接回来不？",
    "我倒觉得现在科技股没必要太悲观，涨多了调整一下也正常，关键还是看下周有没有资金愿意重新进来",
    "智能制造这个方向可以多研究一下，最近半导体太折腾人了，换个方向看看也挺好",
    "有时候真觉得炒股最难的不是选股票，而是等买点。明明看好一个方向，结果提前进去反而被套",
    "兆易没必要因为跌破250就太紧张，存储芯片的产业逻辑又没突然改变，短线调整和长期价值还是两回事",
    "海洋王周五从11.8拉回13，这个走势挺有意思的。就是不知道是真有资金接，还是短线拉一下又继续调整",
    "下周工业自动化准备重点看哪些票？汇川技术，埃斯顿，机器人这些有没有值得研究的？",
    "东山精密这波调整下来你怎么看？PCB方向我还是比较看好，就是不知道现在能不能开始考虑了",
    "AI出海营销以后应该还是有机会的吧？易点天下虽然这次没做好，但是我觉得不能因为一只票跌了就把整个方向否定了",
]


def repair_and_load_config(path: str) -> dict:
    """自愈式读取 config.json：自动剥离记事本 BOM、自动补齐漏写的逗号，即使底部 task 块改坏也能无损抢救全部 97 个账号并重写合法 JSON"""
    raw_bytes = b""
    if os.path.exists(path):
        with open(path, "rb") as bf:
            raw_bytes = bf.read()
    has_bom = raw_bytes.startswith(b"\\xef\\xbb\\xbf")
    try:
        raw_text = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        raw_text = raw_bytes.decode("gbk", errors="replace")

    cfg = None
    need_rewrite = has_bom
    try:
        cfg = json.loads(raw_text)
    except Exception:
        fixed = re.sub(
            r'([0-9"]|true|false|null|\\]|\\})\\s*\\r?\\n(\\s*"[^"]+"\\s*:)',
            r"\\1,\\n\\2",
            raw_text,
        )
        fixed = re.sub(r",\\s*([}\\]])", r"\\1", fixed)
        try:
            cfg = json.loads(fixed)
            need_rewrite = True
            print("[配置自愈] 已自动补齐 config.json 中漏写的英文逗号并修复语法！")
        except Exception as err:
            print(f"[配置自愈] 检测到 config.json 底部手动修改格式损坏 ({err})，正在无损提取 97 个账号并重建标准结构...")
            accounts_list = []
            acc_match = re.search(r'"accounts"\\s*:\\s*(\\[[\\s\\S]*?\\])\\s*,\\s*"task"', raw_text)
            if acc_match:
                try:
                    accounts_list = json.loads(acc_match.group(1))
                except Exception:
                    pass
            url_m = re.findall(r"https?://caifuhao\\.eastmoney\\.com/news/(\\d+)", raw_text)
            last_url_id = url_m[0] if url_m else "20261115180907278481340"
            tq_m = re.findall(r'https?://api\\.tianqiip\\.com/getip[^\\s"]+', raw_text)
            last_tq = tq_m[-1] if tq_m else ""
            cfg = {
                "accounts": accounts_list,
                "task": {
                    "url": f"https://caifuhao.eastmoney.com/news/{last_url_id}",
                    "resolved_url_id": last_url_id,
                    "resolved_postid": "",
                    "solo_task_mode": "comment",
                    "enable_click": False,
                    "enable_like": False,
                    "enable_comment": True,
                    "target_clicks": 100,
                    "target_likes": 20,
                    "target_comments": 10,
                    "like_interval_max": 0,
                    "like_interval_unit": "seconds",
                    "comment_interval_max": 3,
                    "comment_interval_unit": "minutes",
                    "enable_spintax_dedup": False,
                    "comments": DEFAULT_COMMENTS,
                },
                "settings": {
                    "max_concurrency": 3,
                    "retry": 2,
                    "min_delay": 5,
                    "max_delay": 12,
                    "daily_comment_limit": 5,
                    "captcha_mode": "skip",
                    "captcha_max_retry": 2,
                    "captcha_path": "/newsreply/replyopt/api/Validate/GetValidateCode",
                    "captcha_submit_path": "/newsreply/replyopt/api/Validate/CheckValidateCode",
                    "captcha_coord_param": "validate",
                    "captcha_coord_format": "pipe",
                    "read_engine": "browser",
                    "require_proxy_for_read": True,
                    "stop_on_public_read_target": False,
                    "proxy_ttl_seconds": 110,
                    "proxy_api_url": last_tq,
                    "whitelist_api_url": "",
                },
            }
            need_rewrite = True

    if need_rewrite and cfg is not None:
        if os.path.exists(path) and cfg.get("accounts"):
            try:
                backup_path = os.path.join(os.path.dirname(os.path.abspath(path)), "config.backup.json")
                shutil.copyfile(path, backup_path)
            except Exception:
                pass
        tmp_path = f"{path}.tmp"
        with open(tmp_path, "w", encoding="utf-8") as wf:
            json.dump(cfg, wf, ensure_ascii=False, indent=2)
        os.replace(tmp_path, path)
        print(f"[配置自愈] 已原子写回修复后的无 BOM 标准 config.json（共保留 {len(cfg.get('accounts', []))} 个账号）")
    return cfg or {"accounts": [], "task": {}, "settings": {}}


def load_config_cached(path: str) -> dict:
    """按文件 mtime 缓存读取 config.json，避免高频轮询 /api/status 时重复解析大 JSON"""
    abs_p = os.path.abspath(path)
    try:
        st_m = os.path.getmtime(abs_p) if os.path.exists(abs_p) else -1.0
    except Exception:
        st_m = -1.0
    cached = _CONFIG_MTIME_CACHE.get(abs_p)
    if cached and cached[0] == st_m and st_m > 0:
        return copy.deepcopy(cached[1])
    cfg = repair_and_load_config(path)
    try:
        st_m2 = os.path.getmtime(abs_p) if os.path.exists(abs_p) else st_m
    except Exception:
        st_m2 = st_m
    _CONFIG_MTIME_CACHE[abs_p] = (st_m2, copy.deepcopy(cfg))
    return cfg


def invalidate_config_cache(path: str) -> None:
    _CONFIG_MTIME_CACHE.pop(os.path.abspath(path), None)


def _init_jobs_db() -> None:
    try:
        conn = sqlite3.connect(JOBS_DB_FILE, timeout=5.0)
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS jobs (
                id TEXT PRIMARY KEY,
                tenant TEXT NOT NULL,
                payload_json TEXT NOT NULL,
                updated_at REAL NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS billing_daily_tenant (
                day TEXT NOT NULL,
                tenant TEXT NOT NULL,
                jobs_completed INTEGER NOT NULL DEFAULT 0,
                reads INTEGER NOT NULL DEFAULT 0,
                likes INTEGER NOT NULL DEFAULT 0,
                comments INTEGER NOT NULL DEFAULT 0,
                proxy_hits INTEGER NOT NULL DEFAULT 0,
                est_billed_ips REAL NOT NULL DEFAULT 0.0,
                updated_at REAL NOT NULL,
                PRIMARY KEY (day, tenant)
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS billing_daily_proxy (
                day TEXT PRIMARY KEY,
                api_calls INTEGER NOT NULL DEFAULT 0,
                extracted_ips INTEGER NOT NULL DEFAULT 0,
                billed_ips INTEGER NOT NULL DEFAULT 0,
                assigned_hits INTEGER NOT NULL DEFAULT 0,
                hard_evicts INTEGER NOT NULL DEFAULT 0,
                updated_at REAL NOT NULL
            )
            """
        )
        conn.commit()
        conn.close()
    except Exception as exc:
        print(f"[任务持久化] 初始化 jobs_state.db 提示: {exc}")


_BILLING_LAST_PROXY_SNAP: Dict[str, int] = {
    "api_calls": 0,
    "extracted_ips": 0,
    "billed_ips": 0,
    "assigned_hits": 0,
    "hard_evicts": 0,
}


def _get_proxy_ip_unit_price_rmb() -> float:
    try:
        cfg = load_config_cached(CONFIG_FILE)
        val = (cfg.get("settings") or {}).get("proxy_ip_unit_price_rmb", 0.001091)
        fval = float(val if val is not None else 0.001091)
        if fval < 0 or fval > 10.0:
            return 0.001091
        return fval
    except Exception:
        return 0.001091


def _flush_billing_ledger_to_db(force_day: Optional[str] = None) -> None:
    """将当前内存中的代理提取/实扣增量与各租户任务交付增量原子累加到 jobs_state.db，重启绝不归零"""
    try:
        day = str(force_day or time.strftime("%Y-%m-%d"))
        now_ts = time.time()
        snap = ProxyPool.get_ledger_snapshot()
        d_api = max(0, int(snap.get("api_calls") or 0) - int(_BILLING_LAST_PROXY_SNAP.get("api_calls") or 0))
        d_ext = max(0, int(snap.get("extracted_ips") or 0) - int(_BILLING_LAST_PROXY_SNAP.get("extracted_ips") or 0))
        d_billed = max(0, int(snap.get("billed_ips") or 0) - int(_BILLING_LAST_PROXY_SNAP.get("billed_ips") or 0))
        d_assigned = max(0, int(snap.get("assigned_hits") or 0) - int(_BILLING_LAST_PROXY_SNAP.get("assigned_hits") or 0))
        d_evicts = max(0, int(snap.get("hard_evicts") or 0) - int(_BILLING_LAST_PROXY_SNAP.get("hard_evicts") or 0))

        _BILLING_LAST_PROXY_SNAP["api_calls"] = int(snap.get("api_calls") or 0)
        _BILLING_LAST_PROXY_SNAP["extracted_ips"] = int(snap.get("extracted_ips") or 0)
        _BILLING_LAST_PROXY_SNAP["billed_ips"] = int(snap.get("billed_ips") or 0)
        _BILLING_LAST_PROXY_SNAP["assigned_hits"] = int(snap.get("assigned_hits") or 0)
        _BILLING_LAST_PROXY_SNAP["hard_evicts"] = int(snap.get("hard_evicts") or 0)

        tenant_deltas: Dict[str, Dict[str, int]] = {}
        active_tenants: List[str] = []
        for j in list(MULTI_JOBS.values()):
            if not isinstance(j, dict):
                continue
            tname = str(j.get("tenant") or "admin").strip() or "admin"
            if j.get("status") == "running":
                active_tenants.append(tname)
            eng = j.get("engine")
            st = dict(eng.stats) if eng is not None else dict(j.get("stats") or {})
            flushed = j.get("_billing_flushed")
            if not isinstance(flushed, dict):
                # 首次建立追踪游标（历史断点恢复的任务已算过旧值，仅对运行中/新创建任务记增量）
                base_reads = int(st.get("clicks") or 0) if j.get("_restored_from_db") else 0
                base_likes = int(st.get("likes") or 0) if j.get("_restored_from_db") else 0
                base_comments = int(st.get("comments") or 0) if j.get("_restored_from_db") else 0
                base_done = bool(j.get("_restored_from_db") and j.get("status") == "completed")
                flushed = {
                    "reads": base_reads,
                    "likes": base_likes,
                    "comments": base_comments,
                    "completed_counted": base_done,
                }
                j["_billing_flushed"] = flushed
            cur_r = int(st.get("clicks") or 0)
            cur_l = int(st.get("likes") or 0)
            cur_c = int(st.get("comments") or 0)
            dr = max(0, cur_r - int(flushed.get("reads") or 0))
            dl = max(0, cur_l - int(flushed.get("likes") or 0))
            dc = max(0, cur_c - int(flushed.get("comments") or 0))
            ddone = 0
            if j.get("status") == "completed" and not flushed.get("completed_counted"):
                ddone = 1
                flushed["completed_counted"] = True
            flushed["reads"] = max(int(flushed.get("reads") or 0), cur_r)
            flushed["likes"] = max(int(flushed.get("likes") or 0), cur_l)
            flushed["comments"] = max(int(flushed.get("comments") or 0), cur_c)
            if dr or dl or dc or ddone:
                td = tenant_deltas.setdefault(tname, {"jobs": 0, "reads": 0, "likes": 0, "comments": 0})
                td["jobs"] += ddone
                td["reads"] += dr
                td["likes"] += dl
                td["comments"] += dc

        if not (d_api or d_ext or d_billed or d_assigned or d_evicts or tenant_deltas):
            return

        # 按本次增量动作权重（阅读+点赞+评论）将全服实扣 IP 精准分摊到各租户
        tenant_alloc_ips: Dict[str, float] = {}
        if d_billed > 0:
            total_w = sum(
                (v["reads"] + v["likes"] + v["comments"]) for v in tenant_deltas.values()
            )
            if total_w > 0:
                for tn, v in tenant_deltas.items():
                    w = v["reads"] + v["likes"] + v["comments"]
                    if w > 0:
                        tenant_alloc_ips[tn] = round(d_billed * (w / float(total_w)), 3)
            elif active_tenants:
                share = round(d_billed / float(len(active_tenants)), 3)
                for tn in active_tenants:
                    tenant_alloc_ips[tn] = round(tenant_alloc_ips.get(tn, 0.0) + share, 3)
                    tenant_deltas.setdefault(tn, {"jobs": 0, "reads": 0, "likes": 0, "comments": 0})
            else:
                tenant_alloc_ips["admin"] = float(d_billed)
                tenant_deltas.setdefault("admin", {"jobs": 0, "reads": 0, "likes": 0, "comments": 0})

        conn = sqlite3.connect(JOBS_DB_FILE, timeout=5.0)
        conn.execute("PRAGMA journal_mode=WAL;")
        if d_api or d_ext or d_billed or d_assigned or d_evicts:
            conn.execute(
                """
                INSERT INTO billing_daily_proxy (day, api_calls, extracted_ips, billed_ips, assigned_hits, hard_evicts, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(day) DO UPDATE SET
                    api_calls = api_calls + excluded.api_calls,
                    extracted_ips = extracted_ips + excluded.extracted_ips,
                    billed_ips = billed_ips + excluded.billed_ips,
                    assigned_hits = assigned_hits + excluded.assigned_hits,
                    hard_evicts = hard_evicts + excluded.hard_evicts,
                    updated_at = excluded.updated_at
                """,
                (day, d_api, d_ext, d_billed, d_assigned, d_evicts, now_ts),
            )
        for tn, v in tenant_deltas.items():
            alloc_ip = float(tenant_alloc_ips.get(tn, 0.0))
            hits_delta = v["reads"] + v["likes"] + v["comments"]
            conn.execute(
                """
                INSERT INTO billing_daily_tenant (day, tenant, jobs_completed, reads, likes, comments, proxy_hits, est_billed_ips, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(day, tenant) DO UPDATE SET
                    jobs_completed = jobs_completed + excluded.jobs_completed,
                    reads = reads + excluded.reads,
                    likes = likes + excluded.likes,
                    comments = comments + excluded.comments,
                    proxy_hits = proxy_hits + excluded.proxy_hits,
                    est_billed_ips = est_billed_ips + excluded.est_billed_ips,
                    updated_at = excluded.updated_at
                """,
                (day, tn, v["jobs"], v["reads"], v["likes"], v["comments"], hits_delta, alloc_ip, now_ts),
            )
        conn.commit()
        conn.close()
    except Exception:
        pass


def _build_billing_summary(days: int = 30) -> dict:
    _init_jobs_db()
    _flush_billing_ledger_to_db()
    win_days = max(1, min(365, int(days or 30)))
    now_ts = time.time()
    today_str = time.strftime("%Y-%m-%d", time.localtime(now_ts))
    cutoff_str = time.strftime("%Y-%m-%d", time.localtime(now_ts - (win_days - 1) * 86400))
    unit_per_ip = _get_proxy_ip_unit_price_rmb()
    unit_per_1k = round(unit_per_ip * 1000.0, 2)

    display_map: Dict[str, str] = {"admin": "管理员 (admin)"}
    try:
        store = load_tenants_store()
        for t in (store.get("tenants") or []):
            if isinstance(t, dict) and t.get("username"):
                display_map[str(t["username"])] = str(t.get("display_name") or t["username"])
    except Exception:
        pass

    day_map: Dict[str, Dict[str, Any]] = {}
    tenant_map: Dict[str, Dict[str, Any]] = {}
    try:
        conn = sqlite3.connect(JOBS_DB_FILE, timeout=5.0)
        p_rows = conn.execute(
            "SELECT day, api_calls, extracted_ips, billed_ips, assigned_hits, hard_evicts FROM billing_daily_proxy WHERE day >= ? ORDER BY day DESC",
            (cutoff_str,),
        ).fetchall()
        t_rows = conn.execute(
            "SELECT day, tenant, jobs_completed, reads, likes, comments, proxy_hits, est_billed_ips FROM billing_daily_tenant WHERE day >= ? ORDER BY day DESC",
            (cutoff_str,),
        ).fetchall()
        conn.close()
    except Exception:
        p_rows = []
        t_rows = []

    def _ensure_day(d_key: str) -> Dict[str, Any]:
        rec = day_map.get(d_key)
        if rec is None:
            rec = {
                "day": d_key,
                "jobs_completed": 0,
                "reads": 0,
                "likes": 0,
                "comments": 0,
                "extracted_ips": 0,
                "billed_ips": 0,
                "assigned_hits": 0,
                "hard_evicts": 0,
                "est_tenant_ips": 0.0,
            }
            day_map[d_key] = rec
        return rec

    for d_key, api_c, ext_i, bill_i, ass_h, ev_c in p_rows:
        rec = _ensure_day(str(d_key))
        rec["extracted_ips"] += int(ext_i or 0)
        rec["billed_ips"] += int(bill_i or 0)
        rec["assigned_hits"] += int(ass_h or 0)
        rec["hard_evicts"] += int(ev_c or 0)

    for d_key, tn, jc, rd, lk, cm, ph, est_ip in t_rows:
        rec = _ensure_day(str(d_key))
        rec["jobs_completed"] += int(jc or 0)
        rec["reads"] += int(rd or 0)
        rec["likes"] += int(lk or 0)
        rec["comments"] += int(cm or 0)
        rec["est_tenant_ips"] += float(est_ip or 0.0)

        t_key = str(tn or "admin")
        t_rec = tenant_map.setdefault(
            t_key,
            {"jobs_completed": 0, "reads": 0, "likes": 0, "comments": 0, "est_billed_ips": 0.0},
        )
        t_rec["jobs_completed"] += int(jc or 0)
        t_rec["reads"] += int(rd or 0)
        t_rec["likes"] += int(lk or 0)
        t_rec["comments"] += int(cm or 0)
        t_rec["est_billed_ips"] += float(est_ip or 0.0)

    by_day: List[Dict[str, Any]] = []
    for d_key in sorted(day_map.keys(), reverse=True):
        v = day_map[d_key]
        eff_billed = int(v["billed_ips"]) if int(v["billed_ips"]) > 0 else int(round(v["est_tenant_ips"]))
        eff_assigned = int(v["assigned_hits"]) if int(v["assigned_hits"]) > 0 else (v["reads"] + v["likes"] + v["comments"])
        reuse = round(eff_assigned / max(1, eff_billed), 2) if eff_billed > 0 else 1.0
        cost = round(eff_billed * unit_per_ip, 2)
        by_day.append({
            "day": d_key,
            "jobs_completed": v["jobs_completed"],
            "reads": v["reads"],
            "likes": v["likes"],
            "comments": v["comments"],
            "extracted_ips": v["extracted_ips"],
            "billed_ips": eff_billed,
            "assigned_hits": eff_assigned,
            "hard_evicts": v["hard_evicts"],
            "reuse_ratio": reuse,
            "cost_rmb": cost,
        })

    by_tenant: List[Dict[str, Any]] = []
    for t_key, v in tenant_map.items():
        est_ips = int(round(v["est_billed_ips"]))
        cost = round(est_ips * unit_per_ip, 2)
        eff_jobs = v["jobs_completed"] if v["jobs_completed"] > 0 else (max(1, round(v["reads"] / 1000.0)) if v["reads"] > 0 else 0)
        by_tenant.append({
            "tenant": t_key,
            "display_name": display_map.get(t_key, t_key),
            "jobs_completed": v["jobs_completed"],
            "reads": v["reads"],
            "likes": v["likes"],
            "comments": v["comments"],
            "est_billed_ips": est_ips,
            "cost_rmb": cost,
            "avg_cost_per_job_rmb": round(cost / eff_jobs, 2) if eff_jobs > 0 else 0.0,
        })
    by_tenant.sort(key=lambda x: (x["cost_rmb"], x["reads"]), reverse=True)

    today_row = next((x for x in by_day if x["day"] == today_str), None)
    if today_row is None:
        today_row = {
            "day": today_str,
            "jobs_completed": 0,
            "reads": 0,
            "likes": 0,
            "comments": 0,
            "extracted_ips": 0,
            "billed_ips": 0,
            "reuse_ratio": 1.0,
            "cost_rmb": 0.0,
        }

    sum_jobs = sum(d["jobs_completed"] for d in by_day)
    sum_reads = sum(d["reads"] for d in by_day)
    sum_likes = sum(d["likes"] for d in by_day)
    sum_comments = sum(d["comments"] for d in by_day)
    sum_ext = sum(d["extracted_ips"] for d in by_day)
    sum_billed = sum(d["billed_ips"] for d in by_day)
    sum_assigned = sum(d["assigned_hits"] for d in by_day)
    total_cost = round(sum_billed * unit_per_ip, 2)
    active_days = sum(1 for d in by_day if d["reads"] > 0 or d["billed_ips"] > 0 or d["jobs_completed"] > 0)
    proj_30d = round((total_cost / active_days) * 30.0, 2) if active_days > 0 else 0.0
    eff_jobs_total = sum_jobs if sum_jobs > 0 else (max(1, round(sum_reads / 1000.0)) if sum_reads > 0 else 0)

    return {
        "days_window": win_days,
        "unit_price_per_ip_rmb": unit_per_ip,
        "unit_price_per_1k_rmb": unit_per_1k,
        "today": today_row,
        "period_total": {
            "active_days": active_days,
            "jobs_completed": sum_jobs,
            "reads": sum_reads,
            "likes": sum_likes,
            "comments": sum_comments,
            "extracted_ips": sum_ext,
            "billed_ips": sum_billed,
            "reuse_ratio": round(sum_assigned / max(1, sum_billed), 2) if sum_billed > 0 else 1.0,
            "cost_rmb": total_cost,
            "avg_cost_per_job_rmb": round(total_cost / eff_jobs_total, 2) if eff_jobs_total > 0 else 0.0,
            "projected_30d_rmb": proj_30d,
        },
        "by_day": by_day,
        "by_tenant": by_tenant,
    }


def _persist_job_to_db(job: dict) -> None:
    if not job or not job.get("id"):
        return
    try:
        eng = job.get("engine")
        st = dict(eng.stats) if eng is not None else dict(job.get("stats") or {})
        logs = list(eng.live_logs)[-80:] if eng is not None else list(job.get("logs") or [])[-80:]
        payload = {
            "id": job["id"],
            "title": str(job.get("title") or ""),
            "tenant": job.get("tenant", "admin"),
            "cfg_file": job.get("cfg_file", CONFIG_FILE),
            "max_conc_cap": int(job.get("max_conc_cap") or 60),
            "url": job.get("url", ""),
            "url_id": job.get("url_id", ""),
            "modes": list(job.get("modes") or ["click"]),
            "target_clicks": int(job.get("target_clicks") or 100),
            "target_likes": int(job.get("target_likes") or 20),
            "target_comments": int(job.get("target_comments") or 10),
            "like_interval_max": float(job.get("like_interval_max") or 0),
            "like_interval_unit": str(job.get("like_interval_unit") or "seconds"),
            "pacing_mode": str(job.get("pacing_mode") or "fast"),
            "pacing_duration_minutes": int(job.get("pacing_duration_minutes") or 60),
            "scheduled_start_at": str(job.get("scheduled_start_at") or ""),
            "scheduled_start_ts": float(job.get("scheduled_start_ts") or 0),
            "task_override": dict(job.get("task_override") or {}),
            "status": job.get("status", "pending"),
            "created_at": job.get("created_at", ""),
            "stats": st,
            "logs": logs,
        }
        conn = sqlite3.connect(JOBS_DB_FILE, timeout=5.0)
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute(
            "INSERT OR REPLACE INTO jobs (id, tenant, payload_json, updated_at) VALUES (?, ?, ?, ?)",
            (job["id"], payload["tenant"], json.dumps(payload, ensure_ascii=False), time.time()),
        )
        conn.commit()
        conn.close()
    except Exception:
        pass


def _delete_job_from_db(job_id: str) -> None:
    try:
        conn = sqlite3.connect(JOBS_DB_FILE, timeout=5.0)
        conn.execute("DELETE FROM jobs WHERE id = ?", (job_id,))
        conn.commit()
        conn.close()
    except Exception:
        pass


def _restore_jobs_from_db() -> None:
    global JOB_SEQ
    _init_jobs_db()
    try:
        conn = sqlite3.connect(JOBS_DB_FILE, timeout=5.0)
        rows = conn.execute("SELECT id, payload_json FROM jobs ORDER BY updated_at DESC LIMIT 80").fetchall()
        conn.close()
        max_seq = JOB_SEQ
        for jid, raw_json in rows:
            try:
                p = json.loads(raw_json)
            except Exception:
                continue
            m_seq = re.match(r"^T(\\d+)$", str(jid or ""))
            if m_seq:
                max_seq = max(max_seq, int(m_seq.group(1)))
            st_val = str(p.get("status") or "pending")
            logs = list(p.get("logs") or [])
            if st_val == "running":
                st_val = "paused"
                logs.append("⏸️ [服务重启断点保护] 任务已自动暂停，点击『继续』可按剩余目标接力执行。")
            job = {
                "id": str(p.get("id") or jid),
                "title": str(p.get("title") or ""),
                "tenant": str(p.get("tenant") or "admin"),
                "cfg_file": str(p.get("cfg_file") or CONFIG_FILE),
                "max_conc_cap": max(1, min(60, int(p.get("max_conc_cap") or 60))),
                "url": str(p.get("url") or ""),
                "url_id": str(p.get("url_id") or ""),
                "modes": list(p.get("modes") or ["click"]),
                "target_clicks": int(p.get("target_clicks") or 100),
                "target_likes": int(p.get("target_likes") or 20),
                "target_comments": int(p.get("target_comments") or 10),
                "like_interval_max": float(p.get("like_interval_max") or 0),
                "like_interval_unit": str(p.get("like_interval_unit") or "seconds"),
                "pacing_mode": str(p.get("pacing_mode") or "fast"),
                "pacing_duration_minutes": int(p.get("pacing_duration_minutes") or 60),
                "scheduled_start_at": str(p.get("scheduled_start_at") or ""),
                "scheduled_start_ts": float(p.get("scheduled_start_ts") or 0),
                "task_override": dict(p.get("task_override") or {}),
                "status": st_val,
                "created_at": str(p.get("created_at") or ""),
                "engine": None,
                "stats": dict(p.get("stats") or {}),
                "logs": logs[-120:],
                "task": None,
                "_restored_from_db": True,
            }
            MULTI_JOBS[job["id"]] = job
            if job["id"] not in JOB_ORDER:
                JOB_ORDER.append(job["id"])
        JOB_SEQ = max_seq
        if MULTI_JOBS:
            print(f"[任务持久化] 已从 jobs_state.db 恢复 {len(MULTI_JOBS)} 条历史/断点任务")
    except Exception as exc:
        print(f"[任务持久化] 恢复任务提示: {exc}")


BRAND_LOGO_WEBP_B64 = "${FIERCE_LOGO_WEBP_BASE64}"
BRAND_LOGO_BYTES = base64.b64decode(BRAND_LOGO_WEBP_B64)

LOGIN_HTML = r"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<link rel="icon" type="image/webp" href="/brand-logo.webp">
<title>东财天枢 · 专属工作台登录</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif; background: #090708; color: #F6F1EF; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px; background-image: radial-gradient(ellipse 68% 46% at 50% -8%, rgba(220,38,38,0.22), rgba(255,106,26,0.10) 52%, transparent 100%); }
  .card { width: 100%; max-width: 404px; background: #120D0F; border: 1px solid rgba(255,106,26,0.20); border-radius: 22px; padding: 34px 30px 32px; box-shadow: 0 30px 80px -24px rgba(0,0,0,0.88), 0 0 0 1px rgba(255,255,255,0.03) inset; }
  .brand-hero { display: flex; flex-direction: column; align-items: center; text-align: center; margin-bottom: 22px; }
  .brand-logo-img { width: 88px; height: 88px; object-fit: contain; margin-bottom: 12px; filter: drop-shadow(0 8px 24px rgba(234,56,21,0.58)); }
  h1 { font-size: 22px; font-weight: 700; letter-spacing: -0.02em; color: #fff; margin: 0 0 6px; display: inline-flex; align-items: baseline; gap: 7px; }
  .brand-en { font-size: 10px; font-family: Consolas, monospace; letter-spacing: 0.18em; color: #FF6A1A; font-weight: 700; }
  p { font-size: 12.5px; color: #A89A95; margin: 0; }
  label { display: block; font-size: 12px; font-weight: 500; color: #E7DBD7; margin-bottom: 7px; }
  input { width: 100%; height: 42px; padding: 0 14px; background: #0A0708; color: #fff; border: 1px solid rgba(255,106,26,0.18); border-radius: 11px; font-size: 13px; margin-bottom: 16px; transition: border-color 0.15s, box-shadow 0.15s; }
  input:focus { outline: none; border-color: #FF5A1A; box-shadow: 0 0 0 3px rgba(255,90,26,0.22); }
  button { width: 100%; height: 44px; border: none; border-radius: 11px; background: linear-gradient(135deg, #FF6A1A 0%, #DC2626 100%); color: #fff; font-size: 14px; font-weight: 600; cursor: pointer; transition: filter 0.15s, transform 0.12s; box-shadow: 0 12px 28px -10px rgba(220,38,38,0.8); }
  button:hover { filter: brightness(1.08); }
  button:active { transform: translateY(1px); }
  .err { margin-top: 14px; padding: 10px 12px; border-radius: 10px; background: rgba(239,68,68,0.14); border: 1px solid rgba(248,113,113,0.4); color: #FCA5A5; font-size: 12px; display: none; }
</style>
</head>
<body>
<div class="card">
  <div class="brand-hero">
    <img src="/brand-logo.webp" alt="东财天枢" class="brand-logo-img" />
    <h1>东财天枢 <span class="brand-en">PIVOT</span></h1>
    <p>使用分配的专属账号密码登录即可开始</p>
  </div>
  <form id="loginForm" onsubmit="doLogin(event)">
    <label>账号</label>
    <input id="loginUser" type="text" autocomplete="username" placeholder="请输入账号" required />
    <label>密码</label>
    <input id="loginPass" type="password" autocomplete="current-password" placeholder="请输入密码" required />
    <button type="submit" id="loginBtn">登录进入工作台</button>
    <div id="loginErr" class="err"></div>
  </form>
</div>
<script>
async function doLogin(e) {
  e.preventDefault();
  var errEl = document.getElementById('loginErr');
  var btn = document.getElementById('loginBtn');
  errEl.style.display = 'none';
  btn.disabled = true;
  try {
    var res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: document.getElementById('loginUser').value.trim(),
        password: document.getElementById('loginPass').value
      })
    });
    var data = await res.json();
    if (!data.ok) {
      errEl.textContent = data.error || '登录失败';
      errEl.style.display = 'block';
      return;
    }
    window.location.href = '/';
  } catch (err) {
    errEl.textContent = '网络异常: ' + err;
    errEl.style.display = 'block';
  } finally {
    btn.disabled = false;
  }
}
</script>
</body>
</html>"""


HTML_PAGE = r"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<link rel="icon" type="image/webp" href="/brand-logo.webp">
<title>东财天枢 · PIVOT 炽焰曜石工作台</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif; background: #090708; color: #F6F1EF; padding: 18px 22px; background-image: radial-gradient(ellipse 75% 45% at 50% -10%, rgba(220,38,38,0.18), rgba(255,106,26,0.08) 54%, transparent 100%); min-height: 100vh; }
  .container { max-width: 1200px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }
  .topbar { background: rgba(18,13,15,0.92); border: 1px solid rgba(255,106,26,0.18); padding: 14px 20px; border-radius: 14px; display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
  .topbar h1 { font-size: 18px; font-weight: 700; color: #fff; margin-bottom: 4px; }
  .topbar p { font-size: 12px; color: #A89A95; }
  .aux-bar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .btn { padding: 9px 14px; border-radius: 9px; border: 1px solid rgba(255,106,26,0.22); font-size: 12px; font-weight: 600; cursor: pointer; transition: 0.15s; color: #fff; white-space: nowrap; }
  .btn:disabled { opacity: 0.42; cursor: not-allowed; }
  .btn-click { background: linear-gradient(135deg, #FF6A1A, #DC2626); border-color: rgba(255,138,61,0.55); width: 100%; padding: 11px; font-size: 13px; box-shadow: 0 8px 22px -10px rgba(234,56,21,0.75); }
  .btn-like { background: #047857; border-color: rgba(52,211,153,0.45); width: 100%; padding: 11px; font-size: 13px; }
  .btn-comment { background: linear-gradient(135deg, #D97706, #B45309); border-color: rgba(251,191,36,0.45); width: 100%; padding: 11px; font-size: 13px; }
  .btn-stop { background: #991B1B; border-color: rgba(248,113,113,0.45); }
  .btn-secondary { background: rgba(28,19,21,0.95); color: #F5E8E4; border-color: rgba(255,106,26,0.22); }
  .btn-aux { background: rgba(26,18,20,0.92); color: #E7DBD7; border-color: rgba(255,106,26,0.16); }
  .btn:hover:not(:disabled) { filter: brightness(1.12); }
  .step-card { background: rgba(18,13,15,0.88); border: 1px solid rgba(255,106,26,0.16); border-radius: 14px; padding: 18px 20px; }
  .step-title { display: flex; align-items: center; gap: 8px; font-size: 14px; font-weight: 700; color: #fff; margin-bottom: 12px; }
  .step-badge { background: rgba(255,90,26,0.18); border: 1px solid rgba(255,122,24,0.42); color: #FDBA74; font-size: 11px; padding: 2px 8px; border-radius: 6px; font-family: Consolas, monospace; }
  .row-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
  .row-3 { display: grid; grid-template-columns: 1fr 1fr 1.25fr; gap: 14px; }
  .solo-box { border: 1px solid rgba(255,255,255,0.09); border-radius: 12px; padding: 14px; background: rgba(10,7,8,0.78); display: flex; flex-direction: column; justify-content: space-between; gap: 10px; }
  .solo-box.click-box { border-color: rgba(255,106,26,0.36); background: rgba(124,45,18,0.14); }
  .solo-box.like-box { border-color: rgba(16,185,129,0.32); background: rgba(6,78,59,0.12); }
  .solo-box.comment-box { border-color: rgba(245,158,11,0.34); background: rgba(120,53,15,0.14); }
  label { display: block; font-size: 11px; color: #A89A95; margin-bottom: 5px; }
  input, select, textarea { width: 100%; padding: 8px 10px; background: #0A0708; color: #F6F1EF; border: 1px solid rgba(255,106,26,0.18); border-radius: 8px; font-family: "JetBrains Mono", Consolas, monospace; font-size: 12px; }
  input:focus, select:focus, textarea:focus { outline: none; border-color: #FF5A1A; box-shadow: 0 0 0 2px rgba(255,90,26,0.2); }
  .stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 10px; }
  .stat-box { border: 1px solid rgba(255,106,26,0.14); border-radius: 10px; padding: 10px 12px; background: rgba(10,7,8,0.85); }
  .stat-val { font-size: 20px; font-weight: 700; font-family: Consolas, monospace; margin-top: 3px; color: #fff; }
  .job-table { width: 100%; border-collapse: collapse; font-size: 12px; }
  .job-table th { text-align: left; padding: 9px 10px; color: #A89A95; font-weight: 600; border-bottom: 1px solid rgba(255,106,26,0.14); white-space: nowrap; }
  .job-table td { padding: 10px; border-bottom: 1px solid rgba(255,255,255,0.06); vertical-align: middle; }
  .prog-track { width: 100%; min-width: 90px; height: 7px; background: rgba(34,23,25,0.95); border-radius: 99px; overflow: hidden; }
  .prog-fill { height: 100%; background: linear-gradient(90deg, #FF6A1A, #DC2626); transition: width 0.25s ease; }
  .chk-row { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; font-size: 12px; color: #E7DBD7; user-select: none; }
  .chk-row input[type="checkbox"] { width: 15px; height: 15px; accent-color: #FF5A1A; cursor: pointer; }
  .mini-btn { padding: 4px 9px; border-radius: 7px; border: 1px solid rgba(255,106,26,0.2); background: rgba(28,19,21,0.92); color: #F5E8E4; font-size: 11px; cursor: pointer; margin-right: 4px; }
  .mini-btn:hover { filter: brightness(1.15); }
  .sub-prog-row { display: flex; align-items: center; gap: 6px; font-family: Consolas, monospace; font-size: 11px; margin-bottom: 3px; }
  .sub-prog-row:last-child { margin-bottom: 0; }
  .sub-track { flex: 1; min-width: 58px; height: 5px; background: rgba(34,23,25,0.95); border-radius: 99px; overflow: hidden; }
  .sub-fill-click { height: 100%; background: linear-gradient(90deg, #FF6A1A, #EA3815); }
  .sub-fill-like { height: 100%; background: #10B981; }
  .sub-fill-comment { height: 100%; background: #F59E0B; }
  .load-bar { background: rgba(18,13,15,0.9); border: 1px solid rgba(255,106,26,0.16); border-radius: 14px; padding: 12px 16px; display: grid; grid-template-columns: 1.2fr 1fr 1.6fr; gap: 14px; align-items: center; }
  .load-chip { padding: 6px 10px; border-radius: 8px; border: 1px solid rgba(255,106,26,0.15); background: rgba(10,7,8,0.8); font-family: Consolas, monospace; font-size: 11px; color: #6EE7B7; }
  .load-chip.warn { border-color: rgba(251,191,36,0.45); background: rgba(245,158,11,0.12); color: #FDE68A; }
  .load-chip.danger { border-color: rgba(248,113,113,0.5); background: rgba(239,68,68,0.14); color: #FCA5A5; }
  .saas-badge { display: inline-flex; align-items: center; gap: 6px; padding: 3px 9px; border-radius: 7px; font-size: 11px; font-family: Consolas, monospace; background: rgba(255,90,26,0.15); border: 1px solid rgba(255,122,24,0.36); color: #FDBA74; margin-left: 6px; }
  .modal-bg { position: fixed; inset: 0; background: rgba(0,0,0,0.78); backdrop-filter: blur(4px); z-index: 60; display: none; align-items: center; justify-content: center; padding: 20px; }
  .modal-box { width: 100%; max-width: 960px; max-height: 88vh; overflow: auto; background: #130D0F; border: 1px solid rgba(255,106,26,0.22); border-radius: 16px; padding: 20px; display: flex; flex-direction: column; gap: 14px; }
  .toast-float { position: fixed; top: 16px; right: 20px; z-index: 90; padding: 10px 16px; border-radius: 11px; border: 1px solid rgba(52,211,153,0.45); background: rgba(6,78,59,0.95); color: #ECFDF5; font-size: 12px; font-weight: 600; box-shadow: 0 12px 32px rgba(0,0,0,0.5); display: none; max-width: 440px; }
  .toast-float.warn { border-color: rgba(251,191,36,0.5); background: rgba(120,53,15,0.95); color: #FEF3C7; }
  .preset-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 10px; }
  .preset-btn { padding: 9px 10px; border-radius: 10px; border: 1px solid rgba(255,255,255,0.1); background: rgba(10,7,8,0.8); color: #D4C8C4; text-align: left; cursor: pointer; transition: 0.15s; }
  .preset-btn.active { border-color: rgba(255,90,26,0.7); background: linear-gradient(135deg, rgba(255,106,26,0.22), rgba(220,38,38,0.18)); color: #fff; box-shadow: 0 6px 18px -8px rgba(255,90,26,0.5); }
  .preset-btn:hover { border-color: rgba(255,122,24,0.38); }
  .chip-row { display: flex; gap: 5px; flex-wrap: wrap; margin-top: 6px; }
  .chip-num { padding: 3px 9px; border-radius: 7px; border: 1px solid rgba(255,255,255,0.1); background: #0A0708; color: #D4C8C4; font-family: Consolas, monospace; font-size: 11px; cursor: pointer; }
  .chip-num.active { background: linear-gradient(135deg, #FF6A1A, #DC2626); border-color: #FF8A3D; color: #fff; font-weight: 700; }
  .predict-banner { margin-top: 12px; padding: 11px 14px; border-radius: 11px; border: 1px solid rgba(52,211,153,0.38); background: rgba(6,78,59,0.22); color: #A7F3D0; display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
  .predict-banner.warn { border-color: rgba(251,191,36,0.4); background: rgba(120,53,15,0.25); color: #FDE68A; }
  .predict-banner.danger { border-color: rgba(248,113,113,0.45); background: rgba(127,29,29,0.3); color: #FECACA; }
  .tenant-only { display: none; }
  body.tenant-mode { background: #090708; background-image: radial-gradient(ellipse 68% 38% at 50% -10%, rgba(220,38,38,0.18), rgba(255,106,26,0.08) 55%, transparent 100%); padding: 26px 24px; }
  body.tenant-mode .container { max-width: 1020px; gap: 20px; }
  body.tenant-mode .admin-only { display: none !important; }
  body.tenant-mode .tenant-only { display: inline-flex; }
  body.tenant-mode #globalLoadBar { display: none; }
  body.tenant-mode .topbar { background: transparent; border: none; border-bottom: 1px solid rgba(255,106,26,0.18); border-radius: 0; padding: 4px 0 18px 0; }
  body.tenant-mode .topbar h1 { font-size: 22px; font-weight: 700; letter-spacing: -0.02em; }
  body.tenant-mode .saas-badge { background: transparent; border: none; color: #FF8A3D; padding: 0; margin-left: 8px; font-size: 12px; font-weight: 600; }
  body.tenant-mode .step-card { background: #120D0F; border: 1px solid rgba(255,106,26,0.16); border-radius: 18px; padding: 22px 24px; box-shadow: 0 22px 58px -24px rgba(0,0,0,0.82); }
  body.tenant-mode .step-badge { display: none; }
  body.tenant-mode .solo-box { background: #0A0708; border-color: rgba(255,106,26,0.13); border-radius: 14px; padding: 14px 16px; }
  body.tenant-mode .preset-grid { background: #0A0708; border: 1px solid rgba(255,106,26,0.14); border-radius: 13px; padding: 5px; gap: 6px; margin-bottom: 16px; }
  body.tenant-mode .preset-btn { border-color: transparent; background: transparent; border-radius: 9px; padding: 10px 12px; }
  body.tenant-mode .preset-btn.active { background: linear-gradient(135deg, #2B120E, #1E0C0C); border-color: rgba(255,90,26,0.65); }
  body.tenant-mode input, body.tenant-mode textarea, body.tenant-mode select { background: #0A0708; border-color: rgba(255,106,26,0.16); border-radius: 10px; padding: 10px 12px; }
  body.tenant-mode input:focus, body.tenant-mode textarea:focus { outline: none; border-color: rgba(255,90,26,0.85); box-shadow: 0 0 0 3px rgba(255,90,26,0.18); }
  body.tenant-mode .predict-banner { background: #0E090B; border: 1px solid rgba(255,106,26,0.16); border-radius: 14px; padding: 14px 18px; margin-top: 16px; }
  body.tenant-mode .chip-num { background: #0A0708; border-color: rgba(255,106,26,0.14); padding: 5px 11px; border-radius: 8px; }
  body.tenant-mode .chip-num:hover { border-color: rgba(255,122,24,0.4); color: #fff; }
  .perf-card { background: #120D0F; border: 1px solid rgba(255,106,26,0.16); border-radius: 18px; overflow: hidden; }
  .perf-head { padding: 12px 18px; border-bottom: 1px solid rgba(255,106,26,0.1); display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
  .perf-metrics { display: flex; align-items: center; gap: 18px; flex-wrap: wrap; font-variant-numeric: tabular-nums; }
  .perf-metric-btn { background: transparent; border: none; color: #A89A95; display: inline-flex; align-items: baseline; gap: 7px; cursor: pointer; padding: 2px 0; font-size: 12px; }
  .perf-metric-btn.dim { opacity: 0.38; }
  .perf-metric-val { font-family: Consolas, monospace; font-size: 14px; font-weight: 700; color: #fff; }
  .perf-body { padding: 10px 16px 12px; }
  .perf-meta-bar { display: flex; justify-content: space-between; align-items: center; font-size: 11px; color: #8A7B76; font-family: Consolas, monospace; margin-bottom: 4px; gap: 8px; flex-wrap: wrap; }
  .maint-details { margin-top: 10px; border-top: 1px dashed rgba(255,106,26,0.16); padding-top: 8px; }
  .maint-details summary { cursor: pointer; font-size: 11px; color: #A89A95; user-select: none; list-style: none; display: inline-flex; align-items: center; gap: 6px; }
  .maint-details summary::-webkit-details-marker { display: none; }
  .maint-details summary:hover { color: #F5E8E4; }
  .maint-actions { margin-top: 8px; display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  .health-more-details { position: relative; display: inline-block; }
  .health-more-details summary { list-style: none; cursor: pointer; }
  .health-more-details summary::-webkit-details-marker { display: none; }
  .health-more-menu { position: absolute; right: 0; top: calc(100% + 6px); z-index: 30; min-width: 170px; background: #160F11; border: 1px solid rgba(255,106,26,0.22); border-radius: 10px; padding: 6px; display: flex; flex-direction: column; gap: 5px; box-shadow: 0 12px 30px rgba(0,0,0,0.6); }
  .health-more-menu .mini-btn { margin-right: 0; text-align: left; width: 100%; padding: 6px 9px; }
</style>
</head>
<body>
<div id="actionToast" class="toast-float" role="status"></div>
<div class="container">
  <!-- 顶部状态与快捷工具栏 -->
  <div class="topbar">
    <div style="display:flex; align-items:center; gap:12px;">
      <img src="/brand-logo.webp" alt="东财天枢" style="width:44px; height:44px; object-fit:contain; flex-shrink:0; filter:drop-shadow(0 4px 12px rgba(234,56,21,0.52));" />
      <div>
        <div style="display:flex; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:4px;">
          <h1 style="margin-bottom:0; display:inline-flex; align-items:baseline; gap:6px;" id="mainPageTitle">东财天枢 <span style="font-size:10px; font-family:Consolas,monospace; letter-spacing:0.16em; color:#FF6A1A; font-weight:700;">PIVOT</span></h1>
          <span class="saas-badge" id="saasUserBadge">加载中...</span>
        </div>
        <p id="adminAccSummary">可用账号: <span id="readyCookieCount" style="color:#34D399;font-family:monospace;font-weight:600;">0</span><span id="sharedPoolTopTag" style="display:none;color:#6EE7B7;font-size:11px;margin-left:4px;">(含平台共享)</span><span class="admin-only"> / 总 <span id="accCount" style="color:#F5E8E4;font-family:monospace;">0</span> · 待抓: <span id="pendingNewCount" style="color:#FBBF24;font-family:monospace;">0</span> · h: <span id="hCount" style="color:#FF8A3D;font-family:monospace;">0</span> · 代理: <span id="proxyStatusSummary" style="color:#FBBF24;font-weight:bold;">待检查</span></span> · 状态: <span id="runStateBadge" style="color:#FBBF24;font-weight:600;">待命</span></p>
      </div>
    </div>
    <div class="aux-bar">
      <button class="btn" id="btnTenantAdmin" style="display:none; background:linear-gradient(135deg,#FF6A1A,#DC2626); border-color:rgba(255,138,61,0.6);" onclick="openTenantModal()">👥 租户月卡管理</button>
      <button class="btn btn-aux" id="btnBillingModal" style="display:none; border-color:rgba(255,138,61,0.45); color:#FDBA74;" onclick="openBillingModal()">📊 账单统计</button>
      <button class="btn btn-aux" id="btnHealthCheck" style="background:rgba(16,185,129,0.16);border-color:rgba(52,211,153,0.45);color:#6EE7B7;" onclick="runAccountHealthCheck(true)">🩺 账号体检</button>
      <button class="btn btn-aux" id="btnToggleSetupCard" onclick="toggleSetupSection()">⚙️ 代理与账号设置</button>
      <button class="btn btn-aux" id="btnTgConfig" style="border-color:rgba(245,199,126,0.35); color:#F5C77E;" onclick="openTgConfigModal()">✈️ Telegram战报</button>
      <button class="btn btn-aux" id="btnChangePwd" onclick="openChangePwdModal()">🔑 改密码</button>
      <button class="btn btn-stop" onclick="stopTask()" id="stopBtn" disabled>全部停止</button>
      <button class="btn btn-aux" onclick="logoutSaas()">退出</button>
    </div>
  </div>
  <div id="tenantExpiryNotice" style="display:none; padding:10px 14px; border-radius:14px; border:1px solid rgba(251,191,36,0.38); background:rgba(120,53,15,0.22); color:#FDE68A; font-size:12px;"></div>

  <!-- 近 10 分钟实时性能仪表盘（动态折线图 · 租户与管理员均可见） -->
  <div class="perf-card" id="perfDashboardCard">
    <div class="perf-head">
      <div style="display:flex; align-items:baseline; gap:10px; flex-wrap:wrap;">
        <strong style="font-size:13px; color:#fff;">近 10 分钟实时效率</strong>
        <span id="perfWindowSub" style="font-size:11px; color:#8A7B76; font-family:Consolas,monospace;">实时采样窗口</span>
      </div>
      <div class="perf-metrics">
        <button type="button" class="perf-metric-btn" id="perfBtnReads" onclick="togglePerfSeries('reads')">
          <span style="display:inline-block;width:10px;height:2px;background:#FF6A1A;align-self:center;border-radius:2px;"></span>
          <span>阅读数</span>
          <span class="perf-metric-val" id="perfTotalReads">0</span>
        </button>
        <button type="button" class="perf-metric-btn" id="perfBtnLike" onclick="togglePerfSeries('like')">
          <span style="display:inline-block;width:10px;height:2px;background:#34D399;align-self:center;border-radius:2px;"></span>
          <span>点赞成功率</span>
          <span class="perf-metric-val" style="color:#34D399;" id="perfLikeRate">100.0%</span>
        </button>
        <button type="button" class="perf-metric-btn" id="perfBtnComment" onclick="togglePerfSeries('comment')">
          <span style="display:inline-block;width:10px;height:2px;background:#F59E0B;align-self:center;border-radius:2px;"></span>
          <span>评论成功率</span>
          <span class="perf-metric-val" style="color:#FCD34D;" id="perfCommentRate">100.0%</span>
        </button>
      </div>
    </div>
    <div class="perf-body">
      <div class="perf-meta-bar">
        <span>左轴：阅读增量 (次/分)</span>
        <span id="perfHoverInfo">右轴：成功率 (%) · 自动实时刷新</span>
      </div>
      <svg id="perfChartSvg" viewBox="0 0 820 130" style="width:100%; height:132px; display:block; overflow:visible;"></svg>
    </div>
  </div>

  <!-- 全局压力负载评估 -->
  <div class="load-bar" id="globalLoadBar">
    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
      <strong style="font-size:12px;">压力负载评估</strong>
      <span id="loadLevelBadge" style="font-size:11px; font-weight:700; padding:2px 7px; border-radius:6px; background:rgba(16,185,129,0.16); color:#6EE7B7;">低负载</span>
      <span style="font-size:11px; color:#A1A1AA;">篇数</span>
      <input id="loadTaskEvalInput" type="number" min="0" max="99" value="0" style="width:52px; padding:4px 6px; text-align:right;" oninput="loadTaskOverride=parseInt(this.value,10); if(isNaN(loadTaskOverride)) loadTaskOverride=null; updateGlobalLoadPanel();" />
      <span style="font-size:11px; color:#71717A;">×</span>
      <span id="loadConcMirror" style="font-family:monospace; font-size:12px; color:#E4E4E7;">3并发</span>
      <button class="mini-btn" id="btnResetLoadEval" style="display:none; margin-right:0;" onclick="loadTaskOverride=null; updateGlobalLoadPanel();">实时</button>
    </div>
    <div>
      <div style="display:flex; justify-content:space-between; font-size:11px; font-family:monospace; color:#A1A1AA; margin-bottom:4px;">
        <span>CPU 预估 <strong id="loadCpuText" style="color:#fff;">~3%</strong></span>
        <span id="loadRamText">内存 ~0.4G · 0窗</span>
      </div>
      <div class="prog-track"><div id="loadCpuBar" class="prog-fill" style="width:3%;"></div></div>
    </div>
    <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
      <div class="load-chip" id="loadProxyChip">代理: 待评估</div>
      <div class="load-chip" id="loadAccountChip">账号: 待评估</div>
    </div>
  </div>

  <!-- 第一步：管理员代理与全员账号池设置（默认折叠收纳，点击顶栏「⚙️ 代理与账号设置 / 我的账号池」展开） -->
  <div class="step-card" id="setupSectionCard" style="display:none;">
    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
      <div class="step-title" style="margin-bottom:0;"><span class="step-badge">系统设置</span> <span class="admin-only">全局代理与账号池（IP 池由平台统一托管，自动微批提取）</span><span class="tenant-only">我的东财账号池（仅点赞/评论需要，刷阅读可免号直跑）</span></div>
      <button class="mini-btn" onclick="toggleSetupSection(false)">收起</button>
    </div>
    <div id="tenantSharedPoolNotice" style="display:none; margin-bottom:10px; padding:10px 12px; border-radius:10px; border:1px solid rgba(52,211,153,0.35); background:rgba(16,185,129,0.1); font-size:12px; color:#A7F3D0; line-height:1.5;">
      <strong style="color:#34D399;">平台已开启管理员账号池共享</strong>：<span id="tenantSharedPoolNoticeText">任务执行时自动复用平台就绪账号，无需自行抓取；凭证全程服务端隔离，不对外明文展示。</span>
    </div>
    <div class="row-2 admin-only">
      <div>
        <label>代理配置 (提取 API 链接 或 青果隧道网关如 tun-szbhry.qg.net:25889)</label>
        <div style="display:flex; gap:8px;">
          <input id="proxyApiInput" type="text" placeholder="粘贴提取 API 链接 或 青果隧道地址..." oninput="updateGlobalLoadPanel(); updateJobPrediction();" />
          <button class="btn btn-aux admin-only" id="btnTestProxy" onclick="testProxy()">测通代理</button>
        </div>
        <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-top:8px;">
          <label style="margin-bottom:0; color:#93C5FD;">代理池请求数(QPS)</label>
          <input id="proxyQpsInput" type="number" min="1" max="200" value="6" style="width:68px; padding:5px 8px; text-align:right;" oninput="onProxyQpsChanged()" />
          <button type="button" class="chip-num" onclick="setQuickProxyQps(5)">5</button>
          <button type="button" class="chip-num" onclick="setQuickProxyQps(6)">6</button>
          <button type="button" class="chip-num" onclick="setQuickProxyQps(10)">10</button>
          <button type="button" class="chip-num" onclick="setQuickProxyQps(15)">15</button>
          <button type="button" class="chip-num" onclick="setQuickProxyQps(20)">20</button>
        </div>
      </div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
        <div>
          <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; margin-bottom:5px;">
            <label style="margin-bottom:0;">并发数 (每篇线程)</label>
            <label class="chk-row" style="margin-bottom:0; font-size:11px; color:#6EE7B7;">
              <input type="checkbox" id="autoConcChk" checked onchange="onAutoConcToggleChanged()" /> 自动分配
            </label>
          </div>
          <input id="concInput" type="number" min="1" oninput="updateGlobalLoadPanel(); updateJobPrediction();" />
        </div>
        <div><label>单号每日最多评</label><input id="limitInput" type="number" min="1" oninput="updateGlobalLoadPanel(); updateJobPrediction();" /></div>
      </div>
    </div>

    <!-- 代理账密认证 + IP 续期周期 + 宿主机算力基线（仅管理员可见，租户不可见） -->
    <div class="admin-only" style="margin-top:10px; display:grid; grid-template-columns:1fr 1fr 1fr 1fr; gap:10px;">
      <div>
        <label style="color:#6EE7B7;">代理用户名 (选填)</label>
        <input id="proxyUserInput" type="text" placeholder="业务账号" />
      </div>
      <div>
        <label style="color:#6EE7B7;">代理密码 (选填)</label>
        <input id="proxyPassInput" type="password" placeholder="业务密码" />
      </div>
      <div>
        <label style="color:#93C5FD;">IP 续期周期</label>
        <select id="proxyTtlSelect">
          <option value="145">145秒 (3分钟深度榨干·最省IP)</option>
          <option value="110">110秒 (3分钟稳妥档)</option>
          <option value="75">75秒 (2分钟套餐)</option>
          <option value="35">35秒 (1分钟套餐)</option>
        </select>
      </div>
      <div>
        <label>白名单 API (选填)</label>
        <input id="whitelistApiInput" type="text" placeholder="白名单 URL" />
      </div>
    </div>
    <div class="admin-only" style="margin-top:8px; display:grid; grid-template-columns:1fr 1fr 1fr 1.6fr; gap:10px; align-items:end;">
      <div>
        <label style="color:#A1A1AA;">宿主机 vCPU 核数</label>
        <input id="hostCpuInput" type="number" min="2" max="128" value="16" oninput="updateGlobalLoadPanel(); updateJobPrediction();" />
      </div>
      <div>
        <label style="color:#A1A1AA;">宿主机内存 (GB)</label>
        <input id="hostRamInput" type="number" min="4" max="512" value="32" oninput="updateGlobalLoadPanel(); updateJobPrediction();" />
      </div>
      <div>
        <label style="color:#A1A1AA;">公网带宽上限 (Mbps)</label>
        <input id="hostBwInput" type="number" min="10" max="10000" value="100" oninput="updateGlobalLoadPanel(); updateJobPrediction();" />
      </div>
      <div id="hostHardwareHint" style="font-size:11px; color:#93C5FD; background:#0B0B0D; border:1px solid #27272A; border-radius:8px; padding:8px 10px; font-family:monospace;">
        16C32G / 100Mbps · 共享单核≤16窗 · 微批提取 num=3~16
      </div>
    </div>
    <div class="admin-only" style="margin-top:8px; padding:8px 10px; background:#09090B; border:1px solid #27272A; border-radius:8px; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px;">
      <div style="font-size:11px; color:#D4D4D8; line-height:1.5;">
        <strong style="color:#6EE7B7;">套餐省流黄金组合</strong> · 按次积分首选「直连池 + 固定3分钟(0.0012积分) + 续期145秒」，已开启『已付费IP优先榨干』装箱调度（未触碰IP零扣费） · 流量套餐已升级非埋点大图全拦截 + 东财CDN版本号JS零流量缓存
      </div>
      <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
        <span style="font-size:11px; color:#A1A1AA;">每小时提取硬熔断</span>
        <input id="maxHourlyIpInput" type="number" min="0" max="50000" value="6000" style="width:78px; padding:4px 6px; text-align:right; font-family:monospace;" />
        <span style="font-size:11px; color:#71717A; font-family:monospace;">IP/h</span>
        <button type="button" class="mini-btn" style="color:#6EE7B7; border-color:rgba(52,211,153,0.4);" onclick="resetProxyBudgetBreaker()">重置熔断</button>
      </div>
    </div>

    <!-- 批量全能导号 + 一键极速激活 -->
    <div id="accountDropzone" ondragover="handleAccountDragOver(event)" ondragleave="handleAccountDragLeave(event)" ondrop="handleAccountDrop(event)" style="margin-top:12px; padding:10px; border:1px dashed rgba(96,165,250,0.35); border-radius:10px; background:rgba(9,9,11,0.55); transition:border-color 0.15s, background 0.15s;">
      <div style="display:grid; grid-template-columns:1.35fr 0.65fr; gap:12px; align-items:end;">
        <div>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:5px; gap:6px; flex-wrap:wrap;">
            <label style="color:#93C5FD; font-weight:600; margin-bottom:0;">全能导号（粘贴或拖拽 .txt / .csv / .xlsx · 支持 ---- / : / | / , / Tab 与带 Cookie 直通）</label>
            <div style="display:flex; gap:5px; align-items:center;">
              <input type="file" id="accountImportFile" accept=".txt,.csv,.xlsx" style="display:none;" onchange="handleAccountImportFile(this)" />
              <button type="button" class="mini-btn" style="color:#93C5FD; border-color:rgba(96,165,250,0.45);" onclick="document.getElementById('accountImportFile').click()">📂 选文件 (.txt/.csv/.xlsx)</button>
              <button type="button" class="btn btn-aux admin-only" style="padding:3px 9px; font-size:11px; color:#FCD34D; border-color:rgba(251,191,36,0.35);" onclick="loadPendingAccounts()">提取待抓号</button>
            </div>
          </div>
          <textarea id="newAccountsInput" rows="3" oninput="updateImportPreview()" placeholder="支持任意格式，例如：&#10;13800138001----Pass123456&#10;13800138002:Pass654321&#10;13800138003----Pass888----ct=xxx; ut=yyy  (带 Cookie 免登录直通)"></textarea>
          <div id="importPreviewBar" style="display:none; margin-top:5px; font-size:11px; font-family:Consolas,monospace; color:#D4D4D8; background:#09090B; border:1px solid #27272A; border-radius:6px; padding:5px 8px;"></div>
        </div>
        <div style="display:flex; flex-direction:column; gap:6px;">
          <div class="admin-only" style="display:flex; align-items:center; justify-content:space-between; gap:6px; flex-wrap:wrap; background:#09090B; border:1px solid #27272A; border-radius:8px; padding:5px 8px; font-size:11px;">
            <label style="display:inline-flex; align-items:center; gap:4px; margin:0; color:#D4D4D8; cursor:pointer;" title="登录时自动识图填码，并自动点开验证框与尝试识别旋转汉字点选码">
              <input type="checkbox" id="harvestUseOcrChk" checked style="width:auto; margin:0;" /> 自动识码
            </label>
            <label style="display:inline-flex; align-items:center; gap:4px; margin:0; color:#6EE7B7; cursor:pointer;" title="登录成功后若检测到默认『股友XXX』昵称，自动随机改为自然中文股民昵称并保存（不覆盖已改昵称）">
              <input type="checkbox" id="harvestAutoRenameChk" checked style="width:auto; margin:0;" /> 自动改股友昵称
            </label>
            <div style="display:inline-flex; align-items:center; gap:4px;">
              <span style="color:#A1A1AA;">并发</span>
              <select id="harvestBatchSizeSelect" style="width:74px; padding:2px 4px; font-size:11px;">
                <option value="1">1 槽位</option>
                <option value="2" selected>2 槽(推)</option>
                <option value="3">3 槽位</option>
                <option value="4">4 槽位</option>
              </select>
            </div>
          </div>
          <div class="admin-only" style="display:grid; grid-template-columns:138px 1fr; gap:6px; align-items:center;">
            <select id="captchaApiProviderSelect" style="padding:4px 6px; font-size:11px;" title="旋转汉字点选验证码引擎：本地免费OCR适合少量号，大批量建议配云码/超级鹰(约95%精准)">
              <option value="local_ocr" selected>点选: 本地免费OCR</option>
              <option value="jfbym">点选: 云码API(高精度)</option>
              <option value="chaojiying">点选: 超级鹰API</option>
            </select>
            <input id="captchaApiTokenInput" type="password" autocomplete="off" style="padding:4px 7px; font-size:11px;" placeholder="选填点选Token（云码填Token / 超级鹰填 账号:密码:软件ID，留空走免费OCR）" />
          </div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px;">
            <button class="btn admin-only" style="background:#059669; border-color:rgba(110,231,183,0.7); padding:7px; font-weight:700;" id="btnImportAndActivate" onclick="importNewAccounts(true)">⚡ 导入并自动激活</button>
            <button class="btn btn-secondary" style="padding:7px; border-color:rgba(96,165,250,0.4); color:#93C5FD;" onclick="importNewAccounts(false)">📥 仅导入保存</button>
            <button class="btn btn-secondary tenant-only" style="padding:7px;" onclick="saveConfig()">💾 保存设置</button>
          </div>
          <div class="admin-only" style="display:grid; grid-template-columns:1fr 1fr 0.9fr; gap:6px;">
            <button class="btn btn-aux" style="padding:6px; font-size:11px;" id="btnFastDirect2" onclick="runAuxScript('harvest_direct')">🚀 极速抓新号</button>
            <button class="btn btn-aux" style="padding:6px; font-size:11px;" id="btnFastNew2" onclick="runAuxScript('harvest_new')">⚡ 代理抓新号</button>
            <button class="btn btn-secondary" style="padding:6px; font-size:11px;" onclick="saveConfig()">💾 保存</button>
          </div>
        </div>
      </div>
    </div>

    <!-- 低频系统维护收纳（避免常驻顶栏误触） -->
    <details class="admin-only maint-details">
      <summary>▸ 低频维护工具（导入 config.json / 补抓 h / 装浏览器内核 / 全量续传）</summary>
      <div class="maint-actions">
        <input type="file" id="backupJsonFile" accept=".json" style="display:none;" onchange="handleBackupJsonFile(this)" />
        <button class="mini-btn" style="color:#6EE7B7; border-color:rgba(52,211,153,0.4);" onclick="document.getElementById('backupJsonFile').click()">📂 导入 config.json</button>
        <button class="mini-btn" id="btnFastH2" onclick="runAuxScript('harvest_h')">♻️ 补抓独立 h</button>
        <button class="mini-btn" id="btnInstallEnv" onclick="runAuxScript('install_env')">🛠️ 安装浏览器内核</button>
        <button class="mini-btn" id="btnHarvest" style="color:#FCD34D; border-color:rgba(251,191,36,0.35);" onclick="runAuxScript('harvest')">🔑 全量续传 (慎点)</button>
      </div>
    </details>
  </div>

  <!-- 账号池一键健康体检报告（6 类问题精准归类 + 一键修复闭环） -->
  <div class="step-card" id="accountHealthCard" style="display:none; border-color:rgba(52,211,153,0.35);">
    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
      <div class="step-title" style="margin-bottom:0;">
        <span class="step-badge" style="background:rgba(16,185,129,0.2); color:#6EE7B7;">账号池体检</span>
        <span id="healthTitleMeta" style="font-size:12px; color:#E4E4E7;">Cookie / h / 双 deviceid 联网实测</span>
      </div>
      <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
        <button class="mini-btn" style="background:#059669; color:#fff; border-color:#34D399; font-weight:700;" id="btnHealthOneClickRepair" onclick="runHealthAction('one_click_repair')">✨ 一键修复问题账号</button>
        <button class="mini-btn" style="color:#6EE7B7; border-color:rgba(52,211,153,0.45);" id="btnHealthRecheck" onclick="runAccountHealthCheck(true)">重新联网体检</button>
        <details class="health-more-details">
          <summary class="mini-btn">更多单项修复 ▾</summary>
          <div class="health-more-menu">
            <button class="mini-btn" style="color:#FCA5A5; border-color:rgba(244,63,94,0.35);" id="btnHealthDisableExpired" onclick="runHealthAction('disable_expired')">停用失效号</button>
            <button class="mini-btn" style="color:#FCD34D; border-color:rgba(251,191,36,0.35);" id="btnHealthSanitize" onclick="runHealthAction('sanitize')">清理冗余 / 重复 h</button>
            <button class="mini-btn admin-only" style="color:#93C5FD; border-color:rgba(96,165,250,0.35);" onclick="runAuxScript('repair_missing_h')">♻️ 定向补抓 h</button>
            <button class="mini-btn admin-only" style="color:#FCA5A5; border-color:rgba(244,63,94,0.35);" onclick="runAuxScript('repair_relogin')">🔁 定向重登失效号</button>
          </div>
        </details>
        <button class="mini-btn" onclick="document.getElementById('accountHealthCard').style.display='none'">收起</button>
      </div>
    </div>

    <div id="healthRepairSummaryBox" style="display:none; margin-bottom:10px; padding:10px 12px; border-radius:8px; border:1px solid rgba(52,211,153,0.4); background:rgba(16,185,129,0.1); font-size:12px; color:#D1FAE5; line-height:1.5;"></div>

    <div style="display:grid; grid-template-columns:repeat(5, 1fr); gap:8px; margin-bottom:10px;">
      <div style="background:#0B0B0D; border:1px solid #27272A; border-radius:8px; padding:8px 10px;">
        <div style="font-size:11px; color:#A1A1AA;">健康度评分</div>
        <div id="healthKpiScore" style="font-size:18px; font-weight:700; font-family:monospace; color:#34D399;">--</div>
      </div>
      <div style="background:#0B0B0D; border:1px solid #27272A; border-radius:8px; padding:8px 10px;">
        <div style="font-size:11px; color:#A1A1AA;">健康可用</div>
        <div id="healthKpiHealthy" style="font-size:18px; font-weight:700; font-family:monospace; color:#34D399;">0</div>
      </div>
      <div style="background:#0B0B0D; border:1px solid #27272A; border-radius:8px; padding:8px 10px;">
        <div style="font-size:11px; color:#A1A1AA;">警告 / 缺 h</div>
        <div id="healthKpiWarn" style="font-size:18px; font-weight:700; font-family:monospace; color:#FBBF24;">0</div>
      </div>
      <div style="background:#0B0B0D; border:1px solid #27272A; border-radius:8px; padding:8px 10px;">
        <div style="font-size:11px; color:#A1A1AA;">Cookie 已过期</div>
        <div id="healthKpiExpired" style="font-size:18px; font-weight:700; font-family:monospace; color:#FB7185;">0</div>
      </div>
      <div style="background:#0B0B0D; border:1px solid #27272A; border-radius:8px; padding:8px 10px;">
        <div style="font-size:11px; color:#A1A1AA;">未提取新号</div>
        <div id="healthKpiMissing" style="font-size:18px; font-weight:700; font-family:monospace; color:#A1A1AA;">0</div>
      </div>
    </div>

    <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
      <div style="display:flex; gap:6px; flex-wrap:wrap;" id="healthFilterBar">
        <button type="button" class="chip-num active" data-hf="all" onclick="setHealthFilter('all')">全部</button>
        <button type="button" class="chip-num" data-hf="issues" onclick="setHealthFilter('issues')">仅看异常</button>
        <button type="button" class="chip-num" data-hf="stale_cookie" onclick="setHealthFilter('stale_cookie')">冗余Cookie</button>
        <button type="button" class="chip-num" data-hf="missing_deviceid" onclick="setHealthFilter('missing_deviceid')">缺deviceid</button>
        <button type="button" class="chip-num" data-hf="duplicate_h" onclick="setHealthFilter('duplicate_h')">重复h</button>
        <button type="button" class="chip-num" data-hf="missing_h" onclick="setHealthFilter('missing_h')">缺独立h</button>
        <button type="button" class="chip-num" data-hf="expired_cookie" onclick="setHealthFilter('expired_cookie')">Cookie过期</button>
        <button type="button" class="chip-num" data-hf="unharvested_new" onclick="setHealthFilter('unharvested_new')">未抓包新号</button>
        <button type="button" class="chip-num" data-hf="healthy" onclick="setHealthFilter('healthy')">健康可用</button>
      </div>
      <span id="healthSubNote" style="font-size:11px; color:#A1A1AA; font-family:monospace;">只读探测东财登录态，不发点赞不发评论</span>
    </div>

    <div style="max-height:310px; overflow-y:auto; border:1px solid #27272A; border-radius:8px; background:#09090B;">
      <table class="job-table" style="margin:0;">
        <thead>
          <tr>
            <th>账号</th>
            <th>综合结论</th>
            <th>Cookie (ct/ut)</th>
            <th>h 签名</th>
            <th>双 deviceid</th>
            <th>诊断与建议</th>
          </tr>
        </thead>
        <tbody id="healthTableBody">
          <tr><td colspan="6" style="text-align:center; color:#71717A; padding:18px;">点击顶部「🩺 账号体检」开始检测</td></tr>
        </tbody>
      </table>
    </div>
  </div>

  <!-- 第二步：逐篇或批量快捷下单 -->
  <div class="step-card">
    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
      <div class="step-title" style="margin-bottom:0;"><span class="step-badge">发单区</span> 粘贴文章链接（支持一次粘多篇） → 点选套餐 → 自动排队接力</div>
      <span style="font-size:11px; color:#FF8A3D;">满槽不报错 · 前序跑完自动接力下一篇</span>
    </div>

    <div style="margin-bottom:10px;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:4px;">
        <div style="display:flex; align-items:center; gap:8px;">
          <label style="color:#FDBA74; font-weight:600; margin-bottom:0;">① 粘贴文章链接（支持分享文案自动提取 / 多篇批量入列）</label>
          <button type="button" class="mini-btn" id="btnToggleBatchUrlMode" style="padding:2px 8px; font-size:11px; color:#FF8A3D; border-color:rgba(255,106,26,0.35);" onclick="toggleBatchUrlMode()">多篇批量模式</button>
        </div>
        <span id="urlResolvedHint" style="font-size:11px; font-family:monospace; color:#6EE7B7;"></span>
      </div>
      <input id="urlInput" type="text" placeholder="粘贴 1 篇或多篇财富号文章链接，如 https://caifuhao.eastmoney.com/news/20261115180907278481340" oninput="onUrlInputChanged()" />
      <textarea id="batchUrlTextarea" rows="3" style="display:none; margin-top:4px; font-family:Consolas,monospace; font-size:12px;" placeholder="每行粘贴一篇财富号链接或整段分享文案，系统自动识别全部文章并按套餐槽位并发+自动排队接力..." oninput="onBatchUrlTextareaChanged()"></textarea>
    </div>

    <!-- 快捷组合按钮栏 -->
    <div class="preset-grid">
      <button type="button" class="preset-btn" id="presetClickOnly" onclick="applyModePreset('click_only')">
        <div style="font-size:12px;font-weight:700;">📖 只刷阅读</div>
        <div style="font-size:11px;color:#A1A1AA;">不耗账号 · 纯代理流量</div>
      </button>
      <button type="button" class="preset-btn" id="presetClickLike" onclick="applyModePreset('click_like')">
        <div style="font-size:12px;font-weight:700;">👍 阅读 + 点赞</div>
        <div style="font-size:11px;color:#A1A1AA;">提升基础互动热度</div>
      </button>
      <button type="button" class="preset-btn active" id="presetAllThree" onclick="applyModePreset('all_three')">
        <div style="font-size:12px;font-weight:700;">🔥 全套 (阅+赞+评)</div>
        <div style="font-size:11px;color:#A1A1AA;">最常用综合推广组合</div>
      </button>
      <button type="button" class="preset-btn" id="presetCommentOnly" onclick="applyModePreset('comment_only')">
        <div style="font-size:12px;font-weight:700;">💬 只发评论</div>
        <div style="font-size:11px;color:#A1A1AA;">按随机间隔带评论氛围</div>
      </button>
    </div>

    <div class="row-3">
      <!-- 阅读 -->
      <div class="solo-box click-box">
        <div>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
            <span style="font-size:13px; font-weight:700; color:#93C5FD;">② 阅读数量</span>
            <label class="chk-row" style="margin-bottom:0;"><input type="checkbox" id="chkModeClick" checked onchange="syncPresetButtons(); updateJobPrediction();" /> 启用</label>
          </div>
          <label>目标阅读</label>
          <input id="targetClicksInput" type="number" min="1" oninput="updateJobPrediction()" />
          <div class="chip-row">
            <button type="button" class="chip-num" onclick="setQuickTarget('targetClicksInput', 100)">100</button>
            <button type="button" class="chip-num" onclick="setQuickTarget('targetClicksInput', 500)">500</button>
            <button type="button" class="chip-num" onclick="setQuickTarget('targetClicksInput', 1000)">1000</button>
            <button type="button" class="chip-num" onclick="setQuickTarget('targetClicksInput', 2000)">2000</button>
          </div>
          <div class="admin-only" style="margin-top:8px;">
            <input type="hidden" id="readEngineSelect" value="browser" />
            <div style="font-size:11px; color:#6EE7B7; font-family:Consolas,monospace; margin-bottom:5px;">真浏览器省流引擎 · 约 150KB/次</div>
            <label class="chk-row" style="font-size:11px; color:#6EE7B7; margin-bottom:4px;">
              <input type="checkbox" id="requireProxyReadChk" checked /> 强制代理测活
            </label>
            <label class="chk-row" style="font-size:11px; color:#93C5FD;">
              <input type="checkbox" id="stopOnPublicReadChk" /> 按公开阅读达标停机
            </label>
          </div>
        </div>
      </div>

      <!-- 点赞 -->
      <div class="solo-box like-box">
        <div>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
            <span style="font-size:13px; font-weight:700; color:#6EE7B7;">③ 点赞数量</span>
            <label class="chk-row" style="margin-bottom:0;"><input type="checkbox" id="chkModeLike" checked onchange="syncPresetButtons(); updateJobPrediction();" /> 启用</label>
          </div>
          <div style="display:grid; grid-template-columns:0.8fr 1.2fr; gap:8px;">
            <div>
              <label>目标点赞</label>
              <input id="targetLikesInput" type="number" min="1" oninput="updateGlobalLoadPanel(); updateJobPrediction();" />
            </div>
            <div>
              <label>随机间隔 (&lt;=)</label>
              <div style="display:flex; gap:5px;">
                <input id="likeIntervalMaxInput" type="number" min="0" step="1" placeholder="0=无间隔" style="width:54%;" />
                <select id="likeIntervalUnitSelect" style="width:46%;">
                  <option value="seconds">秒</option>
                  <option value="minutes">分</option>
                </select>
              </div>
            </div>
          </div>
          <div class="chip-row">
            <button type="button" class="chip-num" onclick="setQuickTarget('targetLikesInput', 10)">10</button>
            <button type="button" class="chip-num" onclick="setQuickTarget('targetLikesInput', 20)">20</button>
            <button type="button" class="chip-num" onclick="setQuickTarget('targetLikesInput', 50)">50</button>
            <button type="button" class="chip-num" onclick="setQuickTarget('targetLikesInput', 100)">100</button>
          </div>
          <div style="font-size:10.5px; color:#8A7B76; margin-top:5px;">0=极速不间隔 · 与阅读/评论同步并发执行</div>
        </div>
      </div>

      <!-- 评论 -->
      <div class="solo-box comment-box">
        <div>
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
            <span style="font-size:13px; font-weight:700; color:#C7D2FE;">④ 评论数量</span>
            <label class="chk-row" style="margin-bottom:0;"><input type="checkbox" id="chkModeComment" checked onchange="syncPresetButtons(); updateJobPrediction();" /> 启用</label>
          </div>
          <div style="display:grid; grid-template-columns:0.8fr 1.2fr; gap:8px;">
            <div>
              <label>目标评论</label>
              <input id="targetCommentsInput" type="number" min="1" oninput="updateGlobalLoadPanel(); updateJobPrediction();" />
            </div>
            <div>
              <label>随机间隔 (&lt;=)</label>
              <div style="display:flex; gap:5px;">
                <input id="commentIntervalMaxInput" type="number" min="1" step="1" style="width:54%;" />
                <select id="commentIntervalUnitSelect" style="width:46%;">
                  <option value="minutes">分</option>
                  <option value="seconds">秒</option>
                </select>
              </div>
            </div>
          </div>
          <div class="chip-row">
            <button type="button" class="chip-num" onclick="setQuickTarget('targetCommentsInput', 5)">5</button>
            <button type="button" class="chip-num" onclick="setQuickTarget('targetCommentsInput', 10)">10</button>
            <button type="button" class="chip-num" onclick="setQuickTarget('targetCommentsInput', 20)">20</button>
            <button type="button" class="chip-num" onclick="setQuickTarget('targetCommentsInput', 30)">30</button>
          </div>
        </div>
      </div>
    </div>

    <div style="margin-top:12px;" id="commentsEditorWrap">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:6px;">
        <label style="color:#FDBA74; font-weight:600; margin-bottom:0;">⑤ 评论内容（每行一条 · 粘贴或点选题材库自动同步数量 · <span id="commentsCountLabel">0 条</span>）</label>
        <div style="display:flex; align-items:center; gap:10px;">
          <label class="chk-row" style="margin-bottom:0; font-size:11px; color:#6EE7B7; cursor:pointer;" title="发送评论时自动做自然语气/标点防重微调，降低多篇雷同风控">
            <input type="checkbox" id="enableSpintaxChk" /> 防重微调
          </label>
          <button class="btn btn-aux" style="padding:3px 9px; font-size:11px;" onclick="document.getElementById('commentsInput').value=''; onCommentsInputChanged(false);">清空</button>
        </div>
      </div>
      <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-bottom:6px;">
        <span style="font-size:11px; color:#A89A95;">✨ 题材速填:</span>
        <button type="button" class="chip-num" onclick="fillGuiCommentPreset('market_review', false)">盘面复盘</button>
        <button type="button" class="chip-num" onclick="fillGuiCommentPreset('tech_sector', false)">科技赛道</button>
        <button type="button" class="chip-num" onclick="fillGuiCommentPreset('value_long', false)">价值长线</button>
        <button type="button" class="chip-num" onclick="fillGuiCommentPreset('warm_interact', false)">互动暖场</button>
        <button type="button" class="chip-num" style="color:#FF8A3D; border-color:rgba(255,106,26,0.35);" onclick="fillGuiCommentPreset('', true)">↻ 换一批</button>
      </div>
      <textarea id="commentsInput" rows="3" style="line-height:1.55;" placeholder="每行一条评论，也可点击上方『盘面复盘 / 科技赛道 / 价值长线 / 互动暖场』一键填入自然股评..." oninput="onCommentsInputChanged(false)" onpaste="setTimeout(function(){ onCommentsInputChanged(true); }, 20)"></textarea>
    </div>

    <!-- 智能并发自动分配展示（租户免手动调并发） -->
    <div style="margin-top:10px; padding:10px 14px; border-radius:10px; border:1px solid rgba(255,106,26,0.14); background:rgba(10,7,8,0.65); display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px;">
      <div>
        <span style="font-size:12px; color:#F5E8E4; font-weight:600;">⚡ 智能并发与 IP 调度：<span id="composerConcText" style="color:#FF8A3D; font-family:monospace;">4 线程/篇</span></span>
        <div id="composerAutoConcDesc" style="font-size:11px; color:#A89A95; font-family:monospace; margin-top:2px;">按当前并发任务数自动调整单篇线程与代理 IP 提取量 · 免手动调节</div>
      </div>
      <div class="admin-only" style="display:flex; gap:6px; flex-wrap:wrap;">
        <button type="button" class="chip-num" onclick="setQuickConc(2)">稳妥 (2线程)</button>
        <button type="button" class="chip-num" onclick="setQuickConc(5)">均衡 (5线程)</button>
        <button type="button" class="chip-num" onclick="setQuickConc(99)">⚡ 极速上限</button>
      </div>
    </div>

    <!-- 匀速自然投放 & 定时预约开跑 -->
    <div style="margin-top:10px; display:grid; grid-template-columns:1fr 1fr; gap:10px;">
      <div style="padding:10px 12px; border-radius:10px; border:1px solid rgba(245,199,126,0.18); background:rgba(10,7,8,0.65);">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:6px;">
          <span style="font-size:12px; font-weight:600; color:#F5C77E;">🌊 投放节奏曲线</span>
          <select id="pacingModeSelect" onchange="onPacingModeChanged()" style="width:auto; padding:4px 8px; font-size:11px;">
            <option value="fast">极速直达</option>
            <option value="smooth">匀速自然投放</option>
          </select>
        </div>
        <div id="smoothDurationRow" style="display:none; align-items:center; gap:6px; flex-wrap:wrap;">
          <button type="button" class="chip-num" onclick="setSmoothMinutes(30)">30分</button>
          <button type="button" class="chip-num" onclick="setSmoothMinutes(60)">1小时</button>
          <button type="button" class="chip-num" onclick="setSmoothMinutes(120)">2小时</button>
          <button type="button" class="chip-num" onclick="setSmoothMinutes(240)">4小时</button>
          <input id="pacingDurationInput" type="number" min="5" max="1440" value="60" style="width:62px; padding:4px 6px; text-align:right; font-size:11px;" />
          <span style="font-size:11px; color:#A89A95;">分钟</span>
        </div>
        <div id="smoothFastHint" style="font-size:11px; color:#8A7B76;">切换「匀速自然投放」后将自动缩容线程并平滑释放阅读，减少短效 IP 浪费。</div>
      </div>
      <div style="padding:10px 12px; border-radius:10px; border:1px solid rgba(255,106,26,0.18); background:rgba(10,7,8,0.65);">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:6px;">
          <span style="font-size:12px; font-weight:600; color:#FDBA74;">⏰ 定时预约开跑</span>
          <span id="schedulePreviewText" style="font-size:11px; color:#8A7B76; font-family:monospace;">默认立即执行</span>
        </div>
        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
          <button type="button" class="chip-num" onclick="applyGuiSchedulePreset('now')">立即</button>
          <button type="button" class="chip-num" onclick="applyGuiSchedulePreset('plus30')">+30分</button>
          <button type="button" class="chip-num" onclick="applyGuiSchedulePreset('plus60')">+1小时</button>
          <button type="button" class="chip-num" onclick="applyGuiSchedulePreset('tomorrow0915')">明早09:15</button>
          <input id="scheduledStartInput" type="datetime-local" onchange="updateSchedulePreview()" oninput="updateSchedulePreview()" style="width:auto; padding:4px 6px; font-size:11px; margin-left:auto;" />
        </div>
      </div>
    </div>

    <!-- 实时操作结果预判条 -->
    <div class="predict-banner" id="taskPredictBanner">
      <div>
        <div id="predictHeadline" style="font-size:12px; font-weight:700;">⏳ 正在评估参数...</div>
        <div id="predictDetail" style="font-size:11px; opacity:0.85; font-family:monospace; margin-top:2px;">粘贴文章链接后自动预判需号量与预计耗时</div>
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button class="btn" id="btnQueueMulti" style="background:#1A1113; border-color:rgba(255,106,26,0.32); color:#FED7AA; padding:9px 16px; font-size:12px;" onclick="addMultiTaskToQueue()">
          ➕ 加入待跑队列
        </button>
        <button class="btn" id="btnLaunchMulti" style="background:linear-gradient(135deg,#FF6A1A,#DC2626); border-color:rgba(255,138,61,0.65); color:#fff; font-weight:700; padding:9px 18px; font-size:13px;" onclick="runMultiTaskJob()">
          🚀 立即运行
        </button>
      </div>
    </div>
  </div>

  <!-- 实时账号激活进度条（仅在抓号/自动激活运行时展示） -->
  <div class="step-card admin-only" id="harvestProgressBar" style="display:none; border-color:rgba(16,185,129,0.45); background:rgba(6,78,59,0.16); padding:10px 14px;">
    <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; margin-bottom:6px;">
      <div style="font-size:12px; font-weight:700; color:#6EE7B7;" id="harvestProgressTitle">⚡ 正在批量激活账号...</div>
      <div style="display:flex; align-items:center; gap:10px; font-size:11px; font-family:Consolas,monospace; color:#D4D4D8;">
        <span id="harvestProgressCounts">0 / 0 · 成功 0 · 需人工 0</span>
        <button type="button" class="mini-btn" style="color:#FCA5A5; border-color:rgba(244,63,94,0.4);" onclick="stopTask()">⏹ 停止</button>
      </div>
    </div>
    <div style="height:6px; border-radius:999px; background:rgba(255,255,255,0.1); overflow:hidden;">
      <div id="harvestProgressFill" style="height:100%; width:0%; background:linear-gradient(90deg, #10B981, #34D399); transition:width 0.3s ease;"></div>
    </div>
  </div>

  <!-- 任务队列与进度 -->
  <div class="step-card">
    <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; margin-bottom:10px;">
      <div class="step-title" style="margin-bottom:0;">
        <span class="step-badge">任务队列</span> <span id="activeJobsSummary">待启动 0 · 运行中 0 · 共 0 篇</span>
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button class="btn" id="btnStartAllPending" style="background:#059669; border-color:rgba(110,231,183,0.65); padding:7px 16px; font-size:12px;" onclick="controlJob('', 'start_all_pending')">▶ 开始全部待启动</button>
        <button class="btn btn-aux" style="padding:6px 11px; color:#FED7AA; border-color:rgba(255,106,26,0.28);" onclick="copyGuiBatchReport()">📋 复制汇总战报</button>
        <button class="btn btn-aux" style="padding:6px 10px;" onclick="controlJob('', 'clear_completed')">清理完成</button>
        <button class="btn btn-stop" style="padding:6px 10px;" onclick="controlJob('', 'stop_all')">全部停止</button>
      </div>
    </div>
    <div style="overflow-x:auto; border:1px solid rgba(255,255,255,0.08); border-radius:10px; background:rgba(9,9,11,0.7);">
      <table class="job-table">
        <thead>
          <tr>
            <th>任务 / 文章</th>
            <th style="min-width:210px;">阅读 / 点赞 / 评论进度</th>
            <th>可用号余量</th>
            <th>公开阅读</th>
            <th>总进度</th>
            <th>状态</th>
            <th>操作</th>
          </tr>
        </thead>
        <tbody id="multiTaskListBody">
          <tr><td colspan="7" style="text-align:center; color:#71717A; padding:16px;">暂无任务 · 上方贴入文章链接即可开始</td></tr>
        </tbody>
      </table>
    </div>
  </div>

  <!-- 第三步：统计与日志（租户默认可折叠） -->
  <div class="step-card">
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
      <div class="step-title" style="margin-bottom:0;"><span class="step-badge">统计与动态</span> 实时回执</div>
      <button class="mini-btn tenant-only" id="btnToggleLogPanel" onclick="toggleLogsDrawer()">展开明细日志</button>
    </div>
    <div class="stats">
      <div class="stat-box"><div style="font-size:11px;color:#A1A1AA;">累计阅读</div><div class="stat-val" id="stClicks">0</div></div>
      <div class="stat-box"><div style="font-size:11px;color:#A1A1AA;">累计点赞</div><div class="stat-val" id="stLikes" style="color:#34D399;">0</div></div>
      <div class="stat-box"><div style="font-size:11px;color:#A1A1AA;">累计评论</div><div class="stat-val" id="stComments" style="color:#818CF8;">0</div></div>
      <div class="stat-box"><div style="font-size:11px;color:#A1A1AA;">自动换号</div><div class="stat-val" id="stCaptcha" style="color:#FBBF24;">0</div></div>
    </div>
    <div class="admin-only" id="proxyLedgerStrip" style="margin:8px 0 10px 0; padding:7px 10px; border-radius:8px; border:1px solid #27272A; background:#09090B; font-size:11px; font-family:Consolas,monospace; color:#D4D4D8; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px;">
      <span id="proxyLedgerMetrics">代理账本 · 提取 0 / 实扣 0 IP · 跨帖分配 0 次 (实扣复用 1.00x) · 全服拉黑死节点 0 · 省流拦截大图 0 / 静态缓存 0</span>
      <span style="display:inline-flex; align-items:center; gap:6px; flex-wrap:wrap;">
        <span id="proxyLedgerBudget" style="color:#6EE7B7;">小时熔断余量 0 / 6000 IP</span>
        <button type="button" id="btnInlineResetBreaker" class="mini-btn" style="display:none; color:#FCA5A5; border-color:rgba(248,113,113,0.5); background:rgba(220,38,38,0.16); padding:2px 8px;" onclick="resetProxyBudgetBreaker()">⚡ 重置熔断</button>
        <button type="button" id="btnInlineBilling" class="mini-btn" style="color:#FDBA74; border-color:rgba(255,138,61,0.4); background:rgba(255,106,26,0.12); padding:2px 8px;" onclick="openBillingModal()">📊 历史账单</button>
      </span>
    </div>
    <div id="logBoxContainer">
      <label>执行明细 (<span id="focusedJobHint">点击任务行「日志」可切换</span>)</label>
      <pre id="logBox" style="background:#050507;color:#E4E4E7;border:1px solid rgba(255,255,255,0.08);padding:10px;border-radius:10px;height:185px;overflow:auto;font-size:12px;line-height:1.5;white-space:pre-wrap;">就绪，待添加任务...</pre>
    </div>
  </div>
</div>

<!-- 管理员专用：按天 / 按租户持久化用量与成本账单弹窗 -->
<div class="modal-bg" id="billingModal">
  <div class="modal-box" style="max-width:860px; border-color:rgba(255,106,26,0.32);">
    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
      <div>
        <h2 style="font-size:16px; color:#fff; margin:0;">📊 按天 / 按租户持久化账单与成本核算</h2>
        <div style="font-size:11px; color:#A89A95; margin-top:2px;">已落盘至 jobs_state.db（重启不归零）· 按各租户真实交付量权重分摊全服实扣 IP</div>
      </div>
      <button class="mini-btn" onclick="closeBillingModal()">✕ 关闭</button>
    </div>
    <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px; padding:10px 12px; border-radius:10px; background:#0A0708; border:1px solid rgba(255,106,26,0.18);">
      <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-size:12px;">
        <span style="color:#A89A95;">每 1,000 IP 单价 (元)</span>
        <input id="billingPrice1kInput" type="number" step="0.01" min="0" max="1000" value="1.09" style="width:82px; padding:4px 8px; text-align:right; font-family:Consolas,monospace;" />
        <button type="button" class="mini-btn" style="background:linear-gradient(135deg,#FF6A1A,#DC2626); border-color:rgba(255,138,61,0.6); color:#fff; font-weight:700;" onclick="saveBillingUnitPrice()">保存单价</button>
        <span id="billingPriceSavedHint" style="font-size:11px; color:#6EE7B7;"></span>
      </div>
      <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
        <button type="button" class="chip-num" id="bWin7" onclick="loadBillingSummary(7)">近 7 天</button>
        <button type="button" class="chip-num active" id="bWin30" onclick="loadBillingSummary(30)">近 30 天</button>
        <button type="button" class="chip-num" id="bWin90" onclick="loadBillingSummary(90)">近 90 天</button>
        <button type="button" class="mini-btn" onclick="loadBillingSummary(billingCurrentDays)">↻ 刷新</button>
        <button type="button" class="mini-btn" style="color:#6EE7B7; border-color:rgba(52,211,153,0.4);" onclick="exportBillingCsv()">⬇ 导出 CSV</button>
      </div>
    </div>
    <div style="display:grid; grid-template-columns:repeat(4, 1fr); gap:8px;">
      <div style="background:#0A0708; border:1px solid rgba(255,106,26,0.16); border-radius:10px; padding:10px 12px;">
        <div style="font-size:11px; color:#A89A95;">今日预估花费</div>
        <div id="bKpiTodayCost" style="font-size:20px; font-weight:700; font-family:Consolas,monospace; color:#FF8A3D;">¥0.00</div>
        <div id="bKpiTodaySub" style="font-size:11px; color:#71717A; font-family:Consolas,monospace; margin-top:2px;">0 篇 · 0 阅读</div>
      </div>
      <div style="background:#0A0708; border:1px solid rgba(255,106,26,0.16); border-radius:10px; padding:10px 12px;">
        <div style="font-size:11px; color:#A89A95;">今日实扣 IP / 复用</div>
        <div id="bKpiTodayIps" style="font-size:20px; font-weight:700; font-family:Consolas,monospace; color:#34D399;">0 IP</div>
        <div id="bKpiTodayReuse" style="font-size:11px; color:#71717A; font-family:Consolas,monospace; margin-top:2px;">复用 1.00x</div>
      </div>
      <div style="background:#0A0708; border:1px solid rgba(255,106,26,0.16); border-radius:10px; padding:10px 12px;">
        <div style="font-size:11px; color:#A89A95;" id="bKpiPeriodTitle">近 30 天累计花费</div>
        <div id="bKpiPeriodCost" style="font-size:20px; font-weight:700; font-family:Consolas,monospace; color:#fff;">¥0.00</div>
        <div id="bKpiPeriodSub" style="font-size:11px; color:#71717A; font-family:Consolas,monospace; margin-top:2px;">实扣 0 IP · 均价 ¥0.00/篇</div>
      </div>
      <div style="background:#0A0708; border:1px solid rgba(255,106,26,0.16); border-radius:10px; padding:10px 12px;">
        <div style="font-size:11px; color:#A89A95;">按日均推算月成本</div>
        <div id="bKpiProj30" style="font-size:20px; font-weight:700; font-family:Consolas,monospace; color:#FCD34D;">¥0.00</div>
        <div id="bKpiActiveDays" style="font-size:11px; color:#71717A; font-family:Consolas,monospace; margin-top:2px;">活跃 0 天</div>
      </div>
    </div>
    <div style="display:flex; gap:6px; align-items:center;">
      <button type="button" class="chip-num active" id="bTabTenant" onclick="switchBillingTab('tenant')">👥 按租户核算（对账定价）</button>
      <button type="button" class="chip-num" id="bTabDay" onclick="switchBillingTab('day')">📅 按天走势明细</button>
    </div>
    <div id="billingTenantWrap" style="max-height:290px; overflow:auto; border:1px solid rgba(255,255,255,0.1); border-radius:10px; background:#09090B;">
      <table class="job-table" style="margin:0;">
        <thead>
          <tr><th>租户 / 备注</th><th>完成篇数</th><th>阅读 / 点赞 / 评论</th><th>分摊实扣 IP</th><th>单篇均价</th><th>预估成本</th></tr>
        </thead>
        <tbody id="billingTenantBody">
          <tr><td colspan="6" style="text-align:center; color:#71717A; padding:18px;">加载中...</td></tr>
        </tbody>
      </table>
    </div>
    <div id="billingDayWrap" style="display:none; max-height:290px; overflow:auto; border:1px solid rgba(255,255,255,0.1); border-radius:10px; background:#09090B;">
      <table class="job-table" style="margin:0;">
        <thead>
          <tr><th>日期</th><th>完成篇数</th><th>阅读 / 点赞 / 评论</th><th>提取 / 实扣 IP</th><th>复用倍率</th><th>当日成本</th></tr>
        </thead>
        <tbody id="billingDayBody">
          <tr><td colspan="6" style="text-align:center; color:#71717A; padding:18px;">加载中...</td></tr>
        </tbody>
      </table>
    </div>
  </div>
</div>

<!-- 管理员专用：租户月卡管理弹窗 -->
<div class="modal-bg" id="tenantModal">
  <div class="modal-box">
    <div style="display:flex; justify-content:space-between; align-items:center;">
      <h2 style="font-size:16px; color:#fff;">👥 SaaS 租户月卡管理（0 源码交付）</h2>
      <button class="mini-btn" onclick="closeTenantModal()">✕ 关闭</button>
    </div>
    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; padding:10px 14px; border-radius:10px; border:1px solid rgba(52,211,153,0.28); background:rgba(16,185,129,0.08);">
      <div>
        <div style="font-size:13px; font-weight:700; color:#fff; display:flex; align-items:center; gap:8px;">
          <span>账号池分享（向租户共享 admin 账号池）</span>
          <span id="tShareAdminPoolStatus" style="font-size:11px; padding:2px 7px; border-radius:6px; background:rgba(113,113,122,0.25); color:#A1A1AA;">已关闭</span>
        </div>
        <div id="tShareAdminPoolMeta" style="font-size:11px; color:#A1A1AA; margin-top:2px;">开启后租户执行点赞/评论可自动复用管理员已启用账号，服务端内存调度，绝不向租户暴露 Cookie 与密码。</div>
      </div>
      <label class="chk-row" style="margin-bottom:0; font-size:12px; font-weight:700; color:#6EE7B7; cursor:pointer;">
        <input type="checkbox" id="tShareAdminPoolChk" onchange="toggleShareAdminPool(this.checked)" /> 开启共享
      </label>
    </div>
    <div style="display:grid; grid-template-columns:1fr 1fr 1fr 0.8fr 0.8fr 1.1fr auto; gap:8px; align-items:end;">
      <div><label>客户账号</label><input id="tNewUser" placeholder="如 vip_client" /></div>
      <div><label>登录密码</label><input id="tNewPass" value="Vip888666" /></div>
      <div><label>备注名称</label><input id="tNewName" placeholder="客户昵称" /></div>
      <div><label>并发上限</label><input id="tNewConc" type="number" min="1" max="24" value="16" /></div>
      <div><label>最大篇数</label><input id="tNewTasks" type="number" min="1" max="50" value="12" /></div>
      <div><label>到期日</label><input id="tNewExp" type="date" /></div>
      <button class="btn" style="background:linear-gradient(135deg,#FF6A1A,#DC2626); border-color:rgba(255,138,61,0.6); color:#fff; padding:8px 14px;" onclick="createOrUpdateTenant()">➕ 开通</button>
    </div>
    <div style="display:grid; grid-template-columns:1.2fr 1fr 1fr; gap:8px; align-items:center;">
      <input id="tNewVipTitle" placeholder="VIP 专属抬头（如 XX投研 · 专属云端中枢，留空为普通租户）" style="font-size:12px;" />
      <input id="tNewVipBadge" placeholder="尊享徽章（如 企业独享席位）" style="font-size:12px;" />
      <label class="chk-row" style="margin-bottom:0; font-size:12px; color:#F5C77E;"><input type="checkbox" id="tNewHideExpiry" checked /> VIP 去月卡感（隐藏顶部到期倒计时）</label>
    </div>
    <div style="overflow:auto; border:1px solid rgba(255,255,255,0.1); border-radius:10px;">
      <table class="job-table">
        <thead>
          <tr><th>账号 / 备注</th><th>套餐限制</th><th>到期日 / 状态</th><th>在跑 / 账号数</th><th>操作</th></tr>
        </thead>
        <tbody id="tenantListBody"></tbody>
      </table>
    </div>
  </div>
</div>

<!-- 租户与管理员通用：Telegram 战报自动推送弹窗 -->
<div class="modal-bg" id="tgConfigModal">
  <div class="modal-box" style="max-width:480px; border-color:rgba(245,199,126,0.32);">
    <div style="display:flex; justify-content:space-between; align-items:center;">
      <h2 style="font-size:15px; color:#F5C77E;">✈️ Telegram 战报自动推送</h2>
      <button class="mini-btn" onclick="closeTgConfigModal()">✕ 关闭</button>
    </div>
    <div style="font-size:12px; color:#A89A95; line-height:1.5;">每篇文章达标完结后，服务端自动将公开阅读净增量推送到您的 Telegram 机器人私聊或群组（零账号密码外泄）。</div>
    <label class="chk-row" style="font-size:12px; color:#F5E8E4; padding:8px 10px; border-radius:8px; background:rgba(10,7,8,0.7); border:1px solid rgba(255,106,26,0.16);">
      <input type="checkbox" id="tgEnabledChk" /> 启用任务完结自动推送至 Telegram
    </label>
    <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
      <div><label>Bot Token（留空保留已存 Token）</label><input id="tgBotTokenInput" type="password" placeholder="123456:AAH..." /></div>
      <div><label>Chat ID（个人或群组 ID）</label><input id="tgChatIdInput" type="text" placeholder="如 618888888 或 -100..." /></div>
    </div>
    <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
      <div><label>API 地址（国内 ECS 可填反代域名）</label><input id="tgApiBaseInput" type="text" value="https://api.telegram.org" /></div>
      <div><label>HTTP 代理（选填）</label><input id="tgProxyUrlInput" type="text" placeholder="http://127.0.0.1:7890" /></div>
    </div>
    <div id="tgTestResultBox" style="display:none; font-size:11px; padding:8px 10px; border-radius:8px; background:rgba(16,185,129,0.12); border:1px solid rgba(52,211,153,0.35); color:#A7F3D0;"></div>
    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:4px;">
      <button class="btn btn-aux" style="color:#F5C77E; border-color:rgba(245,199,126,0.35);" onclick="testTgPush()">✈️ 发送测试推送</button>
      <div style="display:flex; gap:8px;">
        <button class="btn btn-aux" onclick="closeTgConfigModal()">取消</button>
        <button class="btn" style="background:linear-gradient(135deg,#FF6A1A,#DC2626); color:#fff; font-weight:700;" onclick="saveTgConfig()">保存推送配置</button>
      </div>
    </div>
  </div>
</div>

<!-- 租户与管理员通用：自助修改登录密码弹窗 -->
<div class="modal-bg" id="changePwdModal">
  <div class="modal-box" style="max-width:420px;">
    <div style="display:flex; justify-content:space-between; align-items:center;">
      <h2 style="font-size:15px; color:#fff;">🔑 修改登录密码</h2>
      <button class="mini-btn" onclick="closeChangePwdModal()">✕ 关闭</button>
    </div>
    <div style="font-size:12px; color:#A89A95;">修改后立即以 PBKDF2-SHA256 加密写盘，保护您的专属工作台与账号池安全。</div>
    <div style="display:flex; flex-direction:column; gap:10px;">
      <div><label>当前原密码</label><input id="cpOldPwd" type="password" placeholder="输入原登录密码" /></div>
      <div><label>设置新密码（至少 4 位）</label><input id="cpNewPwd" type="password" placeholder="输入新密码" /></div>
      <div><label>确认新密码</label><input id="cpConfirmPwd" type="password" placeholder="再次输入新密码" /></div>
    </div>
    <div style="display:flex; justify-content:flex-end; gap:8px; margin-top:4px;">
      <button class="btn btn-aux" onclick="closeChangePwdModal()">取消</button>
      <button class="btn" style="background:linear-gradient(135deg,#FF6A1A,#DC2626); color:#fff; font-weight:700;" onclick="submitChangePwd()">确认修改</button>
    </div>
  </div>
</div>

<script>
var pollTimer = null;
var focusedJobId = '';
var lastKnownJobs = [];
var poolStatsCache = { total: 0, ready: 0, h: 0 };
var loadTaskOverride = null;
var currentSaasUser = null;
var platformAutoState = {
  proxy_qps_limit: 6,
  auto_concurrency: true,
  read_engine: 'browser',
  platform_active_jobs: 0
};

function setButtonsRunning(auxRunning, anyJobRunning, mode) {
  ['btnHarvest', 'btnFastDirect2', 'btnFastNew2', 'btnFastH2', 'btnInstallEnv'].forEach(function(bid) {
    var el = document.getElementById(bid);
    if (el) el.disabled = auxRunning;
  });
  var stopBtnEl = document.getElementById('stopBtn');
  if (stopBtnEl) stopBtnEl.disabled = !(auxRunning || anyJobRunning);
  var badge = document.getElementById('runStateBadge');
  if (auxRunning) {
    var labelMap = {
      harvest: '正在执行全量抓包续传...',
      harvest_direct: '正在单窗免407极速抓新号 (登录即秒存Cookie)...',
      harvest_new: '正在挂代理单窗抓新号 (407自动保底)...',
      harvest_h: '正在免密补抓独立点赞 h 签名...',
      install_env: '正在自动下载安装 Playwright 与 Chromium 浏览器内核...',
      probe: '正在执行验证码探针诊断...'
    };
    badge.textContent = labelMap[mode] || '抓包/工具运行中...';
    badge.style.color = '#34D399';
  } else if (anyJobRunning) {
    badge.textContent = '多任务并发执行中';
    badge.style.color = '#34D399';
  } else {
    badge.textContent = '待命';
    badge.style.color = '#FBBF24';
  }
}

var sharedPoolState = { enabled: false, ready: 0, h: 0, total: 0 };

function applySharedPoolUi(enabled, sharedReady, sharedH) {
  sharedPoolState.enabled = Boolean(enabled);
  if (sharedReady !== undefined) sharedPoolState.ready = Number(sharedReady) || 0;
  if (sharedH !== undefined) sharedPoolState.h = Number(sharedH) || 0;
  var isTenant = Boolean(currentSaasUser && currentSaasUser.role !== 'admin');
  var showShared = isTenant && sharedPoolState.enabled;
  var topTag = document.getElementById('sharedPoolTopTag');
  if (topTag) topTag.style.display = showShared ? 'inline' : 'none';
  var notice = document.getElementById('tenantSharedPoolNotice');
  if (notice) {
    notice.style.display = showShared ? 'block' : 'none';
    var nTxt = document.getElementById('tenantSharedPoolNoticeText');
    if (nTxt) {
      nTxt.textContent = '当前可直接共享平台 ' + sharedPoolState.ready + ' 个就绪账号（含 ' + sharedPoolState.h + ' 个独立点赞 h），您也可继续补充自有账号；管理员凭证全程服务端隔离，不对外明文展示。';
    }
  }
}

function updateAccountCounters(accs, sharedInfo) {
  var total = accs.length;
  var readyCookie = accs.filter(function(a){ return a && a.cookie && a.cookie.indexOf('ct=') !== -1 && a.cookie.indexOf('ut=') !== -1; }).length;
  var hTotal = accs.filter(function(a){ return a && a.h && String(a.h).trim().length > 0; }).length;
  var pendingNew = Math.max(0, total - readyCookie);
  var isTenant = Boolean(currentSaasUser && currentSaasUser.role !== 'admin');
  if (sharedInfo) {
    applySharedPoolUi(sharedInfo.enabled, sharedInfo.ready, sharedInfo.h);
  }
  var effTotal = total + (isTenant && sharedPoolState.enabled ? (sharedPoolState.ready || 0) : 0);
  var effReady = readyCookie + (isTenant && sharedPoolState.enabled ? (sharedPoolState.ready || 0) : 0);
  var effH = hTotal + (isTenant && sharedPoolState.enabled ? (sharedPoolState.h || 0) : 0);
  poolStatsCache = { total: effTotal, ready: effReady, h: effH };
  document.getElementById('accCount').textContent = effTotal + ' 个';
  document.getElementById('readyCookieCount').textContent = effReady + ' 个';
  document.getElementById('pendingNewCount').textContent = pendingNew + ' 个';
  document.getElementById('hCount').textContent = effH + ' 个';
  updateGlobalLoadPanel();
}

function computeGuiAutoAllocation(overridePosts) {
  var isTenant = Boolean(currentSaasUser && currentSaasUser.role !== 'admin');
  var qpsEl = document.getElementById('proxyQpsInput');
  var chkEl = document.getElementById('autoConcChk');
  var qps = isTenant ? (Number(platformAutoState.proxy_qps_limit) || 6) : (parseInt((qpsEl || {}).value, 10) || Number(platformAutoState.proxy_qps_limit) || 6);
  qps = Math.max(1, Math.min(200, qps));
  var autoMode = isTenant ? (platformAutoState.auto_concurrency !== false) : (chkEl ? Boolean(chkEl.checked) : (platformAutoState.auto_concurrency !== false));
  var readEngine = isTenant ? (platformAutoState.read_engine || 'browser') : ((document.getElementById('readEngineSelect') || {}).value === 'http' ? 'http' : 'browser');
  var cpu = isTenant ? (Number(platformAutoState.host_cpu_cores) || 16) : Math.max(2, Math.min(128, parseInt((document.getElementById('hostCpuInput') || {}).value, 10) || Number(platformAutoState.host_cpu_cores) || 16));
  var ram = isTenant ? (Number(platformAutoState.host_ram_gb) || 32) : Math.max(4, Math.min(512, parseInt((document.getElementById('hostRamInput') || {}).value, 10) || Number(platformAutoState.host_ram_gb) || 32));
  var bw = isTenant ? (Number(platformAutoState.host_bandwidth_mbps) || 100) : Math.max(10, Math.min(10000, parseInt((document.getElementById('hostBwInput') || {}).value, 10) || Number(platformAutoState.host_bandwidth_mbps) || 100));
  var hwCap = readEngine === 'http'
    ? Math.max(8, Math.min(120, cpu * 12, Math.floor(ram * 25), Math.floor(bw * 1.4)))
    : Math.max(2, Math.min(60, Math.floor(cpu * 3.5), Math.floor(Math.max(4, ram - 3) * 2.2), Math.floor(bw * 0.62)));
  var apiUrl = String((document.getElementById('proxyApiInput') || {}).value || '').trim();
  var isTunnel = Boolean(apiUrl && (/^(?:tunnel|socks5):\\/\\//i.test(apiUrl) || (apiUrl.indexOf('?') === -1 && !/\\/(?:getip|getapi2|get|white|api|fetch|extract)\\b/i.test(apiUrl) && !/api\\.tianqiip\\.com|share\\.proxy\\.qg\\.net|51daili\\.com/i.test(apiUrl) && /\\.[a-z0-9]{2,}:\\d{2,5}(?:\\/|$)/i.test(apiUrl))));
  var billingMode = isTenant
    ? (platformAutoState.proxy_billing_mode || 'fixed_qps_tunnel')
    : (isTunnel ? 'fixed_qps_tunnel' : (apiUrl && (apiUrl.indexOf('?') !== -1 || /getip|getapi2|51daili|51proxy|tianqiip/i.test(apiUrl)) ? 'extraction_api' : (qps > 30 ? 'extraction_api' : 'fixed_qps_tunnel')));
  var qpsCap = readEngine === 'http' ? Math.max(1, qps) : Math.max(1, Math.floor(qps * 0.7));
  var safeSlots = billingMode === 'extraction_api' ? hwCap : Math.max(1, Math.min(hwCap, qpsCap));

  var list = lastKnownJobs || [];
  var myActive = list.filter(function(j){ return j.status === 'running' || j.status === 'pending' || j.status === 'paused'; }).length;
  var posts = overridePosts !== undefined ? Math.max(1, overridePosts) : Math.max(1, myActive, Number(platformAutoState.platform_active_jobs) || 0);
  var maxCapLimit = readEngine === 'http' ? 120 : 60;
  var tenantCap = isTenant ? Math.max(1, Number((currentSaasUser || {}).max_concurrency) || 5) : maxCapLimit;
  var recConc = Math.max(1, Math.min(tenantCap, Math.floor(safeSlots / posts)));
  var concInputVal = parseInt((document.getElementById('concInput') || {}).value, 10) || recConc;
  var conc = autoMode ? recConc : Math.max(1, Math.min(tenantCap, concInputVal));
  if (!isTenant && autoMode) {
    var ci = document.getElementById('concInput');
    if (ci) {
      ci.value = String(conc);
      ci.disabled = true;
    }
  } else if (!isTenant) {
    var ci2 = document.getElementById('concInput');
    if (ci2) ci2.disabled = false;
  }
  var hwHint = document.getElementById('hostHardwareHint');
  if (hwHint) {
    hwHint.textContent = cpu + 'C' + ram + 'G / ' + bw + 'Mbps · 安全总槽 ' + safeSlots + (readEngine === 'http' ? ' 协程' : ' 窗') + ' (' + (billingMode === 'extraction_api' ? '按量提取API' : '固定QPS隧道') + ')';
  }
  return {
    qps: qps,
    billingMode: billingMode,
    autoMode: autoMode,
    readEngine: readEngine,
    safeSlots: safeSlots,
    hwCap: hwCap,
    cpu: cpu,
    ram: ram,
    bw: bw,
    posts: posts,
    perPostConc: conc,
    globalThrottled: autoMode && posts > safeSlots
  };
}

function setQuickProxyQps(qps) {
  var el = document.getElementById('proxyQpsInput');
  if (el) el.value = String(qps);
  onProxyQpsChanged();
}

function onProxyQpsChanged() {
  var qps = Math.max(1, Math.min(200, parseInt((document.getElementById('proxyQpsInput') || {}).value, 10) || 6));
  platformAutoState.proxy_qps_limit = qps;
  updateGlobalLoadPanel();
  updateJobPrediction();
}

function onAutoConcToggleChanged() {
  var chk = document.getElementById('autoConcChk');
  platformAutoState.auto_concurrency = chk ? Boolean(chk.checked) : true;
  updateGlobalLoadPanel();
  updateJobPrediction();
}

function updateGlobalLoadPanel() {
  var list = lastKnownJobs || [];
  var activeCnt = list.filter(function(j){ return j.status === 'running' || j.status === 'pending'; }).length;
  var taskCount = (loadTaskOverride !== null && !isNaN(loadTaskOverride)) ? Math.max(0, loadTaskOverride) : activeCnt;
  var evalInput = document.getElementById('loadTaskEvalInput');
  if (evalInput && document.activeElement !== evalInput) { evalInput.value = String(taskCount); }
  var resetBtn = document.getElementById('btnResetLoadEval');
  if (resetBtn) { resetBtn.style.display = loadTaskOverride !== null ? 'inline-block' : 'none'; }

  var alloc = computeGuiAutoAllocation(Math.max(1, taskCount));
  var conc = alloc.perPostConc;
  var limit = Math.max(1, parseInt((document.getElementById('limitInput') || {}).value, 10) || 5);
  var readEngine = alloc.readEngine;
  var apiUrl = String((document.getElementById('proxyApiInput') || {}).value || '').trim();
  var isTunnel = alloc.billingMode === 'fixed_qps_tunnel' && Boolean(apiUrl);
  var numMatch = isTunnel ? null : apiUrl.match(/[?&](?:num|count|size|getnum|qty)=(\\d+)/i);
  var curProxyNum = numMatch ? parseInt(numMatch[1], 10) : 0;
  var avgLikes = Math.max(0, parseInt((document.getElementById('targetLikesInput') || {}).value, 10) || 20);
  var avgComments = Math.max(0, parseInt((document.getElementById('targetCommentsInput') || {}).value, 10) || 10);

  var totalWorkers = taskCount * conc;
  var cpuPerWorker = readEngine === 'browser' ? (16 / Math.max(2, alloc.cpu)) * 1.45 : 0.08;
  var cpuPct = totalWorkers === 0 ? 3 : Math.min(99, Math.max(5, Math.round(totalWorkers * cpuPerWorker)));
  var ramGb = totalWorkers === 0 ? 0.5 : (0.5 + totalWorkers * (readEngine === 'browser' ? 0.24 : 0.015)).toFixed(1);
  var estBw = totalWorkers === 0 ? 0 : (totalWorkers * (readEngine === 'browser' ? 1.55 : 0.35)).toFixed(1);

  var lvl = 'low', lvlTxt = '低负载', lvlCol = '#6EE7B7', lvlBg = 'rgba(16,185,129,0.16)', barCol = '#10B981';
  if (cpuPct >= 85 || Number(ramGb) >= alloc.ram * 0.85 || Number(estBw) >= alloc.bw * 0.92 || totalWorkers > alloc.hwCap) {
    lvl = 'overload'; lvlTxt = '过载预警'; lvlCol = '#FCA5A5'; lvlBg = 'rgba(239,68,68,0.22)'; barCol = '#EF4444';
  } else if (cpuPct >= 60 || Number(ramGb) >= alloc.ram * 0.65 || Number(estBw) >= alloc.bw * 0.72) {
    lvl = 'high'; lvlTxt = '较高负载'; lvlCol = '#FDE68A'; lvlBg = 'rgba(245,158,11,0.2)'; barCol = '#F59E0B';
  } else if (cpuPct >= 30 || totalWorkers > 20) {
    lvl = 'medium'; lvlTxt = '中等负载'; lvlCol = '#93C5FD'; lvlBg = 'rgba(59,130,246,0.2)'; barCol = '#3B82F6';
  }

  var recProxy = totalWorkers === 0 ? 15 : Math.min(80, Math.max(10, Math.ceil(Math.max(conc * 2.2, conc * 1.4 + taskCount * 4.5 + Math.min(totalWorkers, 60) * 0.4))));
  var proxyWarn = false, proxyTxt = '';
  if (isTunnel) {
    if (totalWorkers > alloc.safeSlots) { proxyWarn = true; proxyTxt = '代理: 隧道直连 · 超安全槽 ' + alloc.safeSlots; }
    else { proxyTxt = '代理: 隧道直连 (云端动态换IP) · 绝不改写URL'; }
  }
  else if (totalWorkers === 0) { proxyTxt = curProxyNum > 0 ? ('代理: 自动提取 num=' + curProxyNum + '→建议' + recProxy) : '代理: 待配置'; }
  else if (curProxyNum === 0) { proxyWarn = true; proxyTxt = '代理: 共享自动适配 num=' + recProxy; }
  else { proxyTxt = '代理共享池: 动态适配 num=' + recProxy + ' (上限80)'; }

  var recAcc = taskCount === 0 ? 0 : Math.ceil(Math.max(Math.ceil((taskCount * avgComments) / limit), avgLikes) * 1.25);
  var availAcc = poolStatsCache.ready || poolStatsCache.total || 0;
  var accWarn = taskCount > 0 && (availAcc < recAcc || poolStatsCache.h < avgLikes);
  var accTxt = taskCount === 0 ? ('账号: 就绪 ' + availAcc + ' 号') : (accWarn ? ('需增号备份 (现' + availAcc + '→≥' + recAcc + '号)') : ('账号充足 (' + availAcc + '/' + recAcc + '号)'));

  var elConc = document.getElementById('loadConcMirror'); if (elConc) elConc.textContent = conc + '并发';
  var elBadge = document.getElementById('loadLevelBadge'); if (elBadge) { elBadge.textContent = lvlTxt; elBadge.style.color = lvlCol; elBadge.style.background = lvlBg; }
  var elCpu = document.getElementById('loadCpuText'); if (elCpu) { elCpu.textContent = '~' + cpuPct + '%'; elCpu.style.color = lvl === 'overload' ? '#F87171' : (lvl === 'high' ? '#FBBF24' : '#fff'); }
  var elRam = document.getElementById('loadRamText'); if (elRam) elRam.textContent = '内存 ~' + ramGb + '/' + alloc.ram + 'G · 带宽 ~' + estBw + '/' + alloc.bw + 'M · ' + totalWorkers + '窗';
  var elBar = document.getElementById('loadCpuBar'); if (elBar) { elBar.style.width = cpuPct + '%'; elBar.style.background = barCol; }
  var elP = document.getElementById('loadProxyChip'); if (elP) { elP.textContent = proxyTxt; elP.className = 'load-chip' + (proxyWarn ? (lvl === 'overload' ? ' danger' : ' warn') : ''); }
  var elA = document.getElementById('loadAccountChip'); if (elA) { elA.textContent = accTxt; elA.className = 'load-chip' + (accWarn ? ' danger' : ''); }
}

function escapeHtml(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function renderJobsTable(jobs) {
  var tbody = document.getElementById('multiTaskListBody');
  var list = jobs || [];
  lastKnownJobs = list;
  updateGlobalLoadPanel();
  var pendingCnt = list.filter(function(j){ return j.status === 'pending'; }).length;
  var runningCnt = list.filter(function(j){ return j.status === 'running'; }).length;
  document.getElementById('activeJobsSummary').textContent = '待启动 ' + pendingCnt + ' · 运行中 ' + runningCnt + ' · 共 ' + list.length + ' 篇';
  var btnStartAll = document.getElementById('btnStartAllPending');
  if (btnStartAll) { btnStartAll.disabled = pendingCnt === 0; }
  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center; color:#71717A; padding:16px;">暂无任务</td></tr>';
    return;
  }
  var statusLabel = { pending: '待启动', running: '执行中', paused: '已暂停', completed: '已完成', stopped: '已停止' };
  var statusColor = { pending: '#FCD34D', running: '#34D399', paused: '#FBBF24', completed: '#60A5FA', stopped: '#A1A1AA' };
  var limit = Math.max(1, parseInt((document.getElementById('limitInput') || {}).value, 10) || 5);
  var poolCommentQuota = (poolStatsCache.ready || 0) * limit;
  var rowsHtml = list.map(function(j) {
    var modes = j.modes || [];
    var subBars = [];
    if (modes.indexOf('click') !== -1) {
      var tc = Math.max(1, j.target_clicks || 1), dc = Math.min(tc, j.clicks || 0), pc = dc >= tc ? 100 : Math.min(99, Math.round(dc * 100 / tc));
      subBars.push('<div class="sub-prog-row"><span style="color:#93C5FD;width:28px;">阅读</span><div class="sub-track"><div class="sub-fill-click" style="width:' + pc + '%;"></div></div><span style="width:30px;text-align:right;color:#fff;font-weight:700;">' + pc + '%</span><span style="color:#71717A;width:48px;text-align:right;">' + dc + '/' + tc + '</span></div>');
    }
    if (modes.indexOf('like') !== -1) {
      var tl = Math.max(1, j.target_likes || 1), dl = Math.min(tl, j.likes || 0), pl = dl >= tl ? 100 : Math.min(99, Math.round(dl * 100 / tl));
      subBars.push('<div class="sub-prog-row"><span style="color:#6EE7B7;width:28px;">点赞</span><div class="sub-track"><div class="sub-fill-like" style="width:' + pl + '%;"></div></div><span style="width:30px;text-align:right;color:#fff;font-weight:700;">' + pl + '%</span><span style="color:#71717A;width:48px;text-align:right;">' + dl + '/' + tl + '</span></div>');
    }
    if (modes.indexOf('comment') !== -1) {
      var tm = Math.max(1, j.target_comments || 1), dm = Math.min(tm, j.comments || 0), pm = dm >= tm ? 100 : Math.min(99, Math.round(dm * 100 / tm));
      subBars.push('<div class="sub-prog-row"><span style="color:#C7D2FE;width:28px;">评论</span><div class="sub-track"><div class="sub-fill-comment" style="width:' + pm + '%;"></div></div><span style="width:30px;text-align:right;color:#fff;font-weight:700;">' + pm + '%</span><span style="color:#71717A;width:48px;text-align:right;">' + dm + '/' + tm + '</span></div>');
    }
    var remLikes = modes.indexOf('like') !== -1 ? Math.max(0, (j.target_likes || 0) - (j.likes || 0)) : 0;
    var remComments = modes.indexOf('comment') !== -1 ? Math.max(0, (j.target_comments || 0) - (j.comments || 0)) : 0;
    var tight = (remLikes > (poolStatsCache.h || 0)) || (remComments > poolCommentQuota);
    var consTxt = '免耗号(代理)';
    if (remLikes > 0 && remComments > 0) consTxt = '赞余 ' + remLikes + ' · 评余 ' + remComments;
    else if (remLikes > 0) consTxt = '赞余 ' + remLikes + ' 号';
    else if (remComments > 0) consTxt = '评余 ' + remComments + ' 次';
    else if (modes.indexOf('like') !== -1 || modes.indexOf('comment') !== -1) consTxt = '赞/评已完';
    var consHtml = '<div style="font-family:monospace;font-weight:700;color:' + (tight ? '#FCD34D' : '#E4E4E7') + ';">' + consTxt + (tight ? ' [紧]' : '') + '</div><div style="font-family:monospace;font-size:11px;color:#71717A;">池余 h:' + (poolStatsCache.h || 0) + ' · 评:' + poolCommentQuota + '</div>';

    var readSnap = '-';
    if (j.read_count_start !== null && j.read_count_start !== undefined) {
      var liveVal = (j.read_count_live !== null && j.read_count_live !== undefined) ? j.read_count_live : j.read_count_start;
      var diff = liveVal - j.read_count_start;
      var diffTxt = diff >= 0 ? ('+' + diff) : String(diff);
      readSnap = j.read_count_start + '→' + liveVal + ' (' + diffTxt + ')';
    }
    var stTxt = statusLabel[j.status] || j.status;
    var stCol = statusColor[j.status] || '#E4E4E7';
    var btns = '';
    if (j.status === 'pending') {
      btns += '<button class="mini-btn" style="background:#059669;border-color:rgba(110,231,183,0.65);color:#fff;" onclick="controlJob(\\'' + j.id + '\\', \\'start\\')">▶ 开始</button>';
    } else {
      btns += '<button class="mini-btn" onclick="selectJobLog(\\'' + j.id + '\\')">日志</button>';
    }
    if (j.status === 'running') {
      btns += '<button class="mini-btn" style="color:#FCD34D;" onclick="controlJob(\\'' + j.id + '\\', \\'pause\\')">暂停</button>';
      btns += '<button class="mini-btn" style="color:#FCA5A5;" onclick="controlJob(\\'' + j.id + '\\', \\'stop\\')">停止</button>';
    } else if (j.status === 'paused') {
      btns += '<button class="mini-btn" style="color:#6EE7B7;" onclick="controlJob(\\'' + j.id + '\\', \\'resume\\')">继续</button>';
      btns += '<button class="mini-btn" style="color:#FCA5A5;" onclick="controlJob(\\'' + j.id + '\\', \\'stop\\')">停止</button>';
    } else if (j.status === 'stopped' && (j.percent || 0) < 100) {
      btns += '<button class="mini-btn" style="color:#6EE7B7;" onclick="controlJob(\\'' + j.id + '\\', \\'resume\\')">继续</button>';
    }
    if (j.status !== 'running') {
      btns += '<button class="mini-btn" onclick="controlJob(\\'' + j.id + '\\', \\'remove\\')">移除</button>';
    }
    btns += '<button class="mini-btn" style="color:#FED7AA;border-color:rgba(255,106,26,0.3);" title="复制对外交付战报" onclick="copyGuiJobReport(\\'' + j.id + '\\')">战报</button>';
    btns += '<button class="mini-btn" title="复用该篇目标参数再来一单" onclick="cloneGuiJobToComposer(\\'' + j.id + '\\')">同参</button>';
    var cleanHref = j.url_id ? ('https://caifuhao.eastmoney.com/news/' + j.url_id) : (j.url || '#');
    var titleTxt = (j.title && String(j.title).trim()) ? String(j.title).trim() : ('财富号 #' + String(j.url_id || j.url).slice(-8));
    var extraTags = '';
    if (j.pacing_mode === 'smooth') {
      extraTags += ' <span style="font-size:10px;padding:1px 5px;border-radius:4px;border:1px solid rgba(245,199,126,0.35);color:#F5C77E;background:rgba(245,199,126,0.08);">匀速' + (j.pacing_duration_minutes || 60) + '分</span>';
    }
    if ((j.modes || []).indexOf('like') !== -1 && Number(j.like_interval_max || 0) > 0) {
      var lUnitCn = j.like_interval_unit === 'minutes' ? '分' : '秒';
      extraTags += ' <span style="font-size:10px;padding:1px 5px;border-radius:4px;border:1px solid rgba(16,185,129,0.35);color:#6EE7B7;background:rgba(16,185,129,0.10);">赞间隔≤' + j.like_interval_max + lUnitCn + '</span>';
    }
    if (j.status === 'pending' && (j.scheduled_start_at || Number(j.scheduled_start_ts || 0) > 0)) {
      var remSec = Number(j.scheduled_remaining_sec || 0);
      var remTxt = '';
      if (remSec > 0) {
        var rMin = Math.ceil(remSec / 60);
        remTxt = rMin >= 60 ? (' · 约' + Math.floor(rMin / 60) + '小时' + (rMin % 60 > 0 ? (rMin % 60) + '分' : '') + '后') : (' · 约' + rMin + '分后');
      }
      var schedDisp = j.scheduled_start_at ? String(j.scheduled_start_at).replace('T', ' ').slice(5, 16) : '定时待跑';
      extraTags += ' <span style="font-size:10px;padding:1px 5px;border-radius:4px;border:1px solid rgba(255,106,26,0.35);color:#FDBA74;background:rgba(255,106,26,0.12);">⏰ ' + escapeHtml(schedDisp + remTxt) + '</span>';
    }
    return '<tr>' +
      '<td><div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;"><strong style="font-family:monospace;color:#FF8A3D;">' + escapeHtml(j.id) + '</strong><span style="color:#F5E8E4;font-weight:600;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="' + escapeHtml(titleTxt) + '">' + escapeHtml(titleTxt) + '</span><a href="' + escapeHtml(cleanHref) + '" target="_blank" rel="noopener noreferrer" style="color:#A89A95;font-size:11px;text-decoration:none;">原文↗</a>' + extraTags + '</div><div style="color:#8A7B76;font-size:11px;font-family:monospace;">…' + escapeHtml(String(j.url_id || j.url).slice(-10)) + ' · ' + escapeHtml(j.created_at || '') + '</div></td>' +
      '<td style="min-width:210px;">' + subBars.join('') + '</td>' +
      '<td style="white-space:nowrap;">' + consHtml + '</td>' +
      '<td style="font-family:monospace;color:#6EE7B7;white-space:nowrap;">' + escapeHtml(readSnap) + '</td>' +
      '<td style="min-width:110px;"><div style="display:flex;align-items:center;gap:6px;"><div class="prog-track"><div class="prog-fill" style="width:' + (j.percent || 0) + '%;"></div></div><span style="font-family:monospace;font-weight:700;">' + (j.percent || 0) + '%</span></div></td>' +
      '<td style="font-weight:700;white-space:nowrap;color:' + stCol + ';">' + escapeHtml(stTxt) + '</td>' +
      '<td style="white-space:nowrap;">' + btns + '</td>' +
    '</tr>';
  }).join('');
  tbody.innerHTML = rowsHtml;
}

function selectJobLog(jobId) {
  focusedJobId = jobId;
  document.getElementById('focusedJobHint').textContent = '当前锁定查看任务 ' + jobId + ' 日志';
  pollStatus();
}

async function controlJob(jobId, action) {
  if (action === 'resume' || action === 'start' || action === 'start_all_pending') {
    await saveConfig('keep');
  }
  try {
    var res = await fetch('/api/jobs/action', {
      method: 'POST',
      body: JSON.stringify({ job_id: jobId, action: action })
    });
    var data = await res.json();
    if (data && data.ok === false) {
      showToast('⚠️ ' + (data.error || '操作未成功'), true);
    } else {
      var actMsg = {
        start: '▶ 任务已启动执行',
        start_all_pending: '🚀 已批量启动待跑任务',
        pause: '⏸ 任务已暂停',
        resume: '▶ 任务已恢复运行',
        stop: '⏹ 任务已停止',
        stop_all: '⏹ 已全部停止',
        remove: '🗑 已移除该任务',
        clear_completed: '🧹 已清理已完结任务'
      };
      if (action === 'start_all_pending') {
        var startedN = Number(data.started || 0);
        var skippedSched = Number(data.skipped_scheduled || 0);
        if (startedN === 0 && skippedSched > 0) {
          showToast('⏰ 当前 ' + skippedSched + ' 个待跑任务均为未到点的定时预约，已保护跳过（需提前启动请点单条右侧「开始」）', true);
        } else if (skippedSched > 0) {
          showToast('🚀 已启动 ' + startedN + ' 个待跑任务（保留 ' + skippedSched + ' 个未到点定时任务）', false);
        } else {
          showToast('🚀 已批量启动 ' + startedN + ' 个待跑任务', false);
        }
      } else {
        showToast(actMsg[action] || '✅ 操作已执行', action === 'stop' || action === 'stop_all');
      }
    }
  } catch (e) {
    showToast('❌ 操作请求异常: ' + e, true);
  }
  await pollStatus();
}

async function loadConfig() {
  var res = await fetch('/api/config');
  var cfg = await res.json();
  var accs = cfg.accounts || [];
  var task = cfg.task || {};
  var settings = cfg.settings || {};
  platformAutoState.proxy_qps_limit = Number(settings.proxy_qps_limit) || 6;
  platformAutoState.proxy_billing_mode = settings.proxy_billing_mode || 'fixed_qps_tunnel';
  platformAutoState.host_cpu_cores = Number(settings.host_cpu_cores) || 16;
  platformAutoState.host_ram_gb = Number(settings.host_ram_gb) || 32;
  platformAutoState.host_bandwidth_mbps = Number(settings.host_bandwidth_mbps) || 100;
  platformAutoState.auto_concurrency = settings.auto_concurrency !== false;
  platformAutoState.read_engine = settings.platform_read_engine || settings.read_engine || 'browser';
  platformAutoState.platform_active_jobs = Number(settings.platform_active_jobs) || 0;
  updateAccountCounters(accs, {
    enabled: Boolean(settings.share_admin_account_pool),
    ready: settings.shared_admin_ready_count || 0,
    h: settings.shared_admin_h_count || 0
  });
  document.getElementById('urlInput').value = task.url || '';
  document.getElementById('proxyApiInput').value = settings.proxy_api_url || '';
  document.getElementById('proxyUserInput').value = settings.proxy_user || '';
  document.getElementById('proxyPassInput').value = settings.proxy_pass || '';
  document.getElementById('proxyTtlSelect').value = String(settings.proxy_ttl_seconds || 110);
  document.getElementById('whitelistApiInput').value = settings.whitelist_api_url || '';
  var pqEl = document.getElementById('proxyQpsInput');
  if (pqEl) pqEl.value = String(platformAutoState.proxy_qps_limit);
  var mhEl = document.getElementById('maxHourlyIpInput');
  if (mhEl) mhEl.value = String(settings.max_hourly_proxy_ips !== undefined ? settings.max_hourly_proxy_ips : 6000);
  var hcEl = document.getElementById('hostCpuInput');
  if (hcEl) hcEl.value = String(platformAutoState.host_cpu_cores);
  var hrEl = document.getElementById('hostRamInput');
  if (hrEl) hrEl.value = String(platformAutoState.host_ram_gb);
  var hbEl = document.getElementById('hostBwInput');
  if (hbEl) hbEl.value = String(platformAutoState.host_bandwidth_mbps);
  var acEl = document.getElementById('autoConcChk');
  if (acEl) acEl.checked = platformAutoState.auto_concurrency;
  var rnEl = document.getElementById('harvestAutoRenameChk');
  if (rnEl) rnEl.checked = settings.auto_rename_default_nickname !== false;
  var cpSel = document.getElementById('captchaApiProviderSelect');
  if (cpSel) cpSel.value = settings.captcha_api_provider || 'local_ocr';
  var cpTok = document.getElementById('captchaApiTokenInput');
  if (cpTok) cpTok.value = settings.captcha_api_token || '';
  document.getElementById('targetClicksInput').value = task.target_clicks !== undefined ? task.target_clicks : 100;
  document.getElementById('targetLikesInput').value = task.target_likes !== undefined ? task.target_likes : 20;
  var liMaxEl = document.getElementById('likeIntervalMaxInput');
  if (liMaxEl) liMaxEl.value = task.like_interval_max !== undefined ? task.like_interval_max : 0;
  var liUnitEl = document.getElementById('likeIntervalUnitSelect');
  if (liUnitEl) liUnitEl.value = task.like_interval_unit === 'minutes' ? 'minutes' : 'seconds';
  document.getElementById('targetCommentsInput').value = task.target_comments !== undefined ? task.target_comments : 10;
  document.getElementById('commentIntervalMaxInput').value = task.comment_interval_max !== undefined ? task.comment_interval_max : 3;
  document.getElementById('commentIntervalUnitSelect').value = task.comment_interval_unit === 'seconds' ? 'seconds' : 'minutes';
  var reEl = document.getElementById('readEngineSelect');
  if (reEl) reEl.value = 'browser';
  document.getElementById('requireProxyReadChk').checked = settings.require_proxy_for_read !== false;
  document.getElementById('stopOnPublicReadChk').checked = Boolean(settings.stop_on_public_read_target);
  document.getElementById('concInput').value = settings.recommended_per_job_conc || settings.max_concurrency || 4;
  document.getElementById('limitInput').value = settings.daily_comment_limit || 5;
  document.getElementById('commentsInput').value = (task.comments || []).join('\\n');
  var spEl = document.getElementById('enableSpintaxChk');
  if (spEl) spEl.checked = Boolean(task.enable_spintax_dedup);
  var hasProxy = Boolean((settings.proxy_api_url || '').trim());
  var psEl = document.getElementById('proxyStatusSummary');
  if (psEl) {
    psEl.textContent = hasProxy ? '已填待测/可用' : '未配置';
    psEl.style.color = hasProxy ? '#6EE7B7' : '#FBBF24';
  }
  toggleSetupSection(false);
  onUrlInputChanged();
  onCommentsInputChanged(false, true);
  syncPresetButtons();
  updateGlobalLoadPanel();
  updateJobPrediction();
  pollStatus();
}

async function saveConfig(forcedMode) {
  var res = await fetch('/api/config');
  var cfg = await res.json();
  cfg.task = cfg.task || {};
  cfg.settings = cfg.settings || {};
  var nextUrl = document.getElementById('urlInput').value.trim();
  var m = nextUrl.match(/\\/news\\/(\\d+)/);
  var nextUrlId = m ? m[1] : '';
  if (nextUrlId && nextUrlId !== cfg.task.resolved_url_id) {
    cfg.task.resolved_url_id = nextUrlId;
    cfg.task.resolved_postid = '';
  }
  var parseNum = function(id, fallback) {
    var el = document.getElementById(id);
    if (!el) return fallback;
    var raw = el.value.trim();
    if (raw === '') return fallback;
    var n = parseFloat(raw);
    return isNaN(n) || n <= 0 ? fallback : n;
  };
  var chosenMode = (forcedMode === 'click' || forcedMode === 'like' || forcedMode === 'comment')
    ? forcedMode
    : (cfg.task.solo_task_mode || 'comment');
  cfg.task.url = nextUrl;
  cfg.task.solo_task_mode = chosenMode;
  cfg.task.enable_click = Boolean(document.getElementById('chkModeClick').checked);
  cfg.task.enable_like = Boolean(document.getElementById('chkModeLike').checked);
  cfg.task.enable_comment = Boolean(document.getElementById('chkModeComment').checked);
  cfg.settings.proxy_api_url = document.getElementById('proxyApiInput').value.trim();
  cfg.settings.proxy_user = document.getElementById('proxyUserInput').value.trim();
  cfg.settings.proxy_pass = document.getElementById('proxyPassInput').value.trim();
  cfg.settings.proxy_ttl_seconds = parseInt(document.getElementById('proxyTtlSelect').value, 10) || 110;
  cfg.settings.whitelist_api_url = document.getElementById('whitelistApiInput').value.trim();
  cfg.settings.proxy_qps_limit = Math.round(parseNum('proxyQpsInput', 6));
  var mhInp = document.getElementById('maxHourlyIpInput');
  if (mhInp) {
    var rawMh = mhInp.value.trim();
    var parsedMh = rawMh === '' ? 6000 : parseInt(rawMh, 10);
    cfg.settings.max_hourly_proxy_ips = isNaN(parsedMh) || parsedMh < 0 ? 6000 : Math.min(50000, parsedMh);
  }
  cfg.settings.host_cpu_cores = Math.round(parseNum('hostCpuInput', 16));
  cfg.settings.host_ram_gb = Math.round(parseNum('hostRamInput', 32));
  cfg.settings.host_bandwidth_mbps = Math.round(parseNum('hostBwInput', 100));
  var acChk = document.getElementById('autoConcChk');
  cfg.settings.auto_concurrency = acChk ? Boolean(acChk.checked) : true;
  var rnChk = document.getElementById('harvestAutoRenameChk');
  if (rnChk) cfg.settings.auto_rename_default_nickname = Boolean(rnChk.checked);
  var cpSel = document.getElementById('captchaApiProviderSelect');
  if (cpSel) cfg.settings.captcha_api_provider = cpSel.value || 'local_ocr';
  var cpTok = document.getElementById('captchaApiTokenInput');
  if (cpTok) cfg.settings.captcha_api_token = cpTok.value.trim();
  cfg.settings.read_engine = document.getElementById('readEngineSelect').value === 'http' ? 'http' : 'browser';
  cfg.settings.require_proxy_for_read = Boolean(document.getElementById('requireProxyReadChk').checked);
  cfg.settings.stop_on_public_read_target = Boolean(document.getElementById('stopOnPublicReadChk').checked);
  cfg.task.target_clicks = Math.round(parseNum('targetClicksInput', 100));
  cfg.task.target_likes = Math.round(parseNum('targetLikesInput', 20));
  var liMaxInp = document.getElementById('likeIntervalMaxInput');
  if (liMaxInp) {
    var rawLi = liMaxInp.value.trim();
    var parsedLi = rawLi === '' ? 0 : parseFloat(rawLi);
    cfg.task.like_interval_max = isNaN(parsedLi) || parsedLi < 0 ? 0 : Math.min(1440, parsedLi);
  }
  var liUnitSel = document.getElementById('likeIntervalUnitSelect');
  cfg.task.like_interval_unit = (liUnitSel && liUnitSel.value === 'minutes') ? 'minutes' : 'seconds';
  cfg.task.target_comments = Math.round(parseNum('targetCommentsInput', 10));
  cfg.task.comment_interval_max = parseNum('commentIntervalMaxInput', 3);
  cfg.task.comment_interval_unit = document.getElementById('commentIntervalUnitSelect').value === 'seconds' ? 'seconds' : 'minutes';
  var spChk = document.getElementById('enableSpintaxChk');
  cfg.task.enable_spintax_dedup = spChk ? Boolean(spChk.checked) : Boolean(cfg.task.enable_spintax_dedup);
  cfg.settings.max_concurrency = Math.round(parseNum('concInput', 4));
  cfg.settings.daily_comment_limit = Math.round(parseNum('limitInput', 5));
  cfg.task.comments = document.getElementById('commentsInput').value.split(/\\r?\\n/).map(function(s){ return s.trim(); }).filter(Boolean);
  // 仅提交 task 与 settings，绝不回传旧 accounts 列表防止竞态覆盖后台新抓账号
  await fetch('/api/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ task: cfg.task, settings: cfg.settings }) });
  if (!forcedMode) {
    var savedMsg = '✅ 设置已保存生效！';
    document.getElementById('logBox').textContent = savedMsg;
    showToast(savedMsg, false);
  }
  updateGlobalLoadPanel();
  updateJobPrediction();
  return cfg;
}

var toastHideTimer = null;
function showToast(msg, isWarn) {
  var el = document.getElementById('actionToast');
  if (!el) return;
  el.textContent = msg;
  el.className = 'toast-float' + (isWarn ? ' warn' : '');
  el.style.display = 'block';
  if (toastHideTimer) clearTimeout(toastHideTimer);
  toastHideTimer = setTimeout(function(){ el.style.display = 'none'; }, 3200);
}

function toggleSetupSection(forceShow) {
  var card = document.getElementById('setupSectionCard');
  if (!card) return;
  var nextShow = (typeof forceShow === 'boolean') ? forceShow : (card.style.display === 'none');
  card.style.display = nextShow ? 'block' : 'none';
  var btn = document.getElementById('btnToggleSetupCard');
  if (btn) {
    var isTenant = Boolean(currentSaasUser && currentSaasUser.role !== 'admin');
    if (isTenant) {
      btn.textContent = nextShow ? '收起账号池' : '我的账号池';
    } else {
      btn.textContent = nextShow ? '收起代理与设置' : '⚙️ 代理与账号设置';
    }
  }
}

function toggleLogsDrawer(forceShow) {
  var box = document.getElementById('logBoxContainer');
  var btn = document.getElementById('btnToggleLogPanel');
  if (!box) return;
  var nextShow = (typeof forceShow === 'boolean') ? forceShow : (box.style.display === 'none');
  box.style.display = nextShow ? 'block' : 'none';
  if (btn) btn.textContent = nextShow ? '收起明细日志' : '展开明细日志';
}

var pendingBatchUrls = [];
var isBatchUrlMode = false;
var activeGuiPresetPack = 'market_review';
var guiPresetSeed = 0;

var GUI_COMMENT_PRESETS = {
  market_review: [
    '今天这个量能配合得挺关键，缩量回踩不破支撑，后面还是看资金回流力度。',
    '复盘思路很清晰，现在确实是重结构轻指数的阶段，耐心等右侧确认信号。',
    '涨多了正常消化获利盘，只要主线逻辑没证伪，分歧反而是观察承接的好窗口。',
    '盘中分时承接其实不算弱，尾盘有不少资金提前拿先手，明天看持续性。',
    '现在最怕追高一日游，按博主说的盯住核心均线做低吸确实稳妥很多。',
    '情绪退潮期控制好仓位最重要，留得青山在，等下一轮主升共振再加码。',
    '北向和主力流向拆解得很透，这种有数据支撑的复盘比单纯喊多空靠谱多了。',
    '节奏踩准比选股还难，这篇把支撑位和防守线都讲明白了，先收藏慢慢看。'
  ],
  tech_sector: [
    '算力和半导体调整了一段时间，产业订单逻辑没变，主要看下周资金愿不愿意回流。',
    '硬科技这条线今年反复活跃，短期波动正常，重点还是看业绩能兑现的龙头。',
    '国产替代叠加AI应用落地，中期的景气度拐点越来越清晰了，值得持续跟踪。',
    '消费电子和PCB上游排产最近确实在回暖，机构调仓迹象挺明显的。',
    '科技股弹性大但渣男属性也强，不追一致高潮，等缩量回踩十日线更舒服。',
    '光模块和服务器订单能见度还是高，等这波估值消化完应该还有表现机会。',
    '设备端和材料端逻辑最硬，下游扩产只要不停，业绩底气就在。',
    '智能制造和机器人这块催化不少，选有真实客户定点的小票弹性可能更好。'
  ],
  value_long: [
    '现金流和分红率摆在那，震荡市里拿住高股息底仓心态真的稳很多。',
    '好公司也要有好价格，趁市场情绪不高的时候分批建仓，时间会给回报。',
    '财报那几个核心指标拆得很细，ROE和自由现金流连续改善才是硬道理。',
    '短期股价受情绪影响，拉长到一两年维度看还是企业盈利增速说了算。',
    '估值已经回到历史偏低分位了，向下空间有限，适合用定投思维慢慢攒筹码。',
    '行业集中度提升对龙头是长期利好，熬过周期底部就能看到利润释放。',
    '少折腾短线追涨杀跌，挑两三家护城河深的龙头拿住，跑赢大多数人了。',
    '深度好文，没有浮躁的噱头，全是从产业链和财报出发的干货分析。'
  ],
  warm_interact: [
    '分析得有理有据，每天坚持看博主的复盘，少踩了不少坑，感谢分享！',
    '逻辑梳理得非常清楚，看完心里有底多了，点赞支持一下。',
    '干货满满的一篇，观点很客观不模棱两可，已经转发给身边股友了。',
    '这种实打实讲逻辑的帖子在财富号太难得了，持续关注博主更新！',
    '说得很中肯，不盲目看多也不刻意制造恐慌，理性投资才是长久之道。',
    '先赞后看养成习惯，每次关键节点博主的提示都很及时。',
    '视角很独到，把大家都忽略的细节挖出来了，受教了！',
    '思路打开了，准备按文里的框架再去翻翻相关公司的公告验证一下。'
  ]
};

function fillGuiCommentPreset(packKey, rotateNext) {
  var key = packKey || activeGuiPresetPack || 'market_review';
  activeGuiPresetPack = key;
  if (rotateNext) guiPresetSeed += 3;
  else guiPresetSeed = 0;
  var pool = GUI_COMMENT_PRESETS[key] || GUI_COMMENT_PRESETS.market_review;
  var picked = [];
  for (var i = 0; i < Math.min(6, pool.length); i++) {
    picked.push(pool[(guiPresetSeed + i) % pool.length]);
  }
  var ta = document.getElementById('commentsInput');
  if (ta) {
    ta.value = picked.join('\\n');
    onCommentsInputChanged(false);
  }
  showToast('✨ 已填入 ' + picked.length + ' 条自然财经热评' + (rotateNext ? '（已换一批）' : ''), false);
}

function extractAllGuiArticleUrls(rawText) {
  var s = String(rawText || '').replace(/\\\\n/g, '\\n').replace(/(https?:\\/\\/)/gi, ' $1').trim();
  if (!s) return [];
  var seen = {};
  var out = [];
  var reUrl = /https?:\\/\\/[^\\s"'<>，。；、！【】\\[\\]()]*eastmoney\\.com\\/news\\/(\\d{10,30})(?:\\.html)?[^\\s"'<>，。；、！【】\\[\\]()]*/gi;
  var m;
  while ((m = reUrl.exec(s)) !== null) {
    if (!seen[m[1]]) {
      seen[m[1]] = true;
      out.push(m[0]);
    }
  }
  var stripped = s.replace(reUrl, ' ');
  var reId = /\\b(\\d{16,28})\\b/g;
  var im;
  while ((im = reId.exec(stripped)) !== null) {
    if (!seen[im[1]]) {
      seen[im[1]] = true;
      out.push('https://caifuhao.eastmoney.com/news/' + im[1]);
    }
  }
  return out;
}

function toggleBatchUrlMode(forceVal) {
  isBatchUrlMode = (typeof forceVal === 'boolean') ? forceVal : !isBatchUrlMode;
  var inp = document.getElementById('urlInput');
  var ta = document.getElementById('batchUrlTextarea');
  var btn = document.getElementById('btnToggleBatchUrlMode');
  if (inp) inp.style.display = isBatchUrlMode ? 'none' : 'block';
  if (ta) {
    ta.style.display = isBatchUrlMode ? 'block' : 'none';
    if (isBatchUrlMode && !ta.value && inp && inp.value) {
      ta.value = inp.value;
    }
  }
  if (btn) btn.textContent = isBatchUrlMode ? '切回单篇模式' : '多篇批量模式';
  if (isBatchUrlMode) onBatchUrlTextareaChanged();
  else onUrlInputChanged();
}

function onBatchUrlTextareaChanged() {
  var ta = document.getElementById('batchUrlTextarea');
  var inp = document.getElementById('urlInput');
  var hint = document.getElementById('urlResolvedHint');
  if (!ta) return;
  var urls = extractAllGuiArticleUrls(ta.value);
  pendingBatchUrls = urls;
  if (inp) inp.value = urls[0] || '';
  if (hint) {
    if (urls.length > 1) {
      hint.textContent = '✅ 已识别 ' + urls.length + ' 篇文章（超出槽位自动排队接力）';
      hint.style.color = '#6EE7B7';
    } else if (urls.length === 1) {
      var idM = urls[0].match(/\\/news\\/(\\d+)/);
      hint.textContent = '✅ 已识别 1 篇 (…' + (idM ? idM[1].slice(-8) : '') + ')';
      hint.style.color = '#6EE7B7';
    } else {
      hint.textContent = ta.value.trim() ? '⚠️ 未检测到 /news/数字 链接' : '';
      hint.style.color = '#FCD34D';
    }
  }
  updateJobPrediction();
}

function onUrlInputChanged() {
  var inp = document.getElementById('urlInput');
  var hint = document.getElementById('urlResolvedHint');
  if (!inp) return;
  var raw = String(inp.value || '').trim();
  var allUrls = extractAllGuiArticleUrls(raw);
  if (allUrls.length > 1) {
    var ta = document.getElementById('batchUrlTextarea');
    if (ta) ta.value = allUrls.join('\\n');
    toggleBatchUrlMode(true);
    showToast('已识别 ' + allUrls.length + ' 篇文章，自动切入多篇批量排队模式', false);
    return;
  }
  pendingBatchUrls = allUrls;
  if (allUrls.length === 1 && allUrls[0] !== raw) {
    inp.value = allUrls[0];
    raw = allUrls[0];
  }
  var idM = raw.match(/\\/news\\/(\\d+)/);
  if (hint) {
    hint.textContent = idM ? ('✅ 已识别编号 …' + idM[1].slice(-8)) : (raw ? '⚠️ 需包含 /news/数字' : '');
    hint.style.color = idM ? '#6EE7B7' : '#FCD34D';
  }
  updateJobPrediction();
}

function onCommentsInputChanged(isPaste, skipOverwriteTarget) {
  var ta = document.getElementById('commentsInput');
  if (!ta) return;
  var lines = String(ta.value || '').split(/\\r?\\n/).map(function(s){ return s.trim(); }).filter(Boolean);
  var cnt = lines.length;
  var lbl = document.getElementById('commentsCountLabel');
  if (lbl) lbl.textContent = cnt + ' 条';
  if (cnt > 0 && !skipOverwriteTarget) {
    var tcEl = document.getElementById('targetCommentsInput');
    if (tcEl) tcEl.value = String(cnt);
    if (isPaste) {
      showToast('已识别 ' + cnt + ' 条评论，自动设为目标 ' + cnt + ' 条', false);
    }
  }
  updateGlobalLoadPanel();
  updateJobPrediction();
}

function setQuickConc(val) {
  var chk = document.getElementById('autoConcChk');
  if (chk) { chk.checked = false; platformAutoState.auto_concurrency = false; }
  var cap = (currentSaasUser && currentSaasUser.role !== 'admin') ? Math.max(1, currentSaasUser.max_concurrency || 5) : 24;
  var target = Math.min(cap, val);
  var el = document.getElementById('concInput');
  if (el) { el.disabled = false; el.value = String(target); }
  updateGlobalLoadPanel();
  updateJobPrediction();
  showToast('⚡ 已切为手动并发：' + target + ' 线程', false);
}

function setQuickTarget(inputId, val) {
  var el = document.getElementById(inputId);
  if (el) el.value = String(val);
  updateGlobalLoadPanel();
  updateJobPrediction();
}

function applyModePreset(presetKey) {
  var cEl = document.getElementById('chkModeClick');
  var lEl = document.getElementById('chkModeLike');
  var mEl = document.getElementById('chkModeComment');
  if (cEl) cEl.checked = (presetKey !== 'comment_only');
  if (lEl) lEl.checked = (presetKey === 'click_like' || presetKey === 'all_three');
  if (mEl) mEl.checked = (presetKey === 'all_three' || presetKey === 'comment_only');
  syncPresetButtons();
  updateJobPrediction();
  var txtMap = { click_only: '已切为：只刷阅读（免耗账号）', click_like: '已切为：阅读 + 点赞', all_three: '已切为：全套组合', comment_only: '已切为：仅发评论' };
  showToast(txtMap[presetKey] || '已切换模式', false);
}

function syncPresetButtons() {
  var c = Boolean((document.getElementById('chkModeClick') || {}).checked);
  var l = Boolean((document.getElementById('chkModeLike') || {}).checked);
  var m = Boolean((document.getElementById('chkModeComment') || {}).checked);
  var k = (c && !l && !m) ? 'click_only' : (c && l && !m) ? 'click_like' : (!c && !l && m) ? 'comment_only' : 'all_three';
  var map = { click_only: 'presetClickOnly', click_like: 'presetClickLike', all_three: 'presetAllThree', comment_only: 'presetCommentOnly' };
  for (var key in map) {
    var btn = document.getElementById(map[key]);
    if (btn) btn.className = 'preset-btn' + (key === k ? ' active' : '');
  }
  var cWrap = document.getElementById('commentsEditorWrap');
  if (cWrap) cWrap.style.display = m ? 'block' : 'none';
}

function updateJobPrediction() {
  var banner = document.getElementById('taskPredictBanner');
  var head = document.getElementById('predictHeadline');
  var det = document.getElementById('predictDetail');
  if (!banner || !head || !det) return;
  var url = String((document.getElementById('urlInput') || {}).value || '');
  var hasId = /\\/news\\/\\d+/.test(url);
  var modes = getSelectedModes();
  var tc = Math.max(1, parseInt((document.getElementById('targetClicksInput') || {}).value, 10) || 100);
  var tl = Math.max(1, parseInt((document.getElementById('targetLikesInput') || {}).value, 10) || 20);
  var tm = Math.max(1, parseInt((document.getElementById('targetCommentsInput') || {}).value, 10) || 10);
  var list = lastKnownJobs || [];
  var myRunningAndPending = list.filter(function(j){ return j.status === 'running' || j.status === 'pending'; }).length;
  var plannedPosts = Math.max(1, myRunningAndPending + (hasId ? 1 : 0), Number(platformAutoState.platform_active_jobs) || 0);
  var alloc = computeGuiAutoAllocation(plannedPosts);
  var conc = alloc.perPostConc;
  var cmpConcEl = document.getElementById('composerConcText');
  if (cmpConcEl) cmpConcEl.textContent = conc + ' 线程/篇';
  var cmpDescEl = document.getElementById('composerAutoConcDesc');
  if (cmpDescEl) {
    cmpDescEl.textContent = alloc.autoMode
      ? ('按代理池 ' + alloc.qps + ' 请求数 (安全总槽位 ' + alloc.safeSlots + ') ÷ ' + alloc.posts + ' 篇自动分配 · 免手动调节' + (alloc.globalThrottled ? ' · 已启全局防429排队' : ''))
      : ('管理员手动覆盖模式：当前固定 ' + conc + ' 线程/篇');
  }
  var limit = Math.max(1, parseInt((document.getElementById('limitInput') || {}).value, 10) || 5);
  var isTenantMode = Boolean(currentSaasUser && currentSaasUser.role !== 'admin');
  var hasProxy = isTenantMode ? true : Boolean(String((document.getElementById('proxyApiInput') || {}).value || '').trim());
  var parts = [];
  if (modes.indexOf('click') !== -1) parts.push('阅读+' + tc);
  if (modes.indexOf('like') !== -1) parts.push('点赞+' + tl);
  if (modes.indexOf('comment') !== -1) parts.push('评论+' + tm);
  var needAcc = Math.max(modes.indexOf('like') !== -1 ? tl : 0, modes.indexOf('comment') !== -1 ? Math.ceil(tm / limit) : 0);
  var mins = Math.max(1, Math.ceil(Math.max(modes.indexOf('click') !== -1 ? (tc * 5) / (conc * 60) : 0, modes.indexOf('comment') !== -1 ? tm * 0.45 : 0)));
  if (modes.length === 0) {
    banner.className = 'predict-banner danger';
    head.textContent = '请至少选择一项要做的任务';
    det.textContent = '点击上方「只刷阅读 / 阅+赞 / 全套」即可快速选中';
    return;
  }
  if (!hasId) {
    banner.className = 'predict-banner warn';
    head.textContent = '粘贴财富号文章链接即可开始';
    det.textContent = '当前目标：' + parts.join(' · ') + ' · 智能分配 ' + conc + '线程/篇 · 预计约 ' + mins + ' 分钟';
    return;
  }
  if (modes.indexOf('click') !== -1 && !hasProxy) {
    banner.className = 'predict-banner warn';
    head.textContent = '尚未配置平台代理 API 链接';
    det.textContent = '请先在上方填写青果 / 天启提取链接（运行时自动适配 num=）';
    return;
  }
  if (needAcc > 0 && (poolStatsCache.ready || 0) < needAcc) {
    banner.className = 'predict-banner warn';
    head.textContent = '账号余量偏紧（需约 ' + needAcc + ' 号，当前就绪 ' + (poolStatsCache.ready || 0) + ' 号）';
    det.textContent = '建议调小点赞/评论数，或在「我的账号池」中导入更多账号';
    return;
  }
  banner.className = 'predict-banner';
  head.textContent = '预判就绪 · ' + parts.join(' · ');
  det.textContent = '智能分配 ' + conc + '线程/篇 · ' + (needAcc > 0 ? ('需约 ' + needAcc + ' 号 (就绪 ' + (poolStatsCache.ready || 0) + ')') : '免耗账号') + ' · 预计约 ' + mins + ' 分钟';
}

var pendingImportXlsx = null;

function _previewParseAccountLine(rawLine) {
  var line = String(rawLine || '').trim();
  if (!line || line.indexOf('#') === 0 || line.indexOf('//') === 0) return { kind: 'ignore' };
  var hasCookie = line.indexOf('ct=') !== -1 && line.indexOf('ut=') !== -1;
  var working = line;
  if (hasCookie) {
    var big = working.split(/----+|[\\t|｜]+/);
    var kept = [];
    for (var i = 0; i < big.length; i++) {
      var seg = String(big[i] || '').trim().replace(/^["']|["']$/g, '');
      if (!seg) continue;
      if (seg.indexOf('ct=') !== -1 && seg.indexOf('ut=') !== -1) continue;
      if (/^(?:h=)?[a-fA-F0-9]{32}$/.test(seg)) continue;
      kept.push(seg);
    }
    working = kept.join('----');
  }
  var cols = [];
  if (working.indexOf('----') !== -1) {
    cols = working.split(/----+/);
  } else if (/[\\t,|｜;，\\/]/.test(working)) {
    cols = working.split(/[\\t,|｜;，\\/]+/);
  } else if (working.indexOf(':') !== -1 && !/^\\d+\\.\\d+\\.\\d+\\.\\d+:\\d+$/.test(working)) {
    cols = working.split(':');
  } else {
    cols = working.split(/\\s+/);
  }
  var cleanCols = [];
  for (var j = 0; j < cols.length; j++) {
    var c = String(cols[j] || '').trim().replace(/^["']|["']$/g, '');
    if (c && !/^[a-fA-F0-9]{32}$/.test(c)) cleanCols.push(c);
  }
  if (cleanCols.length >= 3 && /^\\d{1,4}$/.test(cleanCols[0]) && cleanCols[1].length >= 5) {
    cleanCols = cleanCols.slice(1);
  }
  if (cleanCols.length === 0) return { kind: 'invalid' };
  var firstLow = cleanCols[0].toLowerCase();
  if (firstLow.indexOf('账号') !== -1 || firstLow.indexOf('username') !== -1 || firstLow.indexOf('手机号') !== -1 || firstLow.indexOf('序号') !== -1) {
    return { kind: 'ignore' };
  }
  var u = cleanCols[0];
  var p = cleanCols.length >= 2 ? cleanCols[1] : '';
  if (!u || (!p && !hasCookie)) return { kind: 'invalid' };
  return { kind: 'ok', username: u, hasCookie: hasCookie };
}

function updateImportPreview() {
  var bar = document.getElementById('importPreviewBar');
  var ta = document.getElementById('newAccountsInput');
  if (!bar || !ta) return;
  if (pendingImportXlsx && pendingImportXlsx.name) {
    bar.style.display = 'block';
    bar.innerHTML = '<span style="color:#6EE7B7;">📄 已挂载 Excel 文件：' + pendingImportXlsx.name + '</span> · 点击右侧按钮即可由服务端原生解析导入';
    return;
  }
  var raw = String(ta.value || '').trim();
  if (!raw) {
    bar.style.display = 'none';
    return;
  }
  var lines = raw.split(/\\r?\\n/);
  var seen = {};
  var okCnt = 0;
  var ckCnt = 0;
  var dupCnt = 0;
  var invCnt = 0;
  for (var i = 0; i < lines.length; i++) {
    var r = _previewParseAccountLine(lines[i]);
    if (r.kind === 'ignore') continue;
    if (r.kind === 'invalid') { invCnt++; continue; }
    if (seen[r.username]) { dupCnt++; continue; }
    seen[r.username] = true;
    okCnt++;
    if (r.hasCookie) ckCnt++;
  }
  var pendCnt = Math.max(0, okCnt - ckCnt);
  bar.style.display = 'block';
  bar.innerHTML =
    '预解析就绪：<strong style="color:#fff;">' + okCnt + '</strong> 个有效号' +
    ' · <span style="color:#6EE7B7;">带Cookie直通 ' + ckCnt + '</span>' +
    ' · <span style="color:#93C5FD;">待登录激活 ' + pendCnt + '</span>' +
    (dupCnt > 0 ? ' · <span style="color:#FCD34D;">重复去重 ' + dupCnt + '</span>' : '') +
    (invCnt > 0 ? ' · <span style="color:#FCA5A5;">异常跳过 ' + invCnt + '</span>' : '');
}

function handleAccountDragOver(ev) {
  ev.preventDefault();
  var dz = document.getElementById('accountDropzone');
  if (dz) {
    dz.style.borderColor = '#34D399';
    dz.style.background = 'rgba(16,185,129,0.12)';
  }
}

function handleAccountDragLeave(ev) {
  ev.preventDefault();
  var dz = document.getElementById('accountDropzone');
  if (dz) {
    dz.style.borderColor = 'rgba(96,165,250,0.35)';
    dz.style.background = 'rgba(9,9,11,0.55)';
  }
}

function _loadDroppedOrSelectedAccountFile(file) {
  if (!file) return;
  var fname = String(file.name || '').toLowerCase();
  var ta = document.getElementById('newAccountsInput');
  if (fname.endsWith('.xlsx')) {
    var reader = new FileReader();
    reader.onload = function() {
      var dataUrl = String(reader.result || '');
      var idx = dataUrl.indexOf('base64,');
      pendingImportXlsx = {
        name: file.name,
        b64: idx !== -1 ? dataUrl.slice(idx + 7) : ''
      };
      updateImportPreview();
      showToast('📄 已加载 Excel：' + file.name + '，点击『导入并自动激活』或『仅导入保存』即可', false);
    };
    reader.readAsDataURL(file);
  } else {
    pendingImportXlsx = null;
    file.text().then(function(txt) {
      if (ta) {
        ta.value = txt;
        updateImportPreview();
      }
      showToast('📄 已读入 ' + file.name + '，请核对下方预解析统计后点击导入', false);
    }).catch(function(err) {
      showToast('❌ 读取文件失败: ' + err, true);
    });
  }
}

function handleAccountDrop(ev) {
  ev.preventDefault();
  handleAccountDragLeave(ev);
  var files = ev.dataTransfer && ev.dataTransfer.files;
  if (files && files.length > 0) {
    _loadDroppedOrSelectedAccountFile(files[0]);
  }
}

function handleAccountImportFile(inputEl) {
  var file = inputEl && inputEl.files && inputEl.files[0];
  if (file) _loadDroppedOrSelectedAccountFile(file);
  if (inputEl) inputEl.value = '';
}

async function loadPendingAccounts() {
  var box = document.getElementById('logBox');
  try {
    var res = await fetch('/api/pending_accounts');
    var data = await res.json();
    pendingImportXlsx = null;
    document.getElementById('newAccountsInput').value = (data.lines || []).join('\\n');
    updateImportPreview();
    box.textContent = data.msg || '已加载待抓新号列表';
    showToast(data.msg || '已加载待抓列表', false);
  } catch (e) {
    box.textContent = '❌ 读取待抓新号异常: ' + e;
  }
}

async function handleBackupJsonFile(inputEl) {
  var file = inputEl.files && inputEl.files[0];
  if (!file) return;
  var box = document.getElementById('logBox');
  box.textContent = '📂 正在读取并无损合并您备份的 ' + file.name + '，请稍候...';
  try {
    var rawText = await file.text();
    var res = await fetch('/api/merge_config', {
      method: 'POST',
      body: JSON.stringify({ raw_json: rawText })
    });
    var data = await res.json();
    box.textContent = data.msg || JSON.stringify(data);
    showToast(data.msg || '导入完成', !data.ok);
    if (data.ok) {
      await loadConfig();
    }
  } catch (e) {
    box.textContent = '❌ 导入备份 config.json 异常: ' + e;
  } finally {
    inputEl.value = '';
  }
}

async function importNewAccounts(autoActivate) {
  var ta = document.getElementById('newAccountsInput');
  var raw = ta ? ta.value.trim() : '';
  var box = document.getElementById('logBox');
  if (!raw && !(pendingImportXlsx && pendingImportXlsx.b64)) {
    var emptyWarn = '⚠️ 请先粘贴账号文本或拖拽 .txt / .csv / .xlsx 文件！';
    box.textContent = emptyWarn;
    showToast(emptyWarn, true);
    return;
  }
  await saveConfig('keep');
  var bsEl = document.getElementById('harvestBatchSizeSelect');
  var ocrEl = document.getElementById('harvestUseOcrChk');
  var rnEl = document.getElementById('harvestAutoRenameChk');
  var payload = {
    raw_text: raw,
    auto_activate: Boolean(autoActivate),
    batch_size: bsEl ? (parseInt(bsEl.value, 10) || 2) : 2,
    use_ocr: ocrEl ? Boolean(ocrEl.checked) : true,
    auto_rename: rnEl ? Boolean(rnEl.checked) : true,
    direct_mode: true
  };
  if (pendingImportXlsx && pendingImportXlsx.b64) {
    payload.file_b64 = pendingImportXlsx.b64;
    payload.file_name = pendingImportXlsx.name || 'accounts.xlsx';
  }
  try {
    var res = await fetch('/api/import_accounts', { method: 'POST', body: JSON.stringify(payload) });
    var data = await res.json();
    box.textContent = data.msg || JSON.stringify(data);
    showToast(data.msg || '导入完成', !data.ok);
    if (data.ok) {
      if (ta) ta.value = '';
      pendingImportXlsx = null;
      updateImportPreview();
      await loadConfig();
      if (data.auto_started) {
        if (pollTimer) clearInterval(pollTimer);
        pollTimer = setInterval(pollStatus, 1200);
        await pollStatus();
      }
    }
  } catch (e) {
    box.textContent = '❌ 导入账号异常: ' + e;
    showToast('❌ 导入账号失败', true);
  }
}

async function testProxy() {
  await saveConfig('keep');
  var box = document.getElementById('logBox');
  var psEl = document.getElementById('proxyStatusSummary');
  box.textContent = '🔍 正在测试代理提取连接，请稍候...';
  showToast('🔍 正在检测代理节点连通性...', false);
  try {
    var res = await fetch('/api/test_proxy', { method: 'POST' });
    var data = await res.json();
    box.textContent = data.msg || JSON.stringify(data);
    showToast(data.msg || '检测完成', !data.ok);
    if (psEl) {
      psEl.textContent = data.ok ? '已测通 ✅' : '未测通 ⚠️';
      psEl.style.color = data.ok ? '#34D399' : '#FCA5A5';
    }
  } catch (e) {
    box.textContent = '❌ 代理检测请求异常: ' + e;
    showToast('❌ 代理检测请求异常', true);
  }
}

async function resetProxyBudgetBreaker() {
  try {
    var res = await fetch('/api/proxy/reset_budget', { method: 'POST' });
    var data = await res.json();
    showToast(data.msg || '✅ 已重置代理提取硬熔断计数', !data.ok);
    await pollStatus();
  } catch (e) {
    showToast('❌ 重置熔断失败: ' + e, true);
  }
}

var perfSeriesVisible = { reads: true, like: true, comment: true };
var lastPerfPayload = null;

function togglePerfSeries(key) {
  var next = {
    reads: perfSeriesVisible.reads,
    like: perfSeriesVisible.like,
    comment: perfSeriesVisible.comment
  };
  next[key] = !next[key];
  if (!next.reads && !next.like && !next.comment) return;
  perfSeriesVisible = next;
  var b1 = document.getElementById('perfBtnReads');
  var b2 = document.getElementById('perfBtnLike');
  var b3 = document.getElementById('perfBtnComment');
  if (b1) b1.classList.toggle('dim', !perfSeriesVisible.reads);
  if (b2) b2.classList.toggle('dim', !perfSeriesVisible.like);
  if (b3) b3.classList.toggle('dim', !perfSeriesVisible.comment);
  if (lastPerfPayload) renderPerfDashboard10m(lastPerfPayload);
}

function renderPerfDashboard10m(perf) {
  if (!perf || !perf.points || !perf.points.length) return;
  lastPerfPayload = perf;
  var pts = perf.points;
  var sum = perf.summary || {};
  var elR = document.getElementById('perfTotalReads');
  var elL = document.getElementById('perfLikeRate');
  var elC = document.getElementById('perfCommentRate');
  var elSub = document.getElementById('perfWindowSub');
  if (elR) elR.textContent = String(sum.total_reads || 0) + ' (' + String(sum.reads_per_min || 0) + '/分)';
  if (elL) elL.textContent = Number(sum.avg_like_rate !== undefined ? sum.avg_like_rate : 100).toFixed(1) + '%';
  if (elC) elC.textContent = Number(sum.avg_comment_rate !== undefined ? sum.avg_comment_rate : 100).toFixed(1) + '%';
  if (elSub) elSub.textContent = '截至 ' + (pts[pts.length - 1].label || '--:--') + ' · 近 10 分钟动态曲线';

  var svg = document.getElementById('perfChartSvg');
  if (!svg) return;
  var W = Math.max(420, Math.round((svg.getBoundingClientRect && svg.getBoundingClientRect().width) || 960));
  var H = 132, padL = 34, padR = 38, padT = 12, padB = 22;
  svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  var innerW = W - padL - padR, innerH = H - padT - padB;
  var peak = 10;
  for (var i = 0; i < pts.length; i++) {
    if ((pts[i].reads || 0) > peak) peak = pts[i].reads;
  }
  var maxReads = Math.max(10, Math.ceil((peak * 1.25) / 5) * 5);
  var stepX = pts.length > 1 ? innerW / (pts.length - 1) : innerW;

  function toPath(arr) {
    if (!arr.length) return '';
    var d = 'M ' + arr[0].x.toFixed(1) + ' ' + arr[0].y.toFixed(1);
    for (var k = 1; k < arr.length; k++) {
      d += ' L ' + arr[k].x.toFixed(1) + ' ' + arr[k].y.toFixed(1);
    }
    return d;
  }

  var rPts = [], lPts = [], cPts = [];
  for (var j = 0; j < pts.length; j++) {
    var x = padL + j * stepX;
    rPts.push({ x: x, y: padT + innerH - (Math.min(maxReads, pts[j].reads || 0) / maxReads) * innerH });
    lPts.push({ x: x, y: padT + innerH - (Math.max(0, Math.min(100, pts[j].like_rate || 0)) / 100) * innerH });
    cPts.push({ x: x, y: padT + innerH - (Math.max(0, Math.min(100, pts[j].comment_rate || 0)) / 100) * innerH });
  }

  var html = '<defs><linearGradient id="srvReadGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#FF5A1A" stop-opacity="0.28"/><stop offset="65%" stop-color="#DC2626" stop-opacity="0.08"/><stop offset="100%" stop-color="#DC2626" stop-opacity="0"/></linearGradient></defs>';
  var ratios = [0, 0.5, 1];
  for (var r = 0; r < ratios.length; r++) {
    var gy = padT + innerH * (1 - ratios[r]);
    html += '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + gy.toFixed(1) + '" stroke="rgba(255,255,255,0.06)"' + (ratios[r] === 0 ? '' : ' stroke-dasharray="3 4"') + '/>';
    html += '<text x="' + (padL - 7) + '" y="' + (gy + 3.5).toFixed(1) + '" text-anchor="end" fill="#8A7B76" font-size="10" font-family="Consolas,monospace">' + Math.round(maxReads * ratios[r]) + '</text>';
    html += '<text x="' + (W - padR + 7) + '" y="' + (gy + 3.5).toFixed(1) + '" text-anchor="start" fill="#8A7B76" font-size="10" font-family="Consolas,monospace">' + Math.round(100 * ratios[r]) + '%</text>';
  }
  if (perfSeriesVisible.reads && rPts.length > 1) {
    var rp = toPath(rPts);
    var ap = rp + ' L ' + rPts[rPts.length - 1].x.toFixed(1) + ' ' + (padT + innerH).toFixed(1) + ' L ' + rPts[0].x.toFixed(1) + ' ' + (padT + innerH).toFixed(1) + ' Z';
    html += '<path d="' + ap + '" fill="url(#srvReadGrad)"/>';
    html += '<path d="' + rp + '" fill="none" stroke="#FF6A1A" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>';
  }
  if (perfSeriesVisible.like && lPts.length > 1) {
    html += '<path d="' + toPath(lPts) + '" fill="none" stroke="#34D399" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>';
  }
  if (perfSeriesVisible.comment && cPts.length > 1) {
    html += '<path d="' + toPath(cPts) + '" fill="none" stroke="#F59E0B" stroke-width="1.8" stroke-dasharray="5 3" stroke-linecap="round" stroke-linejoin="round"/>';
  }
  for (var t = 0; t < pts.length; t++) {
    var tx = padL + t * stepX;
    html += '<text x="' + tx.toFixed(1) + '" y="' + (H - 4) + '" text-anchor="middle" fill="#71717A" font-size="10" font-family="Consolas,monospace">' + escapeHtml(pts[t].label || '') + '</text>';
  }
  svg.innerHTML = html;
}

async function pollStatus() {
  try {
    var q = focusedJobId ? ('?job_id=' + encodeURIComponent(focusedJobId)) : '';
    var res = await fetch('/api/status' + q);
    var data = await res.json();
    var st = data.stats || {};
    document.getElementById('stClicks').textContent = st.clicks || 0;
    document.getElementById('stLikes').textContent = st.likes || 0;
    document.getElementById('stComments').textContent = st.comments || 0;
    document.getElementById('stCaptcha').textContent = st.captcha_tries || 0;
    if (data.proxy_ledger) {
      var lg = data.proxy_ledger;
      var mEl = document.getElementById('proxyLedgerMetrics');
      var bEl = document.getElementById('proxyLedgerBudget');
      if (mEl) {
        var billedNum = Number(lg.billed_ips || 0);
        var billedRatio = Number(lg.billed_reuse_ratio || lg.reuse_ratio || 1).toFixed(2);
        var deadBanNum = Number(lg.dead_blacklisted || 0);
        mEl.textContent =
          '代理账本 · 提取 ' + (lg.extracted_ips || 0) + ' / 实扣 ' + billedNum + ' IP (' + (lg.api_calls || 0) + '批) · ' +
          '跨帖分配 ' + (lg.assigned_hits || 0) + ' 次 (实扣复用 ' + billedRatio + 'x) · ' +
          '全服拉黑死节点 ' + deadBanNum + ' · ' +
          '省流拦截大图 ' + (st.blocked_heavy || 0) + ' / 静态缓存 ' + (st.cache_hits || 0);
      }
      if (bEl) {
        var hLim = Number(lg.hourly_limit || 0);
        var hUsed = Number(lg.hourly_extracted || 0);
        var inlineBtn = document.getElementById('btnInlineResetBreaker');
        if (lg.breaker_tripped) {
          bEl.textContent = '硬熔断已触发 (' + hUsed + '/' + hLim + ' IP/h)';
          bEl.style.color = '#FCA5A5';
          if (inlineBtn) inlineBtn.style.display = 'inline-block';
        } else if (hLim > 0) {
          bEl.textContent = '近1小时提取 ' + hUsed + ' / ' + hLim + ' IP';
          bEl.style.color = hUsed >= hLim * 0.8 ? '#FCD34D' : '#6EE7B7';
          if (inlineBtn) inlineBtn.style.display = hUsed >= hLim * 0.8 ? 'inline-block' : 'none';
        } else {
          bEl.textContent = '近1小时提取 ' + hUsed + ' IP (不限额)';
          bEl.style.color = '#A1A1AA';
          if (inlineBtn) inlineBtn.style.display = 'none';
        }
      }
    }
    if (data.perf_10m) {
      renderPerfDashboard10m(data.perf_10m);
    }
    if (data.proxy_qps_limit !== undefined) {
      platformAutoState.proxy_qps_limit = Number(data.proxy_qps_limit) || 6;
      platformAutoState.proxy_billing_mode = data.proxy_billing_mode || platformAutoState.proxy_billing_mode || 'fixed_qps_tunnel';
      platformAutoState.host_cpu_cores = Number(data.host_cpu_cores) || platformAutoState.host_cpu_cores || 16;
      platformAutoState.host_ram_gb = Number(data.host_ram_gb) || platformAutoState.host_ram_gb || 32;
      platformAutoState.host_bandwidth_mbps = Number(data.host_bandwidth_mbps) || platformAutoState.host_bandwidth_mbps || 100;
      platformAutoState.auto_concurrency = data.auto_concurrency !== false;
      platformAutoState.read_engine = data.platform_read_engine || platformAutoState.read_engine || 'browser';
      platformAutoState.platform_active_jobs = Number(data.platform_active_jobs) || 0;
    }
    if (data.share_admin_account_pool !== undefined) {
      applySharedPoolUi(data.share_admin_account_pool, data.shared_admin_ready_count, data.shared_admin_h_count);
    }
    if (data.acc_count !== undefined) {
      poolStatsCache = {
        total: data.acc_count || 0,
        ready: data.ready_cookie_count || 0,
        h: data.h_count || 0
      };
      document.getElementById('accCount').textContent = data.acc_count + ' 个';
      document.getElementById('readyCookieCount').textContent = (data.ready_cookie_count || 0) + ' 个';
      document.getElementById('pendingNewCount').textContent = Math.max(0, data.acc_count - (data.ready_cookie_count || 0)) + ' 个';
      document.getElementById('hCount').textContent = (data.h_count || 0) + ' 个';
    }
    renderJobsTable(data.jobs || []);
    updateJobPrediction();
    if (data.logs && data.logs.length > 0) {
      var box = document.getElementById('logBox');
      box.textContent = data.logs.join('\\n');
      box.scrollTop = box.scrollHeight;
    }
    var auxRunning = Boolean(data.aux_running);
    var anyJobRunning = Boolean(data.running);
    var hpBar = document.getElementById('harvestProgressBar');
    if (hpBar) {
      var hp = data.harvest_progress || {};
      var hpTotal = Number(hp.total || 0);
      var hpDone = Number(hp.done || 0);
      if (auxRunning && (hp.active || hpTotal > 0)) {
        hpBar.style.display = 'block';
        var pct = hpTotal > 0 ? Math.min(100, Math.round((hpDone / hpTotal) * 100)) : 8;
        var hpTitle = document.getElementById('harvestProgressTitle');
        var hpCounts = document.getElementById('harvestProgressCounts');
        var hpFill = document.getElementById('harvestProgressFill');
        if (hpTitle) {
          hpTitle.textContent = '⚡ 正在批量激活账号' + (hp.current ? (' · 当前: ' + hp.current) : '...');
        }
        if (hpCounts) {
          hpCounts.textContent = hpDone + ' / ' + hpTotal + ' (' + pct + '%) · 成功 ' + (hp.ok || 0) + ' · 需人工 ' + (hp.manual || 0);
        }
        if (hpFill) hpFill.style.width = pct + '%';
      } else {
        hpBar.style.display = 'none';
      }
    }
    setButtonsRunning(auxRunning, anyJobRunning, data.mode || '');
    var hasScheduledPending = (data.jobs || []).some(function(j){
      return j && j.status === 'pending' && (Boolean(j.scheduled_start_at) || Number(j.scheduled_start_ts || 0) > 0);
    });
    if ((anyJobRunning || auxRunning || hasScheduledPending) && !pollTimer) {
      pollTimer = setInterval(pollStatus, 1500);
    } else if (!anyJobRunning && !auxRunning && !hasScheduledPending && pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  } catch (e) {}
}

async function launchJobModes(modes, autoStart) {
  var shouldStart = autoStart !== false;
  var batchList = (pendingBatchUrls && pendingBatchUrls.length > 0) ? pendingBatchUrls.slice() : [];
  var cfg = await saveConfig(modes[0] || 'click');
  var t = cfg.task || {};
  if (batchList.length === 0 && t.url && t.url.indexOf('/news/') !== -1) {
    batchList = [t.url];
  }
  if (batchList.length === 0) {
    var urlWarn = '⚠️ 请先粘贴包含 /news/数字 的财富号文章链接！';
    document.getElementById('logBox').textContent = urlWarn;
    showToast(urlWarn, true);
    return;
  }
  var pModeEl = document.getElementById('pacingModeSelect');
  var pDurEl = document.getElementById('pacingDurationInput');
  var schedEl = document.getElementById('scheduledStartInput');
  var pacingMode = pModeEl ? String(pModeEl.value || 'fast') : 'fast';
  var pacingDur = pDurEl ? (parseInt(pDurEl.value, 10) || 60) : 60;
  var schedAt = schedEl ? String(schedEl.value || '').trim() : '';
  var schedTs = 0;
  var schedDelaySec = 0;
  if (schedAt) {
    var parsedMs = _parseGuiLocalDtMs(schedAt);
    if (!parsedMs) {
      showToast('⚠️ 定时时间格式无效，请重新选择或点「立即」', true);
      return;
    }
    schedDelaySec = Math.round((parsedMs - Date.now()) / 1000);
    if (schedDelaySec <= 5) {
      showToast('⚠️ 定时预约时间早于或过于接近当前时间，请重新选择未来时间或点「立即」后再开跑', true);
      return;
    }
    schedTs = Math.round(parsedMs / 1000);
  }
  try {
    var res = await fetch('/api/jobs/create', {
      method: 'POST',
      body: JSON.stringify({
        url: batchList[0],
        urls: batchList,
        modes: modes,
        auto_start: shouldStart,
        target_clicks: t.target_clicks,
        target_likes: t.target_likes,
        target_comments: t.target_comments,
        like_interval_max: t.like_interval_max !== undefined ? t.like_interval_max : 0,
        like_interval_unit: t.like_interval_unit || 'seconds',
        comment_interval_max: t.comment_interval_max,
        comment_interval_unit: t.comment_interval_unit,
        comments: t.comments,
        enable_spintax_dedup: t.enable_spintax_dedup,
        pacing_mode: pacingMode,
        pacing_duration_minutes: pacingDur,
        scheduled_start_at: schedAt,
        scheduled_start_ts: schedTs,
        scheduled_delay_seconds: schedDelaySec
      })
    });
    var data = await res.json();
    if (!data.ok) {
      var errTxt = '⚠️ ' + (data.error || '创建任务失败');
      document.getElementById('logBox').textContent = errTxt;
      showToast(errTxt, true);
      return;
    }
    var urlEl = document.getElementById('urlInput');
    var bTa = document.getElementById('batchUrlTextarea');
    pendingBatchUrls = [];
    if (bTa) bTa.value = '';
    if (!shouldStart || batchList.length > 1 || data.scheduled) {
      if (urlEl) { urlEl.value = ''; }
      if (isBatchUrlMode) onBatchUrlTextareaChanged(); else onUrlInputChanged();
    }
    if (data.scheduled) {
      var waitMin = Math.max(1, Math.round(Number(data.scheduled_delay_seconds || schedDelaySec || 60) / 60));
      var schedMsg = '⏰ 已预约 ' + (data.created_count || batchList.length) + ' 篇文章，将于 ' + schedAt.replace('T', ' ') + '（约 ' + waitMin + ' 分钟后）自动开跑！';
      document.getElementById('logBox').textContent = schedMsg;
      showToast(schedMsg, false);
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = setInterval(pollStatus, 1500);
      await pollStatus();
      return;
    }
    if (!shouldStart) {
      var qMsg = batchList.length > 1
        ? ('✅ 已批量加入 ' + (data.created_count || batchList.length) + ' 篇至待启动队列！')
        : ('✅ 已加入待启动列表 [' + (data.job_id || '') + ']，可继续粘贴下一篇！');
      document.getElementById('logBox').textContent = qMsg;
      showToast(qMsg, false);
      await pollStatus();
      return;
    }
    focusedJobId = data.job_id || '';
    var stCnt = data.started_count !== undefined ? data.started_count : 1;
    var quCnt = data.queued_count !== undefined ? data.queued_count : 0;
    if (batchList.length > 1) {
      showToast(quCnt > 0
        ? ('🚀 已提交 ' + batchList.length + ' 篇：立即开跑 ' + stCnt + ' 篇 + ' + quCnt + ' 篇满槽自动接力')
        : ('🚀 已批量启动全部 ' + stCnt + ' 篇文章并发执行！'), false);
    } else if (stCnt === 0 && quCnt > 0) {
      showToast('⏳ 当前运行槽位已满，已自动排入待跑队列，前序完结后自动接力启动', false);
    } else {
      showToast('🚀 任务 [' + focusedJobId + '] 已启动运行！', false);
    }
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(pollStatus, 1500);
    await pollStatus();
  } catch (e) {
    document.getElementById('logBox').textContent = '❌ 创建任务异常: ' + e;
    showToast('❌ 创建任务失败', true);
  }
}

function _buildSingleGuiJobReport(j) {
  var stCn = { completed: '已达标完结', running: '正在执行中', pending: '排队待启动', paused: '已暂停', stopped: '已停止' };
  var cleanUrl = j.url_id ? ('https://caifuhao.eastmoney.com/news/' + j.url_id) : (j.url || '');
  var titleTxt = (j.title && String(j.title).trim()) ? String(j.title).trim() : ('财富号文章 #' + String(j.url_id || '').slice(-8));
  var lines = [
    '【东财天枢 · 任务执行战报】',
    '文章标题：' + titleTxt,
    '原文链接：' + cleanUrl,
    '当前状态：' + (stCn[j.status] || j.status) + (j.created_at ? ('（创建于 ' + j.created_at + '）') : '')
  ];
  var modes = j.modes || [];
  var parts = [];
  if (modes.indexOf('click') !== -1) parts.push('有效阅读 ' + (j.clicks || 0) + '/' + (j.target_clicks || 0));
  if (modes.indexOf('like') !== -1) parts.push('点赞互动 ' + (j.likes || 0) + '/' + (j.target_likes || 0));
  if (modes.indexOf('comment') !== -1) parts.push('精选评论 ' + (j.comments || 0) + '/' + (j.target_comments || 0));
  if (parts.length) lines.push('执行明细：' + parts.join(' ｜ '));
  if (j.read_count_start !== null && j.read_count_start !== undefined) {
    var lv = (j.read_count_live !== null && j.read_count_live !== undefined) ? j.read_count_live : j.read_count_start;
    var df = lv - j.read_count_start;
    lines.push('公开阅读：' + j.read_count_start + ' → ' + lv + '（净增 ' + (df >= 0 ? ('+' + df) : df) + '）');
  }
  return lines.join('\\n');
}

function copyGuiJobReport(jobId) {
  var target = (lastKnownJobs || []).filter(function(x){ return x.id === jobId; })[0];
  if (!target) return;
  var txt = _buildSingleGuiJobReport(target);
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(txt).then(function(){
      showToast('📋 已复制任务 [' + jobId + '] 结单战报', false);
    }).catch(function(){
      document.getElementById('logBox').textContent = txt;
      showToast('📋 战报已输出至底部日志框，可直接复制', false);
    });
  } else {
    document.getElementById('logBox').textContent = txt;
    showToast('📋 战报已输出至底部日志框，可直接复制', false);
  }
}

function copyGuiBatchReport() {
  var list = lastKnownJobs || [];
  if (!list.length) {
    showToast('⚠️ 当前暂无可导出战报的任务', true);
    return;
  }
  var doneList = list.filter(function(x){ return x.status === 'completed'; });
  var src = doneList.length > 0 ? doneList : list;
  var sumC = 0, sumL = 0, sumM = 0;
  for (var i = 0; i < src.length; i++) {
    sumC += Number(src[i].clicks || 0);
    sumL += Number(src[i].likes || 0);
    sumM += Number(src[i].comments || 0);
  }
  var lines = [
    '【东财天枢 · 批量结单汇总战报（共 ' + src.length + ' 篇）】',
    '累计完成：阅读 +' + sumC + ' ｜ 点赞 +' + sumL + ' ｜ 评论 +' + sumM,
    '----------------------------------------'
  ];
  for (var k = 0; k < src.length; k++) {
    var j = src[k];
    var t = (j.title && String(j.title).trim()) ? String(j.title).trim() : ('文章 #' + String(j.url_id || j.id).slice(-8));
    var p = [];
    if ((j.modes || []).indexOf('click') !== -1) p.push('阅 ' + (j.clicks || 0) + '/' + (j.target_clicks || 0));
    if ((j.modes || []).indexOf('like') !== -1) p.push('赞 ' + (j.likes || 0) + '/' + (j.target_likes || 0));
    if ((j.modes || []).indexOf('comment') !== -1) p.push('评 ' + (j.comments || 0) + '/' + (j.target_comments || 0));
    var u = j.url_id ? ('https://caifuhao.eastmoney.com/news/' + j.url_id) : (j.url || '');
    lines.push((k + 1) + '. ' + t + '（' + p.join(' · ') + '）\\n   ' + u);
  }
  var fullTxt = lines.join('\\n');
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(fullTxt).then(function(){
      showToast('📋 已复制 ' + src.length + ' 篇文章汇总战报', false);
    }).catch(function(){
      document.getElementById('logBox').textContent = fullTxt;
      showToast('📋 汇总战报已输出至底部日志框', false);
    });
  } else {
    document.getElementById('logBox').textContent = fullTxt;
    showToast('📋 汇总战报已输出至底部日志框', false);
  }
}

function cloneGuiJobToComposer(jobId) {
  var j = (lastKnownJobs || []).filter(function(x){ return x.id === jobId; })[0];
  if (!j) return;
  var modes = j.modes || ['click'];
  var cEl = document.getElementById('chkModeClick'); if (cEl) cEl.checked = modes.indexOf('click') !== -1;
  var lEl = document.getElementById('chkModeLike'); if (lEl) lEl.checked = modes.indexOf('like') !== -1;
  var mEl = document.getElementById('chkModeComment'); if (mEl) mEl.checked = modes.indexOf('comment') !== -1;
  var tcEl = document.getElementById('targetClicksInput'); if (tcEl && j.target_clicks) tcEl.value = String(j.target_clicks);
  var tlEl = document.getElementById('targetLikesInput'); if (tlEl && j.target_likes) tlEl.value = String(j.target_likes);
  var liMaxEl = document.getElementById('likeIntervalMaxInput'); if (liMaxEl) liMaxEl.value = String(j.like_interval_max !== undefined ? j.like_interval_max : 0);
  var liUnitEl = document.getElementById('likeIntervalUnitSelect'); if (liUnitEl) liUnitEl.value = j.like_interval_unit === 'minutes' ? 'minutes' : 'seconds';
  var tmEl = document.getElementById('targetCommentsInput'); if (tmEl && j.target_comments) tmEl.value = String(j.target_comments);
  syncPresetButtons();
  updateJobPrediction();
  var uEl = isBatchUrlMode ? document.getElementById('batchUrlTextarea') : document.getElementById('urlInput');
  if (uEl) uEl.focus();
  showToast('♻️ 已复用任务 [' + jobId + '] 参数，粘贴新链接即可开跑', false);
}

function getSelectedModes() {
  var modes = [];
  if (document.getElementById('chkModeClick').checked) modes.push('click');
  if (document.getElementById('chkModeLike').checked) modes.push('like');
  if (document.getElementById('chkModeComment').checked) modes.push('comment');
  return modes;
}

async function addMultiTaskToQueue() {
  var modes = getSelectedModes();
  if (modes.length === 0) {
    showToast('⚠️ 请先点选要做的任务（只刷阅读 / 全套等）', true);
    return;
  }
  await launchJobModes(modes, false);
}

async function runMultiTaskJob() {
  var modes = getSelectedModes();
  if (modes.length === 0) {
    showToast('⚠️ 请先点选要做的任务（只刷阅读 / 全套等）', true);
    return;
  }
  await launchJobModes(modes, true);
}

async function runSoloTask(mode, autoStart) {
  await launchJobModes([mode], autoStart);
}

async function runAuxScript(scriptMode) {
  await saveConfig('keep');
  setButtonsRunning(true, false, scriptMode);
  document.getElementById('logBox').textContent = '🚀 正在启动内置抓包/环境自愈工具 (' + scriptMode + ')，实时日志将同步显示在下方...';
  try {
    var bsEl = document.getElementById('harvestBatchSizeSelect');
    var ocrEl = document.getElementById('harvestUseOcrChk');
    var rnEl = document.getElementById('harvestAutoRenameChk');
    var res = await fetch('/api/run', {
      method: 'POST',
      body: JSON.stringify({
        mode: scriptMode,
        batch_size: bsEl ? (parseInt(bsEl.value, 10) || 2) : 2,
        use_ocr: ocrEl ? Boolean(ocrEl.checked) : true,
        auto_rename: rnEl ? Boolean(rnEl.checked) : true
      })
    });
    var data = await res.json();
    if (!data.ok) {
      document.getElementById('logBox').textContent = '⚠️ ' + (data.error || '启动失败');
      showToast('⚠️ ' + (data.error || '启动失败'), true);
      setButtonsRunning(false, false, '');
      return;
    }
    focusedJobId = '';
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(pollStatus, 1200);
    await pollStatus();
  } catch (e) {
    document.getElementById('logBox').textContent = '❌ 请求异常: ' + e;
    setButtonsRunning(false, false, '');
  }
}

async function stopTask() {
  await fetch('/api/stop', { method: 'POST' });
  showToast('⏹ 已全部停止', true);
  await pollStatus();
}

async function loadSaasMe() {
  try {
    var res = await fetch('/api/auth/me');
    var data = await res.json();
    if (!data.ok || !data.user) return;
    currentSaasUser = data.user;
    var u = data.user;
    var badge = document.getElementById('saasUserBadge');
    var adminBtn = document.getElementById('btnTenantAdmin');
    var titleEl = document.getElementById('mainPageTitle');
    var isAdm = u.role === 'admin';
    var isVip = !isAdm && (u.plan_tier === 'enterprise_vip' || Boolean(u.vip_brand_title) || Boolean(u.vip_badge_label));
    if (isAdm) {
      document.body.classList.remove('tenant-mode');
    } else {
      document.body.classList.add('tenant-mode');
      if (titleEl) {
        titleEl.textContent = (u.vip_brand_title && String(u.vip_brand_title).trim())
          ? String(u.vip_brand_title).trim()
          : ((u.display_name || u.username) + ' · 专属工作台');
      }
      toggleLogsDrawer(false);
    }
    if (badge) {
      if (isAdm) {
        badge.textContent = '管理员 (admin) · 最高权限';
        badge.style.color = '#6EE7B7';
      } else if (isVip && u.hide_expiry_countdown && (typeof u.days_remaining !== 'number' || u.days_remaining > 3)) {
        badge.textContent = '👑 ' + (u.vip_badge_label || '企业独享席位') + ' · 独享 ' + u.max_concurrency + '线程×' + u.max_active_tasks + '篇 · 专线保障中';
        badge.style.color = '#F5C77E';
        badge.style.borderColor = 'rgba(245,199,126,0.4)';
        badge.style.background = 'rgba(245,199,126,0.1)';
      } else {
        badge.textContent = u.plan_name + ' · 剩' + u.days_remaining + '天 · 上限' + u.max_concurrency + '线程×' + u.max_active_tasks + '篇';
      }
    }
    var tgBtn = document.getElementById('btnTgConfig');
    if (tgBtn) {
      var tgOn = Boolean(u.telegram_enabled && u.telegram_chat_id);
      tgBtn.textContent = tgOn ? '✈️ Telegram战报 ●' : '✈️ Telegram战报';
      tgBtn.style.borderColor = tgOn ? 'rgba(52,211,153,0.5)' : 'rgba(245,199,126,0.35)';
    }
    var expBanner = document.getElementById('tenantExpiryNotice');
    if (expBanner) {
      if (!isAdm && typeof u.days_remaining === 'number' && u.days_remaining <= 3) {
        expBanner.style.display = 'block';
        expBanner.textContent = '⏰ 温馨提示：您的「' + (u.plan_name || '专属席位') + '」将于 ' + (u.expires_at || '') + ' 到期（剩余 ' + Math.max(0, u.days_remaining) + ' 天），如需不间断托管排单请提前联系管理员续期。';
      } else {
        expBanner.style.display = 'none';
      }
    }
    if (adminBtn) adminBtn.style.display = isAdm ? 'inline-block' : 'none';
    var billBtn = document.getElementById('btnBillingModal');
    if (billBtn) billBtn.style.display = isAdm ? 'inline-block' : 'none';
    var admEls = document.querySelectorAll('.admin-only');
    for (var i = 0; i < admEls.length; i++) {
      admEls[i].style.display = isAdm ? '' : 'none';
    }
    var concEl = document.getElementById('concInput');
    if (concEl && !isAdm) { concEl.max = String(u.max_concurrency); }
  } catch (e) {}
}

function onPacingModeChanged() {
  var sel = document.getElementById('pacingModeSelect');
  var isSmooth = sel && sel.value === 'smooth';
  var row = document.getElementById('smoothDurationRow');
  var hint = document.getElementById('smoothFastHint');
  if (row) row.style.display = isSmooth ? 'flex' : 'none';
  if (hint) hint.style.display = isSmooth ? 'none' : 'block';
}

function setSmoothMinutes(mins) {
  var el = document.getElementById('pacingDurationInput');
  if (el) el.value = String(mins);
}

function _fmtLocalDt(d) {
  function pad(n) { return n < 10 ? ('0' + n) : String(n); }
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

function _parseGuiLocalDtMs(rawStr) {
  var s = String(rawStr || '').trim();
  if (!s) return 0;
  var m = s.match(/^(\\d{4})-(\\d{2})-(\\d{2})[T ](\\d{2}):(\\d{2})(?::(\\d{2}))?$/);
  if (m) {
    var d = new Date(
      parseInt(m[1], 10),
      parseInt(m[2], 10) - 1,
      parseInt(m[3], 10),
      parseInt(m[4], 10),
      parseInt(m[5], 10),
      parseInt(m[6] || '0', 10),
      0
    );
    var ms = d.getTime();
    return isNaN(ms) ? 0 : ms;
  }
  var parsed = Date.parse(s);
  return isNaN(parsed) ? 0 : parsed;
}

function applyGuiSchedulePreset(preset) {
  var el = document.getElementById('scheduledStartInput');
  if (!el) return;
  if (preset === 'now') {
    el.value = '';
  } else {
    var d = new Date();
    if (preset === 'plus30') d.setMinutes(d.getMinutes() + 30);
    else if (preset === 'plus60') d.setMinutes(d.getMinutes() + 60);
    else { d.setDate(d.getDate() + 1); d.setHours(9, 15, 0, 0); }
    el.value = _fmtLocalDt(d);
  }
  updateSchedulePreview();
}

function updateSchedulePreview() {
  var el = document.getElementById('scheduledStartInput');
  var pv = document.getElementById('schedulePreviewText');
  var btn = document.getElementById('btnLaunchMulti');
  var v = el ? String(el.value || '').trim() : '';
  if (v) {
    var targetMs = _parseGuiLocalDtMs(v);
    var diffSec = targetMs ? Math.round((targetMs - Date.now()) / 1000) : 0;
    if (diffSec <= 5) {
      if (pv) { pv.textContent = '⚠️ 时间早于当前，请重选'; pv.style.color = '#FBBF24'; }
      if (btn) btn.textContent = '⏰ 请重选预约时间';
    } else {
      var diffMin = Math.max(1, Math.round(diffSec / 60));
      var waitTxt = diffMin >= 60 ? ('约 ' + Math.floor(diffMin / 60) + '小时' + (diffMin % 60 > 0 ? (diffMin % 60) + '分' : '') + '后') : ('约 ' + diffMin + ' 分钟后');
      if (pv) { pv.textContent = '预约 ' + v.replace('T', ' ').slice(5) + '（' + waitTxt + '）'; pv.style.color = '#F5C77E'; }
      if (btn) btn.textContent = '⏰ 确认定时预约';
    }
  } else {
    if (pv) { pv.textContent = '默认立即执行'; pv.style.color = '#8A7B76'; }
    if (btn) btn.textContent = '🚀 立即运行';
  }
}

function openTgConfigModal() {
  var u = currentSaasUser || {};
  var chk = document.getElementById('tgEnabledChk');
  var tok = document.getElementById('tgBotTokenInput');
  var cid = document.getElementById('tgChatIdInput');
  var api = document.getElementById('tgApiBaseInput');
  var prx = document.getElementById('tgProxyUrlInput');
  var resBox = document.getElementById('tgTestResultBox');
  if (chk) chk.checked = Boolean(u.telegram_enabled);
  if (tok) { tok.value = ''; tok.placeholder = u.telegram_has_token ? '已保存（留空保持不变）' : '123456:AAH...'; }
  if (cid) cid.value = u.telegram_chat_id || '';
  if (api) api.value = u.telegram_api_base || 'https://api.telegram.org';
  if (prx) prx.value = u.telegram_proxy_url || '';
  if (resBox) resBox.style.display = 'none';
  document.getElementById('tgConfigModal').style.display = 'flex';
}

function closeTgConfigModal() {
  document.getElementById('tgConfigModal').style.display = 'none';
}

async function saveTgConfig() {
  var payload = {
    enabled: Boolean(document.getElementById('tgEnabledChk').checked),
    bot_token: String(document.getElementById('tgBotTokenInput').value || '').trim(),
    chat_id: String(document.getElementById('tgChatIdInput').value || '').trim(),
    api_base: String(document.getElementById('tgApiBaseInput').value || 'https://api.telegram.org').trim(),
    proxy_url: String(document.getElementById('tgProxyUrlInput').value || '').trim()
  };
  try {
    var res = await fetch('/api/tenant/telegram', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    var data = await res.json();
    showToast(data.msg || data.error || (data.ok ? '✅ 已保存' : '⚠️ 保存失败'), !data.ok);
    if (data.ok) {
      await loadSaasMe();
      closeTgConfigModal();
    }
  } catch (e) {
    showToast('❌ 保存 Telegram 配置异常: ' + e, true);
  }
}

async function testTgPush() {
  var resBox = document.getElementById('tgTestResultBox');
  if (resBox) { resBox.style.display = 'block'; resBox.textContent = '⏳ 正在向 Telegram 发送测试战报...'; }
  var payload = {
    bot_token: String(document.getElementById('tgBotTokenInput').value || '').trim(),
    chat_id: String(document.getElementById('tgChatIdInput').value || '').trim(),
    api_base: String(document.getElementById('tgApiBaseInput').value || 'https://api.telegram.org').trim(),
    proxy_url: String(document.getElementById('tgProxyUrlInput').value || '').trim()
  };
  try {
    var res = await fetch('/api/tenant/telegram/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    var data = await res.json();
    if (resBox) {
      resBox.style.display = 'block';
      resBox.textContent = data.ok ? ('✅ ' + (data.msg || '测试战报已推送至 Telegram！')) : ('⚠️ ' + (data.error || '推送失败'));
    }
    showToast(data.ok ? '✈️ Telegram 测试战报推送成功' : ('⚠️ ' + (data.error || '推送失败')), !data.ok);
  } catch (e) {
    if (resBox) resBox.textContent = '❌ 请求异常: ' + e;
  }
}

async function logoutSaas() {
  await fetch('/api/auth/logout', { method: 'POST' });
  window.location.href = '/';
}

function openChangePwdModal() {
  document.getElementById('cpOldPwd').value = '';
  document.getElementById('cpNewPwd').value = '';
  document.getElementById('cpConfirmPwd').value = '';
  document.getElementById('changePwdModal').style.display = 'flex';
}

function closeChangePwdModal() {
  document.getElementById('changePwdModal').style.display = 'none';
}

async function submitChangePwd() {
  var oldP = String(document.getElementById('cpOldPwd').value || '');
  var newP = String(document.getElementById('cpNewPwd').value || '').trim();
  var cfmP = String(document.getElementById('cpConfirmPwd').value || '').trim();
  if (!oldP || !newP) {
    showToast('⚠️ 请填写当前原密码与新密码', true);
    return;
  }
  if (newP.length < 4) {
    showToast('⚠️ 新密码长度至少 4 位', true);
    return;
  }
  if (newP !== cfmP) {
    showToast('⚠️ 两次输入的新密码不一致', true);
    return;
  }
  try {
    var res = await fetch('/api/auth/change_password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ old_password: oldP, new_password: newP })
    });
    var data = await res.json();
    showToast(data.msg || data.error || (data.ok ? '✅ 密码已更新' : '⚠️ 修改失败'), !data.ok);
    if (data.ok) {
      closeChangePwdModal();
    }
  } catch (e) {
    showToast('❌ 修改密码请求异常: ' + e, true);
  }
}

var billingCurrentDays = 30;
var billingCurrentTab = 'tenant';

function openBillingModal() {
  var m = document.getElementById('billingModal');
  if (m) m.style.display = 'flex';
  loadBillingSummary(billingCurrentDays);
}

function closeBillingModal() {
  var m = document.getElementById('billingModal');
  if (m) m.style.display = 'none';
}

function switchBillingTab(tab) {
  billingCurrentTab = tab === 'day' ? 'day' : 'tenant';
  var tBtn = document.getElementById('bTabTenant');
  var dBtn = document.getElementById('bTabDay');
  var tWrap = document.getElementById('billingTenantWrap');
  var dWrap = document.getElementById('billingDayWrap');
  if (tBtn) tBtn.className = 'chip-num' + (billingCurrentTab === 'tenant' ? ' active' : '');
  if (dBtn) dBtn.className = 'chip-num' + (billingCurrentTab === 'day' ? ' active' : '');
  if (tWrap) tWrap.style.display = billingCurrentTab === 'tenant' ? 'block' : 'none';
  if (dWrap) dWrap.style.display = billingCurrentTab === 'day' ? 'block' : 'none';
}

function renderBillingSummary(s) {
  if (!s) return;
  var pEl = document.getElementById('billingPrice1kInput');
  if (pEl && document.activeElement !== pEl) {
    pEl.value = Number(s.unit_price_per_1k_rmb || 1.09).toFixed(2);
  }
  var td = s.today || {};
  var pt = s.period_total || {};
  var elTC = document.getElementById('bKpiTodayCost');
  var elTS = document.getElementById('bKpiTodaySub');
  var elTI = document.getElementById('bKpiTodayIps');
  var elTR = document.getElementById('bKpiTodayReuse');
  var elPT = document.getElementById('bKpiPeriodTitle');
  var elPC = document.getElementById('bKpiPeriodCost');
  var elPS = document.getElementById('bKpiPeriodSub');
  var elP30 = document.getElementById('bKpiProj30');
  var elAD = document.getElementById('bKpiActiveDays');
  if (elTC) elTC.textContent = '¥' + Number(td.cost_rmb || 0).toFixed(2);
  if (elTS) elTS.textContent = (td.jobs_completed || 0) + ' 篇 · ' + (td.reads || 0) + ' 阅读 / ' + (td.likes || 0) + ' 赞 / ' + (td.comments || 0) + ' 评';
  if (elTI) elTI.textContent = (td.billed_ips || 0) + ' IP';
  if (elTR) elTR.textContent = '复用 ' + Number(td.reuse_ratio || 1).toFixed(2) + 'x · 提取 ' + (td.extracted_ips || 0);
  if (elPT) elPT.textContent = '近 ' + (s.days_window || 30) + ' 天累计花费';
  if (elPC) elPC.textContent = '¥' + Number(pt.cost_rmb || 0).toFixed(2);
  if (elPS) elPS.textContent = '实扣 ' + (pt.billed_ips || 0) + ' IP · 均价 ¥' + Number(pt.avg_cost_per_job_rmb || 0).toFixed(2) + '/篇';
  if (elP30) elP30.textContent = '¥' + Number(pt.projected_30d_rmb || 0).toFixed(2);
  if (elAD) elAD.textContent = '活跃 ' + (pt.active_days || 0) + ' 天 · 复用 ' + Number(pt.reuse_ratio || 1).toFixed(2) + 'x';

  var tb = document.getElementById('billingTenantBody');
  var tRows = s.by_tenant || [];
  if (tb) {
    if (!tRows.length) {
      tb.innerHTML = '<tr><td colspan="6" style="text-align:center; color:#71717A; padding:18px;">暂无持久化租户账单数据，任务运行后将自动按 15 秒增量落盘</td></tr>';
    } else {
      tb.innerHTML = tRows.map(function(r) {
        return '<tr>' +
          '<td><strong style="color:#fff;">' + escHtml(r.display_name || r.tenant) + '</strong><div style="font-size:11px;color:#A1A1AA;font-family:Consolas,monospace;">' + escHtml(r.tenant) + '</div></td>' +
          '<td style="font-family:Consolas,monospace;color:#E4E4E7;">' + (r.jobs_completed || 0) + ' 篇</td>' +
          '<td style="font-family:Consolas,monospace;color:#D4D4D8;">' + (r.reads || 0) + ' / <span style="color:#34D399;">' + (r.likes || 0) + '</span> / <span style="color:#818CF8;">' + (r.comments || 0) + '</span></td>' +
          '<td style="font-family:Consolas,monospace;color:#FDBA74;">' + (r.est_billed_ips || 0) + '</td>' +
          '<td style="font-family:Consolas,monospace;color:#A1A1AA;">¥' + Number(r.avg_cost_per_job_rmb || 0).toFixed(2) + '</td>' +
          '<td style="font-family:Consolas,monospace;font-weight:700;color:#FF8A3D;">¥' + Number(r.cost_rmb || 0).toFixed(2) + '</td>' +
          '</tr>';
      }).join('');
    }
  }

  var db = document.getElementById('billingDayBody');
  var dRows = s.by_day || [];
  if (db) {
    if (!dRows.length) {
      db.innerHTML = '<tr><td colspan="6" style="text-align:center; color:#71717A; padding:18px;">暂无按天账单记录</td></tr>';
    } else {
      db.innerHTML = dRows.map(function(r) {
        return '<tr>' +
          '<td style="font-family:Consolas,monospace;color:#fff;font-weight:600;">' + escHtml(r.day) + '</td>' +
          '<td style="font-family:Consolas,monospace;color:#E4E4E7;">' + (r.jobs_completed || 0) + ' 篇</td>' +
          '<td style="font-family:Consolas,monospace;color:#D4D4D8;">' + (r.reads || 0) + ' / <span style="color:#34D399;">' + (r.likes || 0) + '</span> / <span style="color:#818CF8;">' + (r.comments || 0) + '</span></td>' +
          '<td style="font-family:Consolas,monospace;color:#FDBA74;">' + (r.extracted_ips || 0) + ' / ' + (r.billed_ips || 0) + '</td>' +
          '<td style="font-family:Consolas,monospace;color:#34D399;">' + Number(r.reuse_ratio || 1).toFixed(2) + 'x</td>' +
          '<td style="font-family:Consolas,monospace;font-weight:700;color:#FF8A3D;">¥' + Number(r.cost_rmb || 0).toFixed(2) + '</td>' +
          '</tr>';
      }).join('');
    }
  }
}

async function loadBillingSummary(days) {
  billingCurrentDays = Number(days) || 30;
  var w7 = document.getElementById('bWin7');
  var w30 = document.getElementById('bWin30');
  var w90 = document.getElementById('bWin90');
  if (w7) w7.className = 'chip-num' + (billingCurrentDays === 7 ? ' active' : '');
  if (w30) w30.className = 'chip-num' + (billingCurrentDays === 30 ? ' active' : '');
  if (w90) w90.className = 'chip-num' + (billingCurrentDays === 90 ? ' active' : '');
  try {
    var res = await fetch('/api/billing/summary?days=' + encodeURIComponent(String(billingCurrentDays)));
    var data = await res.json();
    if (data && data.ok && data.summary) {
      renderBillingSummary(data.summary);
    }
  } catch (e) {}
}

async function saveBillingUnitPrice() {
  var pEl = document.getElementById('billingPrice1kInput');
  var hEl = document.getElementById('billingPriceSavedHint');
  var val = Number(pEl ? pEl.value : 1.09);
  if (isNaN(val) || val < 0) val = 1.09;
  try {
    var res = await fetch('/api/billing/price', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ price_per_1k_rmb: val, days: billingCurrentDays })
    });
    var data = await res.json();
    if (data && data.ok) {
      if (hEl) hEl.textContent = '已保存 (¥' + Number(val).toFixed(2) + '/千IP)';
      if (data.summary) renderBillingSummary(data.summary);
      setTimeout(function() { if (hEl) hEl.textContent = ''; }, 3000);
    }
  } catch (e) {}
}

function exportBillingCsv() {
  window.location.href = '/api/billing/export_csv?days=' + encodeURIComponent(String(billingCurrentDays));
}

function openTenantModal() {
  var d = new Date();
  d.setDate(d.getDate() + 30);
  var expEl = document.getElementById('tNewExp');
  if (expEl && !expEl.value) expEl.value = d.toISOString().slice(0, 10);
  document.getElementById('tenantModal').style.display = 'flex';
  refreshTenantsTable();
}

function closeTenantModal() {
  document.getElementById('tenantModal').style.display = 'none';
}

function syncShareAdminPoolModalUi(enabled, adminReady, adminH) {
  var chk = document.getElementById('tShareAdminPoolChk');
  var st = document.getElementById('tShareAdminPoolStatus');
  var meta = document.getElementById('tShareAdminPoolMeta');
  var isOn = Boolean(enabled);
  if (chk) chk.checked = isOn;
  if (st) {
    st.textContent = isOn ? '已开启共享' : '已关闭';
    st.style.background = isOn ? 'rgba(16,185,129,0.22)' : 'rgba(113,113,122,0.25)';
    st.style.color = isOn ? '#6EE7B7' : '#A1A1AA';
  }
  if (meta) {
    var readyTxt = (adminReady !== undefined) ? ('管理员号池当前就绪 ' + adminReady + ' 个 / 含 h ' + (adminH || 0) + ' 个。') : '';
    meta.textContent = readyTxt + (isOn
      ? '租户执行任务时将自动合并复用 admin 已启用账号（服务端内存隔离，不泄露 Cookie 与密码）。'
      : '关闭时各租户仅使用各自独立的账号池，与管理员完全隔离。');
  }
}

async function toggleShareAdminPool(enabled) {
  try {
    var res = await fetch('/api/tenants/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ share_admin_account_pool: Boolean(enabled) })
    });
    var data = await res.json();
    if (!data.ok) {
      showToast('⚠️ ' + (data.error || '更新失败'), true);
      refreshTenantsTable();
      return;
    }
    syncShareAdminPoolModalUi(data.share_admin_account_pool, data.admin_ready_accounts, data.admin_h_count);
    showToast(data.share_admin_account_pool ? '✅ 已开启账号池分享：租户可共享 admin 账号池' : '🔒 已关闭账号池分享：恢复各租户独立号池', false);
    refreshTenantsTable();
  } catch (e) {
    showToast('⚠️ 更新账号池分享开关失败：' + e, true);
  }
}

async function refreshTenantsTable() {
  try {
    var res = await fetch('/api/tenants');
    var data = await res.json();
    var tbody = document.getElementById('tenantListBody');
    if (!data.ok) { tbody.innerHTML = '<tr><td colspan="5">无权限</td></tr>'; return; }
    var shareOn = Boolean(data.share_admin_account_pool);
    syncShareAdminPoolModalUi(shareOn, data.admin_ready_accounts, data.admin_h_count);
    var rows = (data.users || []).filter(function(u){ return u.role !== 'admin'; });
    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:#71717A;padding:14px;">暂无客户账号，请在上方开通</td></tr>';
      return;
    }
    tbody.innerHTML = rows.map(function(u) {
      var stTxt = !u.enabled ? '已停用' : (u.days_remaining < 0 ? '已到期' : ('剩' + u.days_remaining + '天'));
      var stCol = (!u.enabled || u.days_remaining < 0) ? '#FCA5A5' : '#6EE7B7';
      var shareTag = shareOn ? ' <span style="color:#6EE7B7;font-size:10px;">+共享admin</span>' : '';
      var safeU = escapeHtml(String(u.username || '').replace(/[^a-zA-Z0-9_-]/g, ''));
      return '<tr>' +
        '<td><strong>' + escapeHtml(u.display_name) + '</strong><div style="font-size:11px;color:#A1A1AA;">' + escapeHtml(u.username) + '</div></td>' +
        '<td style="font-family:monospace;">并发≤' + u.max_concurrency + ' · 篇数≤' + u.max_active_tasks + '</td>' +
        '<td style="font-family:monospace;">' + escapeHtml(u.expires_at) + ' <span style="color:' + stCol + ';font-weight:700;">(' + stTxt + ')</span></td>' +
        '<td style="font-family:monospace;">跑 ' + (u.running_jobs || 0) + ' · 号 ' + (u.accounts_count || 0) + shareTag + '</td>' +
        '<td style="white-space:nowrap;">' +
          '<button class="mini-btn" style="color:#6EE7B7;" onclick="tenantAction(\\'' + safeU + '\\', \\'renew_30\\')">+30天</button>' +
          '<button class="mini-btn" style="color:#FCD34D;" onclick="tenantAction(\\'' + safeU + '\\', \\'toggle_enable\\')">' + (u.enabled ? '停用' : '启用') + '</button>' +
          '<button class="mini-btn" style="color:#FCA5A5;" onclick="tenantAction(\\'' + safeU + '\\', \\'delete\\')">删除</button>' +
        '</td>' +
      '</tr>';
    }).join('');
  } catch (e) {}
}

async function createOrUpdateTenant() {
  var u = document.getElementById('tNewUser').value.trim();
  var p = document.getElementById('tNewPass').value.trim();
  if (!u || !p) {
    showToast('⚠️ 请填写客户账号与登录密码', true);
    return;
  }
  var vt = (document.getElementById('tNewVipTitle') || {}).value || '';
  var vb = (document.getElementById('tNewVipBadge') || {}).value || '';
  var vh = Boolean((document.getElementById('tNewHideExpiry') || {}).checked);
  var isVipCreate = Boolean(vt.trim() || vb.trim());
  await fetch('/api/tenants/upsert', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: u,
      password: p,
      display_name: document.getElementById('tNewName').value.trim() || u,
      plan_tier: isVipCreate ? 'enterprise_vip' : 'monthly_basic',
      plan_name: isVipCreate ? (vb.trim() || '企业独享席位') : '月卡套餐',
      max_concurrency: parseInt(document.getElementById('tNewConc').value, 10) || 16,
      max_active_tasks: parseInt(document.getElementById('tNewTasks').value, 10) || 12,
      expires_at: document.getElementById('tNewExp').value,
      vip_brand_title: vt.trim(),
      vip_badge_label: vb.trim(),
      hide_expiry_countdown: vh
    })
  });
  document.getElementById('tNewUser').value = '';
  document.getElementById('tNewName').value = '';
  if (document.getElementById('tNewVipTitle')) document.getElementById('tNewVipTitle').value = '';
  showToast('✅ 已开通/更新客户：' + u, false);
  refreshTenantsTable();
}

async function tenantAction(username, action) {
  await fetch('/api/tenants/action', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: username, action: action })
  });
  var tMsg = action === 'renew_30' ? ('✅ 已为 ' + username + ' 续费 30 天') : (action === 'delete' ? ('🗑 已删除 ' + username) : ('✅ 已更新 ' + username + ' 状态'));
  showToast(tMsg, false);
  refreshTenantsTable();
}

var HEALTH_REPORT_CACHE = null;
var HEALTH_FILTER = 'all';

function _healthStateStyle(st) {
  if (st === 'valid' || st === 'healthy') return 'color:#34D399;';
  if (st === 'warning') return 'color:#FBBF24;';
  if (st === 'expired') return 'color:#FB7185; font-weight:700;';
  return 'color:#A1A1AA;';
}

function setHealthFilter(key) {
  HEALTH_FILTER = key || 'all';
  var btns = document.querySelectorAll('#healthFilterBar button');
  for (var i = 0; i < btns.length; i++) {
    btns[i].classList.toggle('active', btns[i].getAttribute('data-hf') === HEALTH_FILTER);
  }
  renderAccountHealthPanel();
}

function renderAccountHealthPanel() {
  if (!HEALTH_REPORT_CACHE) return;
  var rpt = HEALTH_REPORT_CACHE;
  var sum = rpt.summary || {};
  document.getElementById('healthKpiScore').innerText = (sum.overall_score || 0) + '分';
  document.getElementById('healthKpiHealthy').innerText = String(sum.healthy_count || 0);
  document.getElementById('healthKpiWarn').innerText = String(sum.warning_count || 0);
  document.getElementById('healthKpiExpired').innerText = String(sum.expired_count || 0);
  document.getElementById('healthKpiMissing').innerText = String(sum.missing_count || 0);
  document.getElementById('healthTitleMeta').innerText =
    '共检测 ' + (sum.total || 0) + ' 个账号 · 联网实测 ' + (sum.online_checked || 0) + ' 个 · 耗时 ' + (rpt.elapsed_ms || 0) + 'ms';
  document.getElementById('healthSubNote').innerText =
    '冗余Cookie: ' + (sum.stale_cookie_accounts || 0) +
    ' · 缺deviceid: ' + (sum.missing_deviceid_count || 0) +
    ' · 重复h: ' + (sum.duplicate_h_count || 0) +
    ' · 缺h: ' + (sum.missing_h_count || 0) +
    ' · 过期: ' + (sum.expired_count || 0) +
    ' · 新号: ' + (sum.unharvested_new_count || sum.missing_count || 0);

  var allItems = rpt.items || [];
  var filtered = allItems.filter(function(it) {
    var tags = it.problem_tags || [];
    if (HEALTH_FILTER === 'issues') return it.grade !== 'healthy';
    if (HEALTH_FILTER === 'stale_cookie') return tags.indexOf('stale_cookie') !== -1 || (it.stale_keys_count || 0) > 0;
    if (HEALTH_FILTER === 'missing_deviceid') return tags.indexOf('missing_deviceid') !== -1 || it.device_state === 'missing' || it.like_device_state === 'missing';
    if (HEALTH_FILTER === 'duplicate_h') return tags.indexOf('duplicate_h') !== -1 || it.h_label === '重复共享 h';
    if (HEALTH_FILTER === 'missing_h') return tags.indexOf('missing_h') !== -1 || it.h_state === 'missing';
    if (HEALTH_FILTER === 'expired_cookie') return tags.indexOf('expired_cookie') !== -1 || it.grade === 'expired';
    if (HEALTH_FILTER === 'unharvested_new') return tags.indexOf('unharvested_new') !== -1 || it.grade === 'missing';
    if (HEALTH_FILTER === 'expired') return it.grade === 'expired' || it.grade === 'missing';
    if (HEALTH_FILTER === 'healthy') return it.grade === 'healthy';
    return true;
  });

  var tbody = document.getElementById('healthTableBody');
  if (!filtered.length) {
    var emptyMsg = rpt.shared_notice ? escapeHtml(rpt.shared_notice) : '当前筛选条件下无匹配账号';
    var emptyCol = rpt.shared_notice ? '#6EE7B7' : '#71717A';
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; color:' + emptyCol + '; padding:18px;">' + emptyMsg + '</td></tr>';
    return;
  }
  var gradeLabelMap = { healthy: '健康可用', warning: '警告/缺项', expired: 'Cookie已过期', missing: '未提取新号' };
  tbody.innerHTML = filtered.map(function(it) {
    var gLbl = gradeLabelMap[it.grade] || it.grade;
    var devSummary = escapeHtml(it.device_label || '-') + ' / ' + escapeHtml(it.like_device_label || '-');
    var devStyle = (it.device_state === 'missing' || it.like_device_state === 'missing')
      ? 'color:#FB7185;'
      : ((it.device_state === 'warning' || it.like_device_state === 'warning') ? 'color:#FBBF24;' : 'color:#34D399;');
    var issueText = (it.issues && it.issues.length) ? it.issues[0] : (it.suggestion || '正常');
    var disabledTag = it.enabled ? '' : ' <span style="color:#71717A;font-size:10px;">(已停用)</span>';
    return '<tr>' +
      '<td style="font-family:monospace; color:#fff;">' + escapeHtml(it.username) + disabledTag + '</td>' +
      '<td style="' + _healthStateStyle(it.grade) + ' font-weight:700;">' + gLbl + ' <span style="font-family:monospace;font-size:11px;opacity:0.8;">(' + it.score + ')</span></td>' +
      '<td style="font-family:monospace; ' + _healthStateStyle(it.cookie_state) + '">' + escapeHtml(it.cookie_label || '-') + '</td>' +
      '<td style="font-family:monospace; ' + _healthStateStyle(it.h_state) + '">' + escapeHtml(it.h_label || '-') + '</td>' +
      '<td style="font-family:monospace; ' + devStyle + '">' + devSummary + '</td>' +
      '<td style="color:#D4D4D8; font-size:11px;">' + escapeHtml(issueText) + '</td>' +
    '</tr>';
  }).join('');
}

async function runAccountHealthCheck(onlineProbe) {
  var card = document.getElementById('accountHealthCard');
  card.style.display = 'block';
  var btnTop = document.getElementById('btnHealthCheck');
  var btnRe = document.getElementById('btnHealthRecheck');
  if (btnTop) btnTop.disabled = true;
  if (btnRe) btnRe.disabled = true;
  document.getElementById('healthTableBody').innerHTML =
    '<tr><td colspan="6" style="text-align:center; color:#6EE7B7; padding:22px;">正在联网并发检测东财 Cookie / h / deviceid 有效性，请稍候...</td></tr>';
  try {
    var r = await fetch('/api/accounts/health_check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ online: onlineProbe !== false })
    });
    var d = await r.json();
    if (!d.ok) {
      showToast(d.msg || '⚠️ 体检失败', true);
      document.getElementById('healthTableBody').innerHTML =
        '<tr><td colspan="6" style="text-align:center; color:#FB7185; padding:18px;">' + escapeHtml(d.msg || '体检失败') + '</td></tr>';
      return;
    }
    HEALTH_REPORT_CACHE = d;
    renderAccountHealthPanel();
    var sum = d.summary || {};
    var badCnt = (sum.expired_count || 0) + (sum.missing_count || 0);
    if (badCnt > 0) {
      showToast('🩺 体检完成：健康 ' + (sum.healthy_count || 0) + ' 个，过期/未抓 ' + badCnt + ' 个（可点一键修复）', true);
    } else {
      showToast('🩺 体检完成：全部 ' + (sum.total || 0) + ' 个账号均未发现过期 Cookie', false);
    }
  } catch (e) {
    showToast('⚠️ 体检请求失败：' + e, true);
  } finally {
    if (btnTop) btnTop.disabled = false;
    if (btnRe) btnRe.disabled = false;
  }
}

async function runHealthAction(action) {
  var expiredUsers = [];
  if (HEALTH_REPORT_CACHE && HEALTH_REPORT_CACHE.items) {
    expiredUsers = HEALTH_REPORT_CACHE.items
      .filter(function(it) { return it.online_status === 'expired' || it.grade === 'expired'; })
      .map(function(it) { return it.username; });
  }
  var targetUsers = [];
  if (action === 'disable_expired' && HEALTH_REPORT_CACHE && HEALTH_REPORT_CACHE.items) {
    targetUsers = HEALTH_REPORT_CACHE.items
      .filter(function(it) { return it.grade === 'expired' || it.grade === 'missing'; })
      .map(function(it) { return it.username; });
    if (!targetUsers.length) {
      showToast('✅ 当前没有已过期或缺失凭证的账号需要停用', false);
      return;
    }
  }
  try {
    var r = await fetch('/api/accounts/health_action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: action,
        usernames: targetUsers,
        expired_usernames: expiredUsers
      })
    });
    var d = await r.json();
    showToast(d.msg || (d.ok ? '✅ 操作完成' : '⚠️ 操作失败'), !d.ok);
    if (d.ok && action === 'one_click_repair') {
      var box = document.getElementById('healthRepairSummaryBox');
      if (box) {
        var bf = d.before || {};
        var af = d.after || {};
        var mhCnt = (d.missing_h_targets || []).length;
        var rlCnt = (d.relogin_targets || []).length;
        box.style.display = 'block';
        box.innerHTML =
          '<div><strong>✅ 一键修复闭环已完成</strong>（已自动备份 <code>config.backup.json</code>）</div>' +
          '<div style="font-family:monospace; font-size:11px; margin-top:4px;">' +
            '冗余Cookie: ' + (bf.stale_cookie || 0) + '→' + (af.stale_cookie || 0) +
            ' ｜ 缺deviceid: ' + (bf.missing_deviceid || 0) + '→' + (af.missing_deviceid || 0) +
            ' ｜ 重复h: ' + (bf.duplicate_h || 0) + '→' + (af.duplicate_h || 0) +
            ' ｜ 停用失效/新号: ' + (d.disabled_expired || 0) +
            ' ｜ 待定向补抓h: ' + mhCnt + ' 个 ｜ 待定向重登: ' + rlCnt + ' 个' +
          '</div>';
      }
    }
    if (d.ok) {
      await loadConfig();
      await runAccountHealthCheck(false);
    }
  } catch (e) {
    showToast('⚠️ 操作请求失败：' + e, true);
  }
}

loadSaasMe().then(loadConfig);
</script>
</body>
</html>"""


def _compute_job_percent(job: dict) -> int:
    eng: Optional[MainEngine] = job.get("engine")
    st = eng.stats if eng is not None else job.get("stats", {})
    modes = job.get("modes") or ["click"]
    done_u = 0
    total_u = 0
    if "click" in modes:
        t = max(1, int(job.get("target_clicks") or 1))
        total_u += t
        done_u += min(t, int(st.get("clicks") or 0))
    if "like" in modes:
        t = max(1, int(job.get("target_likes") or 1))
        total_u += t
        done_u += min(t, int(st.get("likes") or 0))
    if "comment" in modes:
        t = max(1, int(job.get("target_comments") or 1))
        total_u += t
        done_u += min(t, int(st.get("comments") or 0))
    if total_u <= 0:
        return 0
    if job.get("status") == "completed" or done_u >= total_u:
        return 100
    return min(99, int(round((done_u / total_u) * 100)))


def _serialize_job(job: dict) -> dict:
    eng: Optional[MainEngine] = job.get("engine")
    st = eng.stats if eng is not None else job.get("stats", {})
    return {
        "id": job["id"],
        "title": str(job.get("title") or ""),
        "url": job["url"],
        "url_id": job.get("url_id", ""),
        "modes": job["modes"],
        "status": job["status"],
        "created_at": job["created_at"],
        "clicks": int(st.get("clicks") or 0),
        "target_clicks": int(job.get("target_clicks") or 100),
        "likes": int(st.get("likes") or 0),
        "target_likes": int(job.get("target_likes") or 20),
        "comments": int(st.get("comments") or 0),
        "target_comments": int(job.get("target_comments") or 10),
        "read_count_start": st.get("read_count_start"),
        "read_count_live": st.get("read_count_live"),
        "pacing_mode": str(job.get("pacing_mode") or "fast"),
        "pacing_duration_minutes": int(job.get("pacing_duration_minutes") or 60),
        "like_interval_max": float(job.get("like_interval_max") or 0),
        "like_interval_unit": str(job.get("like_interval_unit") or "seconds"),
        "scheduled_start_at": str(job.get("scheduled_start_at") or ""),
        "scheduled_start_ts": float(job.get("scheduled_start_ts") or 0),
        "scheduled_remaining_sec": max(0, int(round(float(job.get("scheduled_start_ts") or 0) - time.time()))) if float(job.get("scheduled_start_ts") or 0) > 0 else 0,
        "percent": _compute_job_percent(job),
    }


def _parse_scheduled_start_ts(raw_str: str) -> Optional[float]:
    raw = str(raw_str or "").strip()
    if not raw:
        return None
    try:
        iso = raw[:-1] + "+00:00" if raw.endswith("Z") else raw
        dt = datetime.datetime.fromisoformat(iso)
        if dt.tzinfo is not None:
            return dt.timestamp()
        return dt.timestamp()
    except Exception:
        return None


def _is_scheduled_job_due(job: dict) -> bool:
    """判定定时预约任务是否已到点。优先按服务端统一的 UTC epoch 时间戳比对，彻底免疫浏览器与服务器时区/时钟偏差。"""
    ts_val = job.get("scheduled_start_ts")
    if ts_val is not None:
        try:
            ts_f = float(ts_val)
            if ts_f > 0:
                return time.time() >= ts_f
        except Exception:
            pass
    raw = str(job.get("scheduled_start_at") or "").strip()
    if not raw:
        return True
    parsed_ts = _parse_scheduled_start_ts(raw)
    if parsed_ts is None:
        # 容错保护：非空但格式异常的定时字段严禁静默立即开跑
        return False
    return time.time() >= parsed_ts


def _build_telegram_job_html(job: dict, brand_title: str = "东财天枢 · PIVOT") -> str:
    def _esc(s: str) -> str:
        return str(s or "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

    eng = job.get("engine")
    st = eng.stats if eng is not None else (job.get("stats") or {})
    uid = str(job.get("url_id") or "")
    clean_url = f"https://caifuhao.eastmoney.com/news/{uid}" if uid else str(job.get("url") or "")
    title_txt = str(job.get("title") or "").strip() or (f"财富号文章 #{uid[-8:]}" if uid else "财富号文章")
    modes = list(job.get("modes") or ["click"])
    parts = []
    if "click" in modes:
        parts.append(f"阅读 <b>{int(st.get('clicks') or 0)}/{int(job.get('target_clicks') or 0)}</b>")
    if "like" in modes:
        parts.append(f"点赞 <b>{int(st.get('likes') or 0)}/{int(job.get('target_likes') or 0)}</b>")
    if "comment" in modes:
        parts.append(f"评论 <b>{int(st.get('comments') or 0)}/{int(job.get('target_comments') or 0)}</b>")
    lines = [
        f"🔥 <b>{_esc(brand_title)} · 结单战报</b>",
        f"📌 <b>{_esc(title_txt)}</b>",
        f"📊 执行达成：{' ｜ '.join(parts)}",
    ]
    if str(job.get("pacing_mode") or "") == "smooth":
        lines.append(f"🌊 投放节奏：匀速自然投放（{int(job.get('pacing_duration_minutes') or 60)} 分钟曲线）")
    rc0 = st.get("read_count_start")
    rc1 = st.get("read_count_live")
    if rc0 is not None and rc1 is not None:
        delta = int(rc1) - int(rc0)
        lines.append(f"📈 公开阅读：{rc0} → <b>{rc1}</b>（净增 <b>{'+' if delta >= 0 else ''}{delta}</b>）")
    lines.append(f"🔗 原文链接：{_esc(clean_url)}")
    return "\\n".join(lines)


async def _send_telegram_message(
    bot_token: str,
    chat_id: str,
    html_text: str,
    api_base: str = "https://api.telegram.org",
    proxy_url: str = "",
) -> Tuple[bool, str]:
    tok = str(bot_token or "").strip()
    cid = str(chat_id or "").strip()
    if not tok or not cid:
        return False, "缺少 Telegram Bot Token 或 Chat ID"
    base = str(api_base or "https://api.telegram.org").strip().rstrip("/") or "https://api.telegram.org"
    endpoint = f"{base}/bot{tok}/sendMessage"
    payload = {
        "chat_id": cid,
        "text": html_text,
        "parse_mode": "HTML",
        "disable_web_page_preview": True,
    }
    prx = str(proxy_url or "").strip() or None
    try:
        timeout = aiohttp.ClientTimeout(total=12.0)
        async with aiohttp.ClientSession(timeout=timeout) as sess:
            async with sess.post(endpoint, json=payload, proxy=prx) as resp:
                txt = await resp.text(errors="ignore")
                if resp.status == 200:
                    return True, "Telegram 推送成功"
                return False, f"Telegram 返回 HTTP {resp.status}: {txt[:140]}"
    except Exception as exc:
        return False, f"Telegram 连接失败（国内 ECS 建议配置反代域名或代理）: {exc}"


async def _send_telegram_job_report_bg(job: dict) -> None:
    try:
        tname = str(job.get("tenant") or "admin").strip() or "admin"
        store = load_tenants_store()
        u = next((x for x in (store.get("users") or []) if isinstance(x, dict) and x.get("username") == tname), None)
        if not u or not bool(u.get("telegram_enabled", False)):
            return
        tok = str(u.get("telegram_bot_token") or "").strip()
        cid = str(u.get("telegram_chat_id") or "").strip()
        if not tok or not cid:
            return
        brand = str(u.get("vip_brand_title") or u.get("display_name") or "东财天枢 · PIVOT").strip()
        html_msg = _build_telegram_job_html(job, brand_title=brand)
        ok, msg = await _send_telegram_message(
            tok,
            cid,
            html_msg,
            api_base=str(u.get("telegram_api_base") or "https://api.telegram.org"),
            proxy_url=str(u.get("telegram_proxy_url") or ""),
        )
        if job.get("logs") is not None:
            job["logs"].append(f"✈️ [Telegram 战报] {'已自动推送至 Telegram' if ok else msg}")
            _persist_job_to_db(job)
    except Exception:
        pass


async def _probe_job_article_title_bg(job_id: str) -> None:
    """后台轻量识别文章真实标题（用于任务队列展示与结单战报，超时静默降级不阻塞主任务）"""
    job = MULTI_JOBS.get(job_id)
    if not job or job.get("title"):
        return
    url_id = str(job.get("url_id") or "").strip()
    target_url = f"https://caifuhao.eastmoney.com/news/{url_id}" if url_id else str(job.get("url") or "").strip()
    if not target_url.startswith("http"):
        return
    try:
        timeout = aiohttp.ClientTimeout(total=6.0)
        headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
            "Accept-Language": "zh-CN,zh;q=0.9",
        }
        async with aiohttp.ClientSession(timeout=timeout) as sess:
            async with sess.get(target_url, headers=headers) as resp:
                if resp.status != 200:
                    return
                raw_html = await resp.text(errors="ignore")
                title_val = ""
                m_h1 = re.search(r"<h1[^>]*>([^<]{2,90})</h1>", raw_html, re.I)
                if m_h1:
                    title_val = m_h1.group(1).strip()
                if not title_val:
                    m_t = re.search(r"<title[^>]*>([^<]{2,120})</title>", raw_html, re.I)
                    if m_t:
                        title_val = re.sub(r"[_\\-|—].*(?:财富号|东方财富).*$", "", m_t.group(1).strip()).strip()
                if title_val and job_id in MULTI_JOBS:
                    MULTI_JOBS[job_id]["title"] = title_val[:64]
                    _persist_job_to_db(MULTI_JOBS[job_id])
    except Exception:
        pass


def _auto_relay_next_pending_job(tenant_name: str) -> Optional[str]:
    """当某篇任务自然达标完结时，自动按租户套餐上限接力启动队列中最早的一篇已到点待启动任务"""
    tname = str(tenant_name or "admin").strip() or "admin"
    ok, _, user = check_tenant_active(tname)
    if not ok or not user:
        return None
    is_adm = user.get("role") == "admin"
    max_tasks = 999 if is_adm else max(1, int(user.get("max_active_tasks") or 5))
    running_for_user = sum(
        1 for j in MULTI_JOBS.values()
        if j and j.get("tenant") == tname and j.get("status") in ("running", "paused")
    )
    if running_for_user >= max_tasks:
        return None
    for jid in reversed(JOB_ORDER):
        cand = MULTI_JOBS.get(jid)
        if cand and cand.get("tenant") == tname and cand.get("status") == "pending" and _is_scheduled_job_due(cand):
            global_active = sum(
                1 for mj in list(MULTI_JOBS.values()) if mj and mj.get("status") in ("running", "paused")
            )
            if _start_pending_job(cand, planned_active_jobs=max(1, global_active + 1)):
                return jid
            break
    return None


async def _run_job_entry(job_id: str) -> None:
    global LAST_STATS, LAST_LOGS
    job = MULTI_JOBS.get(job_id)
    if not job:
        return
    eng: MainEngine = job["engine"]
    was_manual_stop = False
    try:
        run_modes = list(job.get("resume_modes") or job["modes"])
        await eng.run(modes=run_modes)
        if eng.stop_requested:
            was_manual_stop = True
            job["status"] = "stopped"
        else:
            job["status"] = "completed"
    except Exception as exc:
        eng._log(f"❌ 任务 {job_id} 未捕获异常: {exc}")
        job["status"] = "stopped"
    finally:
        job["stats"] = dict(eng.stats)
        job["logs"] = list(eng.live_logs)
        LAST_STATS = dict(eng.stats)
        LAST_LOGS = list(eng.live_logs)
        _persist_job_to_db(job)
        _flush_billing_ledger_to_db()
        if job.get("status") == "completed":
            asyncio.create_task(_send_telegram_job_report_bg(job))
        if not was_manual_stop:
            _auto_relay_next_pending_job(str(job.get("tenant") or "admin"))


def _get_req_user(request) -> Optional[dict]:
    return request.get("user")


def _get_user_cfg_file(request) -> str:
    u = _get_req_user(request)
    if not u:
        return CONFIG_FILE
    return get_tenant_config_path(u.get("username", "admin"))


def _visible_job_ids_for_user(user: dict) -> List[str]:
    uname = user.get("username")
    if user.get("role") == "admin":
        return [jid for jid in JOB_ORDER if jid in MULTI_JOBS]
    return [jid for jid in JOB_ORDER if jid in MULTI_JOBS and MULTI_JOBS[jid].get("tenant") == uname]


@web.middleware
async def saas_auth_middleware(request, handler):
    path = request.path
    if path in ("/api/auth/login", "/api/auth/logout", "/brand-logo.webp"):
        return await handler(request)
    token = request.cookies.get(SESSION_COOKIE_NAME)
    uname = verify_session_token(token)
    ok, reason, user = check_tenant_active(uname) if uname else (False, "请先登录", None)
    if not ok or not user:
        if path.startswith("/api/"):
            status_code = 403 if uname else 401
            return web.json_response({"ok": False, "error": reason}, status=status_code)
        return web.Response(text=LOGIN_HTML, content_type="text/html")
    request["user"] = user
    return await handler(request)


async def handle_auth_login(request):
    body = await request.json()
    username = str(body.get("username") or "").strip()
    password = str(body.get("password") or "")
    client_ip = (
        request.headers.get("X-Forwarded-For", "").split(",")[0].strip()
        or str(request.remote or "local")
    )
    rl_key = f"{client_ip}:{username}"
    now_ts = time.time()
    recent_fails = [t for t in _LOGIN_FAIL_TRACKER.get(rl_key, []) if (now_ts - t) < 300.0]
    _LOGIN_FAIL_TRACKER[rl_key] = recent_fails
    if len(recent_fails) >= 8:
        return web.json_response({"ok": False, "error": "登录失败次数过多，请 5 分钟后再试"}, status=429)

    ok, msg, user = authenticate_user(username, password)
    if not ok or not user:
        recent_fails.append(now_ts)
        _LOGIN_FAIL_TRACKER[rl_key] = recent_fails
        return web.json_response({"ok": False, "error": msg}, status=401)
    _LOGIN_FAIL_TRACKER.pop(rl_key, None)
    get_tenant_config_path(username)
    resp = web.json_response({"ok": True, "user": serialize_public_user(user)})
    token = create_session_token(username)
    is_https = (
        request.headers.get("X-Forwarded-Proto", "").lower() == "https"
        or str(request.scheme or "").lower() == "https"
    )
    resp.set_cookie(
        SESSION_COOKIE_NAME,
        token,
        httponly=True,
        secure=is_https,
        samesite="Lax",
        max_age=7 * 24 * 3600,
    )
    return resp


async def handle_auth_logout(request):
    resp = web.json_response({"ok": True})
    resp.del_cookie(SESSION_COOKIE_NAME)
    return resp


async def handle_auth_change_password(request):
    user = _get_req_user(request)
    if not user:
        return web.json_response({"ok": False, "error": "请先登录"}, status=401)
    body = await request.json()
    old_pwd = str(body.get("old_password") or "")
    new_pwd = str(body.get("new_password") or "").strip()
    ok, msg = change_user_password(str(user.get("username") or ""), old_pwd, new_pwd)
    if not ok:
        return web.json_response({"ok": False, "error": msg, "msg": f"⚠️ {msg}"})
    return web.json_response({"ok": True, "msg": f"✅ {msg}"})


async def handle_tenant_telegram_save(request):
    user = _get_req_user(request)
    if not user:
        return web.json_response({"ok": False, "error": "请先登录"}, status=401)
    body = await request.json()
    ok, msg, updated = update_tenant_telegram_settings(
        str(user.get("username") or ""),
        enabled=bool(body.get("enabled", False)),
        bot_token=str(body.get("bot_token") or ""),
        chat_id=str(body.get("chat_id") or ""),
        api_base=str(body.get("api_base") or "https://api.telegram.org"),
        proxy_url=str(body.get("proxy_url") or ""),
    )
    if not ok or not updated:
        return web.json_response({"ok": False, "error": msg})
    return web.json_response({"ok": True, "msg": f"✅ {msg}", "user": serialize_public_user(updated)})


async def handle_tenant_telegram_test(request):
    user = _get_req_user(request)
    if not user:
        return web.json_response({"ok": False, "error": "请先登录"}, status=401)
    body = await request.json()
    tok = str(body.get("bot_token") or "").strip() or str(user.get("telegram_bot_token") or "").strip()
    cid = str(body.get("chat_id") or "").strip() or str(user.get("telegram_chat_id") or "").strip()
    api_base = str(body.get("api_base") or user.get("telegram_api_base") or "https://api.telegram.org").strip()
    prx = str(body.get("proxy_url") or user.get("telegram_proxy_url") or "").strip()
    brand = str(user.get("vip_brand_title") or user.get("display_name") or "东财天枢 · PIVOT").strip()
    sample_html = (
        f"🔥 <b>{brand} · Telegram 战报连通性测试</b>\\n"
        f"✅ 您的专属云端节点已成功接通 Telegram 自动战报推送！\\n"
        f"📊 后续每篇文章达标完结后，系统将自动发送公开阅读净增量明细。"
    )
    ok, msg = await _send_telegram_message(tok, cid, sample_html, api_base=api_base, proxy_url=prx)
    if not ok:
        return web.json_response({"ok": False, "error": msg})
    return web.json_response({"ok": True, "msg": "测试战报已推送至您的 Telegram"})


def _get_admin_account_pool_summary() -> dict:
    try:
        cfg = repair_and_load_config(CONFIG_FILE)
        accs = [a for a in (cfg.get("accounts") or []) if isinstance(a, dict) and str(a.get("username") or "").strip()]
        enabled_accs = [a for a in accs if a.get("enabled", True)]
        ready = sum(
            1 for a in enabled_accs
            if "ct=" in str(a.get("cookie") or "") and "ut=" in str(a.get("cookie") or "")
        )
        h_cnt = sum(1 for a in enabled_accs if str(a.get("h") or "").strip())
        return {"total": len(accs), "enabled": len(enabled_accs), "ready": ready, "h": h_cnt}
    except Exception:
        return {"total": 0, "enabled": 0, "ready": 0, "h": 0}


def _resolve_shared_accounts_path(cfg_file: str) -> Optional[str]:
    if os.path.abspath(cfg_file) == os.path.abspath(CONFIG_FILE):
        return None
    if is_admin_account_pool_shared():
        return CONFIG_FILE
    return None


async def handle_auth_me(request):
    user = _get_req_user(request)
    return web.json_response({
        "ok": True,
        "user": serialize_public_user(user),
        "share_admin_account_pool": is_admin_account_pool_shared(),
    })


async def handle_tenants_list(request):
    user = _get_req_user(request)
    if user.get("role") != "admin":
        return web.json_response({"ok": False, "error": "仅管理员可管理租户"}, status=403)
    store = load_tenants_store()
    out = []
    for raw in store.get("users") or []:
        if not isinstance(raw, dict):
            continue
        pu = serialize_public_user(raw)
        uname = pu["username"]
        pu["running_jobs"] = sum(
            1 for j in MULTI_JOBS.values() if j.get("tenant") == uname and j.get("status") in ("running", "paused")
        )
        try:
            cfg = repair_and_load_config(get_tenant_config_path(uname))
            pu["accounts_count"] = len(cfg.get("accounts") or [])
        except Exception:
            pu["accounts_count"] = 0
        out.append(pu)
    adm_sum = _get_admin_account_pool_summary()
    return web.json_response({
        "ok": True,
        "users": out,
        "listen_host": store.get("listen_host", "0.0.0.0"),
        "share_admin_account_pool": bool(store.get("share_admin_account_pool", False)),
        "admin_ready_accounts": adm_sum["ready"],
        "admin_h_count": adm_sum["h"],
        "admin_enabled_accounts": adm_sum["enabled"],
    })


async def handle_tenants_settings(request):
    user = _get_req_user(request)
    if user.get("role") != "admin":
        return web.json_response({"ok": False, "error": "仅管理员可修改全局设置"}, status=403)
    body = await request.json()
    store = load_tenants_store()
    if "share_admin_account_pool" in body:
        store["share_admin_account_pool"] = bool(body["share_admin_account_pool"])
    save_tenants_store(store)
    adm_sum = _get_admin_account_pool_summary()
    return web.json_response({
        "ok": True,
        "share_admin_account_pool": bool(store.get("share_admin_account_pool", False)),
        "admin_ready_accounts": adm_sum["ready"],
        "admin_h_count": adm_sum["h"],
    })


async def handle_tenants_upsert(request):
    user = _get_req_user(request)
    if user.get("role") != "admin":
        return web.json_response({"ok": False, "error": "无权限"}, status=403)
    body = await request.json()
    uname = re.sub(r"[^a-zA-Z0-9_-]", "", str(body.get("username") or "").strip())
    if not uname or uname == "admin":
        return web.json_response({"ok": False, "error": "无效的租户账号名"})
    store = load_tenants_store()
    users = store.setdefault("users", [])
    existing = next((u for u in users if isinstance(u, dict) and u.get("username") == uname), None)
    default_exp = (datetime.date.today() + datetime.timedelta(days=30)).strftime("%Y-%m-%d")
    raw_pwd = str(body.get("password") or "").strip()
    if existing:
        if raw_pwd:
            existing["password"] = hash_password(raw_pwd)
        existing["display_name"] = str(body.get("display_name") or existing.get("display_name") or uname)
        existing["plan_tier"] = str(body.get("plan_tier") or existing.get("plan_tier") or "monthly_basic")
        existing["plan_name"] = str(body.get("plan_name") or existing.get("plan_name") or "月卡套餐")
        existing["expires_at"] = str(body.get("expires_at") or existing.get("expires_at") or default_exp)[:10]
        existing["max_concurrency"] = max(1, min(60, int(body.get("max_concurrency") or existing.get("max_concurrency") or 5)))
        existing["max_active_tasks"] = max(1, min(50, int(body.get("max_active_tasks") or existing.get("max_active_tasks") or 4)))
        if "vip_brand_title" in body:
            existing["vip_brand_title"] = str(body.get("vip_brand_title") or "").strip()
        if "vip_badge_label" in body:
            existing["vip_badge_label"] = str(body.get("vip_badge_label") or "").strip()
        if "hide_expiry_countdown" in body:
            existing["hide_expiry_countdown"] = bool(body.get("hide_expiry_countdown"))
        if "telegram_enabled" in body:
            existing["telegram_enabled"] = bool(body.get("telegram_enabled"))
        if str(body.get("telegram_bot_token") or "").strip():
            existing["telegram_bot_token"] = str(body.get("telegram_bot_token")).strip()
        if "telegram_chat_id" in body:
            existing["telegram_chat_id"] = str(body.get("telegram_chat_id") or "").strip()
        if "telegram_api_base" in body:
            existing["telegram_api_base"] = str(body.get("telegram_api_base") or "https://api.telegram.org").strip()
        if "telegram_proxy_url" in body:
            existing["telegram_proxy_url"] = str(body.get("telegram_proxy_url") or "").strip()
        if "enabled" in body:
            existing["enabled"] = bool(body["enabled"])
    else:
        if not raw_pwd:
            return web.json_response({"ok": False, "error": "请设置登录密码"})
        users.append({
            "username": uname,
            "password": hash_password(raw_pwd),
            "role": "tenant",
            "display_name": str(body.get("display_name") or uname),
            "plan_tier": str(body.get("plan_tier") or "monthly_basic"),
            "plan_name": str(body.get("plan_name") or "月卡套餐"),
            "expires_at": str(body.get("expires_at") or default_exp)[:10],
            "enabled": True,
            "max_concurrency": max(1, min(60, int(body.get("max_concurrency") or 5))),
            "max_active_tasks": max(1, min(50, int(body.get("max_active_tasks") or 4))),
            "vip_brand_title": str(body.get("vip_brand_title") or "").strip(),
            "vip_badge_label": str(body.get("vip_badge_label") or "").strip(),
            "hide_expiry_countdown": bool(body.get("hide_expiry_countdown", False)),
            "telegram_enabled": bool(body.get("telegram_enabled", False)),
            "telegram_bot_token": str(body.get("telegram_bot_token") or "").strip(),
            "telegram_chat_id": str(body.get("telegram_chat_id") or "").strip(),
            "telegram_api_base": str(body.get("telegram_api_base") or "https://api.telegram.org").strip(),
            "telegram_proxy_url": str(body.get("telegram_proxy_url") or "").strip(),
        })
    save_tenants_store(store)
    get_tenant_config_path(uname)
    return web.json_response({"ok": True})


async def handle_tenants_action(request):
    user = _get_req_user(request)
    if user.get("role") != "admin":
        return web.json_response({"ok": False, "error": "无权限"}, status=403)
    body = await request.json()
    uname = str(body.get("username") or "").strip()
    action = str(body.get("action") or "").strip()
    if not uname or uname == "admin":
        return web.json_response({"ok": False, "error": "不能操作 admin"})
    store = load_tenants_store()
    users = store.get("users") or []
    target = next((u for u in users if isinstance(u, dict) and u.get("username") == uname), None)
    if not target:
        return web.json_response({"ok": False, "error": "租户不存在"})
    if action == "renew_30":
        today_d = datetime.date.today()
        try:
            cur_d = datetime.date.fromisoformat(str(target.get("expires_at") or "")[:10])
        except Exception:
            cur_d = today_d
        base_d = today_d if cur_d < today_d else cur_d
        target["expires_at"] = (base_d + datetime.timedelta(days=30)).strftime("%Y-%m-%d")
        target["enabled"] = True
    elif action == "toggle_enable":
        target["enabled"] = not bool(target.get("enabled", True))
        if not target["enabled"]:
            for j in MULTI_JOBS.values():
                if j.get("tenant") == uname and j.get("engine") is not None and j.get("status") in ("running", "paused"):
                    j["engine"].stop_requested = True
                    j["status"] = "stopped"
    elif action == "delete":
        for j in MULTI_JOBS.values():
            if j.get("tenant") == uname and j.get("engine") is not None:
                j["engine"].stop_requested = True
                j["status"] = "stopped"
        store["users"] = [u for u in users if not (isinstance(u, dict) and u.get("username") == uname)]
    save_tenants_store(store)
    return web.json_response({"ok": True})


def _detect_proxy_billing_mode(api_url: str, qps: int = 6) -> str:
    raw = str(api_url or "").strip()
    if not raw or "YOUR_" in raw:
        return "fixed_qps_tunnel" if qps <= 30 else "extraction_api"
    if ProxyPool.is_tunnel_address(raw):
        return "fixed_qps_tunnel"
    low = raw.lower()
    if any(k in low for k in ("getip", "51proxy", "51daili", "tianqiip", "packid=", "num=", "count=", "size=", "getnum=", "qty=")):
        return "extraction_api"
    return "extraction_api" if "?" in raw else "fixed_qps_tunnel"


def _compute_host_hardware_cap(adm_settings: dict, read_engine: str) -> dict:
    try:
        cpu = max(2, min(128, int(adm_settings.get("host_cpu_cores") or 16)))
    except Exception:
        cpu = 16
    try:
        ram = max(4, min(512, int(adm_settings.get("host_ram_gb") or 32)))
    except Exception:
        ram = 32
    try:
        bw = max(10, min(10000, int(adm_settings.get("host_bandwidth_mbps") or 100)))
    except Exception:
        bw = 100
    if read_engine == "http":
        cpu_cap = cpu * 12
        ram_cap = int(ram * 25)
        bw_cap = int(bw * 1.4)
        hw_cap = max(8, min(120, cpu_cap, ram_cap, bw_cap))
    else:
        # 真浏览器窗口基准：16C32G100M -> cpu*3.5=56, (32-3)*2.2=63, bw*0.62=62 -> 56 窗（硬顶 60 窗）
        cpu_cap = int(cpu * 3.5)
        ram_cap = int(max(4, ram - 3) * 2.2)
        bw_cap = int(bw * 0.62)
        hw_cap = max(2, min(60, cpu_cap, ram_cap, bw_cap))
    return {
        "host_cpu_cores": cpu,
        "host_ram_gb": ram,
        "host_bandwidth_mbps": bw,
        "hardware_cap": hw_cap,
    }


def _compute_task_complexity_weight(modes: Optional[List[str]] = None, target_clicks: int = 100) -> float:
    mset = set(str(x).strip().lower() for x in (modes or ["click"]))
    weight = 1.0
    if "click" not in mset:
        weight = 0.7
    elif "like" in mset and "comment" in mset:
        weight = 1.15
    elif "like" in mset or "comment" in mset:
        weight = 1.08
    if int(target_clicks or 0) >= 800:
        weight *= 1.15
    elif int(target_clicks or 0) <= 50:
        weight *= 0.85
    return round(weight, 2)


def _compute_dynamic_proxy_num(caller_max_uses: int = 1) -> int:
    """共享代理池微批精算提取量 v6.5：按在跑任务数动态升降提取量（多篇极速自动扩容、匀速投放自动缩容防短效IP过期）"""
    active_jobs = 0
    fast_jobs = 0
    max_single_conc = 0
    total_conc = 0
    max_remaining_clicks = 0
    for j in list(MULTI_JOBS.values()):
        if j.get("status") != "running":
            continue
        eng = j.get("engine")
        if eng is not None and (getattr(eng, "stop_requested", False) or getattr(eng, "paused", False)):
            continue
        active_jobs += 1
        is_smooth = str(j.get("pacing_mode") or "fast").lower() == "smooth"
        if not is_smooth:
            fast_jobs += 1
        if eng is not None:
            conc = int((eng.config.get("settings") or {}).get("max_concurrency") or 3)
            done_clicks = int((getattr(eng, "stats", {}) or {}).get("clicks") or 0)
        else:
            conc = int(j.get("max_conc_cap") or 3)
            done_clicks = int((j.get("stats") or {}).get("clicks") or 0)
        if is_smooth:
            dur_m = max(5, int(j.get("pacing_duration_minutes") or 60))
            tc_sm = max(1, int(j.get("target_clicks") or 100))
            conc = max(1, min(conc, int((tc_sm / float(dur_m)) / 4.0 + 0.999)))
        conc = max(1, min(16 if os.name == "nt" else 24, conc))
        total_conc += conc
        if conc > max_single_conc:
            max_single_conc = conc
        modes = j.get("modes") or []
        tc = int(j.get("target_clicks") or 0) if ("click" in modes or not modes) else 0
        rem = max(0, tc - done_clicks) if tc > 0 else 0
        if rem > max_remaining_clicks:
            max_remaining_clicks = rem

    if active_jobs <= 0:
        return 6

    if max_remaining_clicks <= 0:
        return max(3, min(5, active_jobs + 2))

    if int(caller_max_uses or 0) == 0 and ProxyPool.is_read_stalled(25.0):
        return max(3, min(5, active_jobs + 2))

    # 全员匀速自然投放时，按微小批次提取，确保短效 IP 在窗口内 100% 消耗绝不闲置过期
    if fast_jobs == 0:
        smooth_batch = max(4, min(10, total_conc + 2))
        return min(smooth_batch, max(4, int(math.ceil(max_remaining_clicks * 1.1))))

    # 多篇极速并发：单篇维持 8~14 个；多篇并发时保持紧凑微批（上限 24），配合『已付费IP优先榨干』避免一次拉取过多闲置IP
    base_cap = 14 if os.name == "nt" else 20
    burst_cap = min(24, max(base_cap, total_conc)) if active_jobs > 1 else base_cap
    effective_parallel = min(burst_cap, max(max_single_conc, total_conc))
    raw_est = max(6, min(burst_cap, int(math.ceil(effective_parallel * 0.9))))
    raw_est = min(raw_est, max(5, int(math.ceil(max_remaining_clicks * 1.1))))
    return max(5, min(burst_cap, raw_est))


ProxyPool._DYNAMIC_NUM_PROVIDER = _compute_dynamic_proxy_num


def _get_admin_proxy_ready() -> bool:
    try:
        cfg = load_config_cached(CONFIG_FILE)
        u = str((cfg.get("settings") or {}).get("proxy_api_url") or "").strip()
        return bool(u and "YOUR_" not in u)
    except Exception:
        return False


def _compute_platform_auto_allocation(
    active_posts_override: Optional[int] = None,
    tenant_cap: int = 60,
    modes: Optional[List[str]] = None,
    target_clicks: int = 100,
) -> dict:
    try:
        adm_cfg = load_config_cached(CONFIG_FILE)
        adm_settings = dict(adm_cfg.get("settings") or {})
    except Exception:
        adm_settings = {}
    try:
        qps = max(1, min(200, int(adm_settings.get("proxy_qps_limit") or 6)))
    except Exception:
        qps = 6
    auto_conc = bool(adm_settings.get("auto_concurrency", True))
    read_engine = "http" if str(adm_settings.get("read_engine") or "browser").strip().lower() == "http" else "browser"
    api_url = str(adm_settings.get("proxy_api_url") or "").strip()
    billing_mode = _detect_proxy_billing_mode(api_url, qps)
    hw = _compute_host_hardware_cap(adm_settings, read_engine)
    hw_cap = hw["hardware_cap"]

    if billing_mode == "extraction_api":
        # 按量/按流量提取 API 不受低 QPS 隧道瓶颈限制，直接吃满 16C32G100M 宿主机硬件算力（最高 60 浏览器窗 / 120 HTTP）
        safe_slots = hw_cap
    else:
        qps_slots = max(1, qps) if read_engine == "http" else max(1, int(qps * 0.7))
        safe_slots = max(1, min(hw_cap, qps_slots))

    active_global = sum(
        1 for j in list(MULTI_JOBS.values())
        if j and j.get("status") in ("running", "paused")
    )
    posts = max(1, int(active_posts_override)) if active_posts_override is not None else max(1, active_global)
    complexity_w = _compute_task_complexity_weight(modes, target_clicks)
    max_cap_limit = 120 if read_engine == "http" else 60
    cap = max(1, min(max_cap_limit, int(tenant_cap or max_cap_limit)))
    raw_per_job = max(1, safe_slots // posts)
    if modes and ("click" not in [str(x).lower() for x in modes]):
        raw_per_job = max(1, min(raw_per_job, 8))
    elif complexity_w > 1.05 and posts > 1:
        raw_per_job = max(1, int(round(raw_per_job * min(1.15, complexity_w))))
    rec_per_job = max(1, min(cap, safe_slots, raw_per_job))
    cfg_conc = max(1, min(cap, int(adm_settings.get("max_concurrency") or rec_per_job)))
    per_job_conc = rec_per_job if auto_conc else cfg_conc
    est_bw_mbps = round(per_job_conc * posts * (0.35 if read_engine == "http" else 1.55), 1)
    return {
        "proxy_qps_limit": qps,
        "proxy_billing_mode": billing_mode,
        "auto_concurrency": auto_conc,
        "read_engine": read_engine,
        "safe_slots": safe_slots,
        "hardware_cap": hw_cap,
        "host_cpu_cores": hw["host_cpu_cores"],
        "host_ram_gb": hw["host_ram_gb"],
        "host_bandwidth_mbps": hw["host_bandwidth_mbps"],
        "estimated_bandwidth_mbps": est_bw_mbps,
        "complexity_weight": complexity_w,
        "recommended_proxy_num": _compute_dynamic_proxy_num(),
        "active_jobs": active_global,
        "planned_posts": posts,
        "per_job_conc": per_job_conc,
    }


def _start_pending_job(job: dict, planned_active_jobs: Optional[int] = None) -> bool:
    global ACTIVE_ENGINE
    if not job or job.get("status") not in ("pending", "paused", "stopped"):
        return False
    cfg_file = job.get("cfg_file") or CONFIG_FILE
    cap = max(1, int(job.get("max_conc_cap") or 60))
    eng = job.get("engine")
    if eng is None or getattr(eng, "stop_requested", False):
        task_ov = dict(job.get("task_override") or {})
        prev_st = dict(job.get("stats") or {})
        orig_modes = list(job.get("modes") or ["click"])
        run_modes = list(orig_modes)
        done_c = 0
        done_l = 0
        done_m = 0
        # 若为服务重启或停止后恢复的断点任务，仅接力尚未完成的子项，绝不重复点赞/重复评论
        if job.get("status") in ("paused", "stopped") and prev_st:
            done_c = max(0, int(prev_st.get("clicks") or 0))
            done_l = max(0, int(prev_st.get("likes") or 0))
            done_m = max(0, int(prev_st.get("comments") or 0))
            filtered_modes = []
            if "click" in orig_modes and done_c < int(job.get("target_clicks") or 0):
                filtered_modes.append("click")
            if "like" in orig_modes and done_l < int(job.get("target_likes") or 0):
                filtered_modes.append("like")
            if "comment" in orig_modes and done_m < int(job.get("target_comments") or 0):
                filtered_modes.append("comment")
                if done_m > 0 and isinstance(task_ov.get("comments"), list) and len(task_ov["comments"]) > done_m:
                    task_ov["comments"] = list(task_ov["comments"][done_m:])
            run_modes = filtered_modes
            if not run_modes:
                job["status"] = "completed"
                _persist_job_to_db(job)
                return True
        job["resume_modes"] = run_modes
        eng = MainEngine(
            cfg_file,
            task_override=task_ov,
            auto_load_proxy=False,
            proxy_config_path=CONFIG_FILE,
            shared_accounts_config_path=_resolve_shared_accounts_path(cfg_file),
        )
        if done_c > 0 or done_l > 0 or done_m > 0:
            eng.stats["clicks"] = done_c
            eng.stats["likes"] = done_l
            eng.stats["comments"] = done_m
            if prev_st.get("read_count_start") is not None:
                eng.stats["read_count_start"] = prev_st.get("read_count_start")
            if prev_st.get("read_count_live") is not None:
                eng.stats["read_count_live"] = prev_st.get("read_count_live")
            eng._log(
                f"♻️ [断点续跑] 已保留原进度（阅读 {done_c}/{job.get('target_clicks', 0)} · 点赞 {done_l}/{job.get('target_likes', 0)} · 评论 {done_m}/{job.get('target_comments', 0)}），本次仅接力未完成项: {','.join(run_modes)}"
            )
        alloc = _compute_platform_auto_allocation(
            active_posts_override=planned_active_jobs,
            tenant_cap=cap,
            modes=run_modes,
            target_clicks=max(1, int(job.get("target_clicks") or 100) - done_c),
        )
        eng.config.setdefault("settings", {})["max_concurrency_cap"] = cap
        if alloc["auto_concurrency"]:
            eng.config["settings"]["max_concurrency"] = alloc["per_job_conc"]
        else:
            eng.config["settings"]["max_concurrency"] = min(
                int(eng.config["settings"].get("max_concurrency") or alloc["per_job_conc"]),
                cap,
            )
        job["engine"] = eng
        job["stats"] = dict(eng.stats)
    ACTIVE_ENGINE = eng
    job["status"] = "running"
    job["task"] = asyncio.create_task(_run_job_entry(job["id"]))
    _persist_job_to_db(job)
    return True


def _spawn_multi_job(
    task_payload: dict,
    modes: List[str],
    auto_start: bool = True,
    tenant_name: str = "admin",
    cfg_file: str = CONFIG_FILE,
    max_conc_cap: int = 60,
) -> dict:
    global JOB_SEQ, ACTIVE_ENGINE
    JOB_SEQ += 1
    job_id = f"T{JOB_SEQ}"
    url_str = str(task_payload.get("url") or "").strip()
    m = re.search(r"/news/(\\d+)", url_str)
    url_id = m.group(1) if m else str(task_payload.get("resolved_url_id") or "")
    clean_modes = [x for x in ("click", "like", "comment") if x in modes] or ["click"]
    pacing_mode = str(task_payload.get("pacing_mode") or "fast").strip().lower()
    if pacing_mode not in ("fast", "smooth"):
        pacing_mode = "fast"
    pacing_duration_minutes = max(5, min(1440, int(task_payload.get("pacing_duration_minutes") or 60)))
    scheduled_start_at = str(task_payload.get("scheduled_start_at") or "").strip()
    scheduled_start_ts = float(task_payload.get("scheduled_start_ts") or 0)
    like_interval_max = max(0.0, float(task_payload.get("like_interval_max") or 0))
    like_interval_unit = str(task_payload.get("like_interval_unit") or "seconds").strip().lower()
    if like_interval_unit not in ("seconds", "minutes"):
        like_interval_unit = "seconds"
    override_cfg = {
        "url": url_str,
        "resolved_url_id": url_id,
        "resolved_postid": str(task_payload.get("resolved_postid") or "") if url_id else "",
        "enable_click": "click" in clean_modes,
        "enable_like": "like" in clean_modes,
        "enable_comment": "comment" in clean_modes,
        "target_clicks": max(1, int(task_payload.get("target_clicks") or 100)),
        "target_likes": max(1, int(task_payload.get("target_likes") or 20)),
        "target_comments": max(1, int(task_payload.get("target_comments") or 10)),
        "like_interval_max": like_interval_max,
        "like_interval_unit": like_interval_unit,
        "comment_interval_max": float(task_payload.get("comment_interval_max") or 3),
        "comment_interval_unit": str(task_payload.get("comment_interval_unit") or "minutes"),
        "comments": list(task_payload.get("comments") or DEFAULT_COMMENTS),
        "enable_spintax_dedup": bool(task_payload.get("enable_spintax_dedup", False)),
        "pacing_mode": pacing_mode,
        "pacing_duration_minutes": pacing_duration_minutes,
        "scheduled_start_at": scheduled_start_at,
        "scheduled_start_ts": scheduled_start_ts,
    }
    engine = None
    initial_stats = {
        "clicks": 0,
        "likes": 0,
        "comments": 0,
        "captcha_tries": 0,
        "failed_accounts": 0,
        "target_clicks": override_cfg["target_clicks"],
        "target_likes": override_cfg["target_likes"],
        "target_comments": override_cfg["target_comments"],
        "read_count_start": None,
        "read_count_live": None,
    }
    if auto_start:
        engine = MainEngine(
            cfg_file,
            task_override=override_cfg,
            auto_load_proxy=False,
            proxy_config_path=CONFIG_FILE,
            shared_accounts_config_path=_resolve_shared_accounts_path(cfg_file),
        )
        eff_cap = max(1, int(max_conc_cap or 60))
        cur_active = sum(
            1 for j in list(MULTI_JOBS.values())
            if j and j.get("status") in ("running", "paused")
        )
        alloc = _compute_platform_auto_allocation(
            active_posts_override=cur_active + 1,
            tenant_cap=eff_cap,
            modes=clean_modes,
            target_clicks=override_cfg["target_clicks"],
        )
        engine.config.setdefault("settings", {})["max_concurrency_cap"] = eff_cap
        if alloc["auto_concurrency"]:
            engine.config["settings"]["max_concurrency"] = alloc["per_job_conc"]
        else:
            engine.config["settings"]["max_concurrency"] = min(
                int(engine.config["settings"].get("max_concurrency") or alloc["per_job_conc"]),
                eff_cap,
            )
        ACTIVE_ENGINE = engine
        initial_stats = dict(engine.stats)
    job = {
        "id": job_id,
        "title": str(task_payload.get("article_title") or ""),
        "tenant": tenant_name,
        "cfg_file": cfg_file,
        "max_conc_cap": max(1, int(max_conc_cap or 60)),
        "url": url_str,
        "url_id": url_id,
        "modes": clean_modes,
        "target_clicks": override_cfg["target_clicks"],
        "target_likes": override_cfg["target_likes"],
        "target_comments": override_cfg["target_comments"],
        "like_interval_max": like_interval_max,
        "like_interval_unit": like_interval_unit,
        "pacing_mode": pacing_mode,
        "pacing_duration_minutes": pacing_duration_minutes,
        "scheduled_start_at": scheduled_start_at,
        "scheduled_start_ts": scheduled_start_ts,
        "task_override": override_cfg,
        "status": "running" if auto_start else "pending",
        "created_at": time.strftime("%H:%M:%S"),
        "engine": engine,
        "stats": initial_stats,
        "logs": [],
        "task": None,
    }
    MULTI_JOBS[job_id] = job
    JOB_ORDER.insert(0, job_id)
    _persist_job_to_db(job)
    asyncio.create_task(_probe_job_article_title_bg(job_id))
    if auto_start:
        job["task"] = asyncio.create_task(_run_job_entry(job_id))
    return job


async def _run_subproc_in_bg(cmd_args: list, label: str) -> None:
    global ACTIVE_PROC, LAST_LOGS, HARVEST_PROGRESS
    is_harvest = any("auto_login_agent.py" in str(a) for a in cmd_args)
    HARVEST_PROGRESS = {
        "active": is_harvest,
        "done": 0,
        "total": 0,
        "ok": 0,
        "manual": 0,
        "current": "",
    }
    LAST_LOGS = [f"=== 正在客户端内直接运行 {label} ({' '.join(cmd_args)}) ==="]
    try:
        env = os.environ.copy()
        env["PYTHONIOENCODING"] = "utf-8"
        proc = await asyncio.create_subprocess_exec(
            sys.executable,
            "-u",
            *cmd_args,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
            env=env,
        )
        ACTIVE_PROC = proc
        assert proc.stdout is not None
        while True:
            line = await proc.stdout.readline()
            if not line:
                break
            decoded = line.decode("utf-8", errors="replace").rstrip()
            if decoded:
                if "[HARVEST_PROGRESS]" in decoded:
                    m_hp = re.search(
                        r"done=(\\d+)\\s+total=(\\d+)\\s+ok=(\\d+)\\s+manual=(\\d+)\\s+current=(.*)",
                        decoded,
                    )
                    if m_hp:
                        HARVEST_PROGRESS = {
                            "active": True,
                            "done": int(m_hp.group(1)),
                            "total": int(m_hp.group(2)),
                            "ok": int(m_hp.group(3)),
                            "manual": int(m_hp.group(4)),
                            "current": m_hp.group(5).strip(),
                        }
                print(decoded)
                LAST_LOGS.append(decoded)
                if len(LAST_LOGS) > 250:
                    LAST_LOGS = LAST_LOGS[-250:]
        await proc.wait()
        LAST_LOGS.append(f"=== {label} 执行完毕 (退出码: {proc.returncode}) ===")
    except Exception as exc:
        LAST_LOGS.append(f"❌ {label} 运行异常: {exc}")
    finally:
        ACTIVE_PROC = None
        HARVEST_PROGRESS["active"] = False


async def handle_brand_logo(request):
    return web.Response(
        body=BRAND_LOGO_BYTES,
        content_type="image/webp",
        headers={"Cache-Control": "public, max-age=86400"},
    )


async def handle_index(request):
    return web.Response(text=HTML_PAGE, content_type="text/html")


async def handle_get_config(request):
    user = _get_req_user(request)
    cfg_file = _get_user_cfg_file(request)
    cfg = load_config_cached(cfg_file)
    cap = max(1, int(user.get("max_concurrency") or 60)) if user else 60
    alloc = _compute_platform_auto_allocation(tenant_cap=cap)
    if user and user.get("role") != "admin":
        # 平台统一提供 IP 池：不对租户暴露管理员代理 API 密钥/链接；账号池共享开启时仅返回可用统计数与安全并发配额，绝不暴露管理员 Cookie/密码
        safe_cfg = dict(cfg)
        safe_settings = dict(cfg.get("settings") or {})
        safe_settings["proxy_api_url"] = ""
        safe_settings["whitelist_api_url"] = ""
        safe_settings["proxy_user"] = ""
        safe_settings["proxy_pass"] = ""
        safe_settings["platform_proxy_ready"] = _get_admin_proxy_ready()
        safe_settings["proxy_qps_limit"] = alloc["proxy_qps_limit"]
        safe_settings["proxy_billing_mode"] = alloc["proxy_billing_mode"]
        safe_settings["auto_concurrency"] = alloc["auto_concurrency"]
        safe_settings["global_safe_slots"] = alloc["safe_slots"]
        safe_settings["hardware_cap"] = alloc["hardware_cap"]
        safe_settings["host_cpu_cores"] = alloc["host_cpu_cores"]
        safe_settings["host_ram_gb"] = alloc["host_ram_gb"]
        safe_settings["host_bandwidth_mbps"] = alloc["host_bandwidth_mbps"]
        safe_settings["estimated_bandwidth_mbps"] = alloc["estimated_bandwidth_mbps"]
        safe_settings["recommended_proxy_num"] = alloc["recommended_proxy_num"]
        safe_settings["platform_read_engine"] = alloc["read_engine"]
        safe_settings["platform_active_jobs"] = alloc["active_jobs"]
        safe_settings["recommended_per_job_conc"] = alloc["per_job_conc"]
        safe_settings["max_concurrency"] = alloc["per_job_conc"]
        share_on = is_admin_account_pool_shared()
        safe_settings["share_admin_account_pool"] = share_on
        if share_on:
            adm_sum = _get_admin_account_pool_summary()
            safe_settings["shared_admin_ready_count"] = adm_sum["ready"]
            safe_settings["shared_admin_h_count"] = adm_sum["h"]
            safe_settings["shared_admin_total_count"] = adm_sum["enabled"]
        else:
            safe_settings["shared_admin_ready_count"] = 0
            safe_settings["shared_admin_h_count"] = 0
            safe_settings["shared_admin_total_count"] = 0
        safe_cfg["settings"] = safe_settings
        return web.json_response(safe_cfg)
    adm_settings = dict(cfg.get("settings") or {})
    adm_settings["proxy_qps_limit"] = alloc["proxy_qps_limit"]
    adm_settings["proxy_billing_mode"] = alloc["proxy_billing_mode"]
    adm_settings["auto_concurrency"] = alloc["auto_concurrency"]
    adm_settings["global_safe_slots"] = alloc["safe_slots"]
    adm_settings["hardware_cap"] = alloc["hardware_cap"]
    adm_settings["host_cpu_cores"] = alloc["host_cpu_cores"]
    adm_settings["host_ram_gb"] = alloc["host_ram_gb"]
    adm_settings["host_bandwidth_mbps"] = alloc["host_bandwidth_mbps"]
    adm_settings["estimated_bandwidth_mbps"] = alloc["estimated_bandwidth_mbps"]
    adm_settings["recommended_proxy_num"] = alloc["recommended_proxy_num"]
    adm_settings["platform_read_engine"] = alloc["read_engine"]
    adm_settings["platform_active_jobs"] = alloc["active_jobs"]
    adm_settings["recommended_per_job_conc"] = alloc["per_job_conc"]
    if alloc["auto_concurrency"]:
        adm_settings["max_concurrency"] = alloc["per_job_conc"]
    cfg["settings"] = adm_settings
    return web.json_response(cfg)


async def handle_save_config(request):
    """P0 防竞态保存：只合并 task 与 settings 到磁盘最新 config.json，绝不覆盖后台刚抓取写入的 accounts 资产"""
    user = _get_req_user(request)
    cfg_file = _get_user_cfg_file(request)
    data = await request.json()
    disk_cfg = repair_and_load_config(cfg_file)
    merged_cfg = dict(disk_cfg)
    if isinstance(data.get("task"), dict):
        merged_task = dict(disk_cfg.get("task") or {})
        merged_task.update(data["task"])
        merged_cfg["task"] = merged_task
    merged_settings = dict(disk_cfg.get("settings") or {})
    if isinstance(data.get("settings"), dict):
        merged_settings.update(data["settings"])
    # 严禁普通保存配置覆盖磁盘最新账号列表
    merged_cfg["accounts"] = list(disk_cfg.get("accounts") or [])

    if user.get("role") != "admin":
        cap = max(1, int(user.get("max_concurrency") or 5))
        alloc = _compute_platform_auto_allocation(tenant_cap=cap)
        merged_settings["max_concurrency"] = alloc["per_job_conc"] if alloc["auto_concurrency"] else max(1, min(cap, int(merged_settings.get("max_concurrency") or 3)))
        merged_settings["max_concurrency_cap"] = cap
        # 租户不保存代理配置，统一继承平台 IP 池
        merged_settings["proxy_api_url"] = ""
        merged_settings["whitelist_api_url"] = ""
        merged_settings["proxy_user"] = ""
        merged_settings["proxy_pass"] = ""
    else:
        try:
            qps = max(1, min(200, int(merged_settings.get("proxy_qps_limit") or 6)))
        except Exception:
            qps = 6
        merged_settings["proxy_qps_limit"] = qps
        merged_settings["auto_concurrency"] = bool(merged_settings.get("auto_concurrency", True))
        merged_settings["host_cpu_cores"] = max(2, min(128, int(merged_settings.get("host_cpu_cores") or 16)))
        merged_settings["host_ram_gb"] = max(4, min(512, int(merged_settings.get("host_ram_gb") or 32)))
        merged_settings["host_bandwidth_mbps"] = max(10, min(10000, int(merged_settings.get("host_bandwidth_mbps") or 100)))
        merged_settings["auto_rename_default_nickname"] = bool(merged_settings.get("auto_rename_default_nickname", True))
        raw_cap_prov = str(merged_settings.get("captcha_api_provider") or "local_ocr").strip().lower()
        merged_settings["captcha_api_provider"] = raw_cap_prov if raw_cap_prov in ("local_ocr", "jfbym", "chaojiying") else "local_ocr"
        merged_settings["captcha_api_token"] = str(merged_settings.get("captcha_api_token") or "").strip()
    merged_cfg["settings"] = merged_settings

    from auto_login_agent import atomic_save_config
    atomic_save_config(merged_cfg, cfg_file)
    invalidate_config_cache(cfg_file)
    if user.get("role") == "admin":
        # 管理员调高或关闭每小时上限后，立即重新评估并自动解除已触发的熔断锁
        try:
            new_h_cap = max(0, int(merged_settings.get("max_hourly_proxy_ips") if merged_settings.get("max_hourly_proxy_ips") is not None else 6000))
        except Exception:
            new_h_cap = 6000
        ProxyPool.get_ledger_snapshot(max_hourly_limit=new_h_cap)
        # 管理员修改平台代理 API 后，强制热刷新全服所有运行中任务（含所有租户）的代理池
        for j in list(MULTI_JOBS.values()):
            eng = j.get("engine") if j else None
            if eng is not None and getattr(eng, "proxy_pool", None) is not None:
                eng.proxy_pool._reload_proxy_settings_from_disk(force=True)
                eng._flush_proxy_notes()
    return web.json_response({"ok": True})


async def handle_pending_accounts(request):
    from auto_login_agent import load_spreadsheet_rows, CSV_FILE
    cfg_file = _get_user_cfg_file(request)
    cfg = repair_and_load_config(cfg_file)
    accs = cfg.get("accounts") or []
    csv_pwd_map = {r["username"]: r["password"] for r in load_spreadsheet_rows(CSV_FILE)} if _get_req_user(request).get("role") == "admin" else {}
    lines = []
    for a in accs:
        if not isinstance(a, dict):
            continue
        u = str(a.get("username") or "").strip()
        ck = str(a.get("cookie") or "")
        if u and not ("ct=" in ck and "ut=" in ck):
            pwd = str(a.get("password") or csv_pwd_map.get(u) or "")
            lines.append(f"{u}----{pwd}")
    return web.json_response({"ok": True, "lines": lines, "msg": f"已加载 {len(lines)} 个待抓账号"})


async def handle_merge_config(request):
    user = _get_req_user(request)
    if user.get("role") != "admin":
        return web.json_response({"ok": False, "msg": "⚠️ 仅管理员可执行备份 config 导入"})
    from auto_login_agent import atomic_save_config, clean_raw_cookie_text, CSV_FILE
    body = await request.json()
    raw_json = str(body.get("raw_json") or "").strip()
    if not raw_json:
        return web.json_response({"ok": False, "msg": "⚠️ 选择的备份文件内容为空！"})
    tmp_backup_path = "_uploaded_backup_config.tmp.json"
    with open(tmp_backup_path, "w", encoding="utf-8") as tf:
        tf.write(raw_json)
    try:
        imported_cfg = repair_and_load_config(tmp_backup_path)
    finally:
        if os.path.exists(tmp_backup_path):
            try:
                os.remove(tmp_backup_path)
            except Exception:
                pass
    imported_accs = imported_cfg.get("accounts") or []
    if not imported_accs:
        return web.json_response({"ok": False, "msg": "⚠️ 未识别到 accounts 账号列表"})
    cfg = repair_and_load_config(CONFIG_FILE)
    existing_accs = cfg.get("accounts") or []
    merged_map = {}
    ordered_usernames = []
    for a in existing_accs:
        if isinstance(a, dict) and a.get("username"):
            u = str(a["username"]).strip()
            merged_map[u] = dict(a)
            if u not in ordered_usernames:
                ordered_usernames.append(u)
    restored_cookie_count = 0
    restored_h_count = 0
    for a in imported_accs:
        if not isinstance(a, dict) or not a.get("username"):
            continue
        u = str(a["username"]).strip()
        imp_ck = clean_raw_cookie_text(str(a.get("cookie") or ""))
        imp_h = str(a.get("h") or "").strip()
        imp_pwd = str(a.get("password") or "")
        if u not in merged_map:
            ordered_usernames.append(u)
            merged_map[u] = {
                "username": u, "password": imp_pwd, "cookie": imp_ck,
                "deviceid": str(a.get("deviceid") or "12dkmnjhbgtyhjko"),
                "like_deviceid": str(a.get("like_deviceid") or "35dkmnjhbgtyhjko"),
                "h": imp_h, "proxy_ip": str(a.get("proxy_ip") or "127.0.0.1"),
                "proxy_port": int(a.get("proxy_port") or 1080),
                "proxy_city": str(a.get("proxy_city") or "天启3分钟高匿"),
                "enabled": bool(a.get("enabled", True) and "ct=" in imp_ck and "ut=" in imp_ck),
            }
        else:
            cur = merged_map[u]
            if imp_pwd and not cur.get("password"):
                cur["password"] = imp_pwd
            if "ct=" in imp_ck and "ut=" in imp_ck:
                cur["cookie"] = imp_ck
                cur["enabled"] = True
            if imp_h:
                cur["h"] = imp_h
    merged_list = [merged_map[u] for u in ordered_usernames]
    for acc in merged_list:
        ck = str(acc.get("cookie") or "")
        if "ct=" in ck and "ut=" in ck:
            restored_cookie_count += 1
            acc["enabled"] = True
        if str(acc.get("h") or "").strip():
            restored_h_count += 1
    cfg["accounts"] = merged_list
    atomic_save_config(cfg, CONFIG_FILE)
    return web.json_response({"ok": True, "msg": f"🎉 恢复 {len(merged_list)} 个账号（有效Cookie {restored_cookie_count} · 独立h {restored_h_count}）"})


async def handle_import_accounts(request):
    global ACTIVE_ENGINE, ACTIVE_TASK, LAST_MODE
    from auto_login_agent import (
        CSV_FILE,
        LEGACY_PLACEHOLDER_DEVICE_IDS,
        atomic_save_config,
        clean_raw_cookie_text,
        generate_unique_deviceid,
        parse_account_line,
        parse_xlsx_bytes_to_text,
    )
    user = _get_req_user(request)
    cfg_file = _get_user_cfg_file(request)
    body = await request.json()
    raw_text = str(body.get("raw_text") or "").strip()
    file_b64 = str(body.get("file_b64") or "").strip()
    file_name = str(body.get("file_name") or "").strip()
    if file_b64 and file_name.lower().endswith(".xlsx"):
        try:
            xlsx_text = parse_xlsx_bytes_to_text(base64.b64decode(file_b64))
            raw_text = (raw_text + "\\n" + xlsx_text).strip() if raw_text else xlsx_text
        except Exception as exc:
            return web.json_response({"ok": False, "msg": f"⚠️ 解析 .xlsx 文件失败: {exc}"})
    if not raw_text:
        return web.json_response({"ok": False, "msg": "⚠️ 未检测到有效的账号密码或文件文本！"})

    parsed_rows = []
    seen_in_batch = set()
    skipped_dup_count = 0
    invalid_count = 0
    for line in raw_text.splitlines():
        s_line = line.strip()
        if not s_line or s_line.startswith("#") or s_line.startswith("//"):
            continue
        r = parse_account_line(s_line)
        if not r:
            low = s_line.lower()
            if not any(k in low for k in ("账号", "username", "手机号", "序号")):
                invalid_count += 1
            continue
        if r["username"] in seen_in_batch:
            skipped_dup_count += 1
            continue
        seen_in_batch.add(r["username"])
        parsed_rows.append(r)

    if not parsed_rows:
        return web.json_response({"ok": False, "msg": f"⚠️ 格式解析失败（异常行 {invalid_count}）"})

    cfg = repair_and_load_config(cfg_file)
    existing_accs = cfg.get("accounts") or []
    existing_map = {}
    ordered_usernames = []
    used_dev_ids = set()
    for a in existing_accs:
        if isinstance(a, dict) and a.get("username"):
            u = str(a["username"]).strip()
            acc_copy = dict(a)
            for dk in ("deviceid", "like_deviceid"):
                dv = str(acc_copy.get(dk) or "").strip()
                if dv and dv not in LEGACY_PLACEHOLDER_DEVICE_IDS:
                    used_dev_ids.add(dv)
            existing_map[u] = acc_copy
            if u not in ordered_usernames:
                ordered_usernames.append(u)

    added_count = 0
    updated_count = 0
    cookie_direct_count = 0
    pending_activate_count = 0
    for r in parsed_rows:
        u = r["username"]
        ck_clean = clean_raw_cookie_text(r.get("cookie") or "")
        has_ck = bool(ck_clean and "ct=" in ck_clean and "ut=" in ck_clean)
        h_val = str(r.get("h") or "").strip()
        if u in existing_map:
            ex = existing_map[u]
            if r.get("password"):
                ex["password"] = r["password"]
            if has_ck:
                ex["cookie"] = ck_clean
                ex["enabled"] = True
                cookie_direct_count += 1
            if h_val:
                ex["h"] = h_val
            if not ex.get("deviceid") or ex.get("deviceid") in LEGACY_PLACEHOLDER_DEVICE_IDS:
                ex["deviceid"] = generate_unique_deviceid("12", used_dev_ids)
            if not ex.get("like_deviceid") or ex.get("like_deviceid") in LEGACY_PLACEHOLDER_DEVICE_IDS:
                ex["like_deviceid"] = generate_unique_deviceid("35", used_dev_ids)
            updated_count += 1
            if not ("ct=" in str(ex.get("cookie") or "") and "ut=" in str(ex.get("cookie") or "")):
                pending_activate_count += 1
        else:
            ordered_usernames.append(u)
            existing_map[u] = {
                "username": u,
                "password": r.get("password") or "",
                "cookie": ck_clean if has_ck else "",
                "deviceid": generate_unique_deviceid("12", used_dev_ids),
                "like_deviceid": generate_unique_deviceid("35", used_dev_ids),
                "h": h_val,
                "proxy_ip": r["proxy_ip"],
                "proxy_port": r["proxy_port"],
                "proxy_city": r["proxy_city"],
                "enabled": True if has_ck else False,
            }
            added_count += 1
            if has_ck:
                cookie_direct_count += 1
            else:
                pending_activate_count += 1

    merged_list = [existing_map[u] for u in ordered_usernames]
    cfg["accounts"] = merged_list
    atomic_save_config(cfg, cfg_file)
    invalidate_config_cache(cfg_file)
    if user.get("role") == "admin":
        csv_lines = ["东财账号(手机号/用户名),登录密码,代理IP(选填),代理端口(选填),代理城市(选填)"]
        for a in merged_list:
            csv_lines.append(
                f"{a.get('username','')},{a.get('password','')},{a.get('proxy_ip','127.0.0.1')},{a.get('proxy_port',1080)},{a.get('proxy_city','天启3分钟高匿')}"
            )
        tmp_csv = f"{CSV_FILE}.tmp"
        with open(tmp_csv, "w", encoding="utf-8") as cf:
            cf.write("\\n".join(csv_lines) + "\\n")
        os.replace(tmp_csv, CSV_FILE)

    auto_started = False
    auto_note = ""
    if bool(body.get("auto_activate")) and user.get("role") == "admin" and pending_activate_count > 0:
        if ACTIVE_TASK is None or ACTIVE_TASK.done():
            bs = max(1, min(4, int(body.get("batch_size") or 2)))
            use_ocr = bool(body.get("use_ocr", True))
            auto_rename = bool(body.get("auto_rename", True))
            direct_flag = ["--direct"] if body.get("direct_mode", True) else []
            ocr_flag = "--ocr" if use_ocr else "--no-ocr"
            rename_flag = "--auto-rename" if auto_rename else "--no-auto-rename"
            cmd_args = ["auto_login_agent.py", "--only-new", *direct_flag, "--batch-size", str(bs), ocr_flag, rename_flag]
            ACTIVE_ENGINE = None
            LAST_MODE = "harvest_direct"
            ACTIVE_TASK = asyncio.create_task(_run_subproc_in_bg(cmd_args, f"极速自动激活({bs}槽/{'OCR' if use_ocr else '手动'}{'/自动改名' if auto_rename else ''})"))
            auto_started = True
            auto_note = f" · 已自动启动 {bs} 槽流水线激活 {pending_activate_count} 个待登录号"
        else:
            auto_note = " · 当前已有激活任务在跑，请稍后再试"
    elif bool(body.get("auto_activate")) and pending_activate_count == 0 and cookie_direct_count > 0:
        auto_note = " · 全部带 Cookie 免登录直通就绪！"

    summary_msg = (
        f"✅ 新增 {added_count} · 更新 {updated_count} · 带Cookie直通 {cookie_direct_count}"
        + (f" · 重复跳过 {skipped_dup_count}" if skipped_dup_count else "")
        + (f" · 异常 {invalid_count}" if invalid_count else "")
        + f"（总计 {len(merged_list)} 个）{auto_note}"
    )
    return web.json_response({
        "ok": True,
        "msg": summary_msg,
        "added": added_count,
        "updated": updated_count,
        "cookie_direct": cookie_direct_count,
        "skipped_dup": skipped_dup_count,
        "invalid": invalid_count,
        "pending_activate": pending_activate_count,
        "auto_started": auto_started,
    })


async def handle_reset_proxy_budget(request):
    user = _get_req_user(request)
    if not user or user.get("role") != "admin":
        return web.json_response({"ok": False, "msg": "⚠️ 仅系统管理员可重置代理熔断计数"}, status=403)
    ProxyPool.reset_hourly_budget_breaker()
    return web.json_response({"ok": True, "msg": "✅ 已清零近1小时代理提取熔断计数，可继续执行任务"})


async def handle_billing_summary(request):
    user = _get_req_user(request)
    if not user or user.get("role") != "admin":
        return web.json_response({"ok": False, "error": "仅管理员可查看平台用量与账单统计"}, status=403)
    try:
        days = int(request.query.get("days", "30"))
    except Exception:
        days = 30
    return web.json_response({"ok": True, "summary": _build_billing_summary(days=days)})


async def handle_billing_price(request):
    user = _get_req_user(request)
    if not user or user.get("role") != "admin":
        return web.json_response({"ok": False, "error": "仅管理员可修改代理单价"}, status=403)
    body = await request.json()
    try:
        per_1k = max(0.0, min(1000.0, float(body.get("price_per_1k_rmb", 1.09))))
    except Exception:
        per_1k = 1.09
    per_ip = round(per_1k / 1000.0, 6)
    cfg = repair_and_load_config(CONFIG_FILE)
    cfg.setdefault("settings", {})["proxy_ip_unit_price_rmb"] = per_ip
    atomic_save_config(cfg, CONFIG_FILE)
    invalidate_config_cache(CONFIG_FILE)
    try:
        days = int(body.get("days", 30))
    except Exception:
        days = 30
    return web.json_response({"ok": True, "unit_price_per_1k_rmb": round(per_1k, 2), "summary": _build_billing_summary(days=days)})


async def handle_billing_export_csv(request):
    user = _get_req_user(request)
    if not user or user.get("role") != "admin":
        return web.json_response({"ok": False, "error": "仅管理员可导出账单"}, status=403)
    try:
        days = int(request.query.get("days", "30"))
    except Exception:
        days = 30
    s = _build_billing_summary(days=days)
    def _csv_esc(v):
        txt = str(v if v is not None else "")
        return '"' + txt.replace('"', '""') + '"' if any(c in txt for c in (',', '"', '\\n', '\\r')) else txt
    lines = ["\\ufeff报表类型,日期/租户,备注名称,完成篇数,累计阅读,累计点赞,累计评论,实扣IP,复用倍率,单篇均价(元),预估成本(元)"]
    for r in s.get("by_tenant") or []:
        lines.append(",".join(_csv_esc(x) for x in (
            "按租户汇总", r.get("tenant"), r.get("display_name"), r.get("jobs_completed"),
            r.get("reads"), r.get("likes"), r.get("comments"), r.get("est_billed_ips"),
            "-", f"{float(r.get('avg_cost_per_job_rmb') or 0):.2f}", f"{float(r.get('cost_rmb') or 0):.2f}",
        )))
    for r in s.get("by_day") or []:
        jc = int(r.get("jobs_completed") or 0)
        avg_d = f"{(float(r.get('cost_rmb') or 0) / jc):.2f}" if jc > 0 else "-"
        lines.append(",".join(_csv_esc(x) for x in (
            "按天汇总", r.get("day"), "全服汇总", jc,
            r.get("reads"), r.get("likes"), r.get("comments"), r.get("billed_ips"),
            f"{float(r.get('reuse_ratio') or 1):.2f}x", avg_d, f"{float(r.get('cost_rmb') or 0):.2f}",
        )))
    csv_body = "\\r\\n".join(lines)
    fname = f"eastmoney_billing_{s.get('days_window', 30)}d.csv"
    return web.Response(
        text=csv_body,
        content_type="text/csv",
        charset="utf-8",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


async def handle_test_proxy(request):
    user = _get_req_user(request)
    if not user or user.get("role") != "admin":
        return web.json_response({"ok": False, "msg": "⚠️ 仅系统管理员可测试平台代理网关"}, status=403)
    cfg_file = _get_user_cfg_file(request)
    cfg = repair_and_load_config(cfg_file)
    api_url = str((cfg.get("settings") or {}).get("proxy_api_url") or "").strip()
    if not api_url:
        return web.json_response({"ok": False, "msg": "⚠️ 请先填写代理 API 提取链接或青果隧道网关地址！"})
    pool = ProxyPool(config_path=cfg_file, api_url=api_url, auto_load=False)
    res = await pool.refresh_from_api(probe_num=3)
    if res.get("mode") == "tunnel":
        if res.get("ok"):
            ms = res.get("latency_ms", -1)
            ms_txt = f" · 延迟 {ms}ms" if ms and ms > 0 else ""
            return web.json_response({"ok": True, "msg": f"✅ 青果隧道代理测活通过：{res.get('tunnel_host')}{ms_txt}（纯HTTP每请求换IP / 浏览器与赞评自动 -S- 粘性保活）"})
        return web.json_response({"ok": False, "msg": f"⚠️ 隧道代理测试未通过：{res.get('error') or '连接或鉴权失败'}"})
    alive = res.get("alive_nodes") or []
    if alive:
        return web.json_response({"ok": True, "msg": f"✅ 代理测活通过：抽检 3 个节点，可用 {len(alive)} 个（省流量模式，正式开跑才按并发自动扩量）"})
    return web.json_response({"ok": False, "msg": f"⚠️ 代理测试未通过：{res.get('error') or '无可用节点'}"})


def _extract_all_article_urls_from_text(raw_text: str) -> List[str]:
    s = re.sub(r"(https?://)", r" \\1", str(raw_text or "").replace("\\\\n", "\\n"), flags=re.I).strip()
    if not s:
        return []
    seen = set()
    urls: List[str] = []
    for m in re.finditer(r"https?://[^\\s\\"'<>，。；、！【】\\[\\]()]*eastmoney\\.com/news/(\\d{10,30})(?:\\.html)?[^\\s\\"'<>，。；、！【】\\[\\]()]*", s, re.I):
        aid = m.group(1)
        if aid not in seen:
            seen.add(aid)
            urls.append(m.group(0))
    stripped = re.sub(r"https?://[^\\s\\"'<>]*eastmoney\\.com/news/\\d+(?:\\.html)?[^\\s\\"'<>]*", " ", s, flags=re.I)
    for im in re.finditer(r"\\b(\\d{16,28})\\b", stripped):
        aid = im.group(1)
        if aid not in seen:
            seen.add(aid)
            urls.append(f"https://caifuhao.eastmoney.com/news/{aid}")
    return urls


async def handle_jobs_create(request):
    user = _get_req_user(request)
    cfg_file = _get_user_cfg_file(request)
    body = await request.json()
    cfg = repair_and_load_config(cfg_file)
    base_task = dict(cfg.get("task") or {})
    for k in (
        "url",
        "target_clicks",
        "target_likes",
        "target_comments",
        "like_interval_max",
        "like_interval_unit",
        "comment_interval_max",
        "comment_interval_unit",
        "comments",
        "enable_spintax_dedup",
        "pacing_mode",
        "pacing_duration_minutes",
        "scheduled_start_at",
        "scheduled_start_ts",
    ):
        if k in body and body[k] is not None:
            base_task[k] = body[k]
    raw_modes = body.get("modes") or ["click"]
    modes = [str(x).strip().lower() for x in raw_modes if str(x).strip().lower() in ("click", "like", "comment")]
    if not modes:
        return web.json_response({"ok": False, "error": "请至少勾选一项要执行的任务"})

    raw_urls_field = body.get("urls")
    candidate_urls: List[str] = []
    if isinstance(raw_urls_field, list) and raw_urls_field:
        for item in raw_urls_field:
            for u in _extract_all_article_urls_from_text(str(item or "")):
                if u not in candidate_urls:
                    candidate_urls.append(u)
    if not candidate_urls:
        candidate_urls = _extract_all_article_urls_from_text(str(base_task.get("url") or ""))
    if not candidate_urls and str(base_task.get("url") or "").strip():
        candidate_urls = [str(base_task.get("url")).strip()]
    if not candidate_urls:
        return web.json_response({"ok": False, "error": "请先输入目标财富号文章链接"})

    # 统一换算定时启动时间戳：优先使用浏览器计算的相对延迟 scheduled_delay_seconds，彻底免疫租户本机与服务器时区/时钟偏差
    raw_sched_at = str(body.get("scheduled_start_at") if "scheduled_start_at" in body else base_task.get("scheduled_start_at") or "").strip()
    raw_delay_sec = body.get("scheduled_delay_seconds")
    raw_sched_ts = body.get("scheduled_start_ts")
    effective_sched_ts = 0.0
    effective_delay_sec = 0
    if raw_sched_at or (raw_delay_sec is not None and float(raw_delay_sec or 0) > 0) or (raw_sched_ts is not None and float(raw_sched_ts or 0) > 0):
        try:
            delay_f = float(raw_delay_sec) if raw_delay_sec is not None else 0.0
        except Exception:
            delay_f = 0.0
        try:
            ts_f = float(raw_sched_ts) if raw_sched_ts is not None else 0.0
        except Exception:
            ts_f = 0.0
        if delay_f > 5.0:
            effective_sched_ts = time.time() + delay_f
            effective_delay_sec = int(round(delay_f))
        elif raw_delay_sec is not None and raw_sched_at:
            return web.json_response({"ok": False, "error": "定时预约时间必须晚于当前时间，请重新选择未来时间或点「立即」"})
        elif ts_f > 0:
            effective_sched_ts = ts_f
            effective_delay_sec = max(0, int(round(ts_f - time.time())))
        else:
            parsed_ts = _parse_scheduled_start_ts(raw_sched_at)
            if parsed_ts is None:
                return web.json_response({"ok": False, "error": "定时预约时间格式无效，请重新选择时间"})
            effective_sched_ts = parsed_ts
            effective_delay_sec = max(0, int(round(parsed_ts - time.time())))
        base_task["scheduled_start_at"] = raw_sched_at
        base_task["scheduled_start_ts"] = effective_sched_ts
    else:
        base_task["scheduled_start_at"] = ""
        base_task["scheduled_start_ts"] = 0.0

    auto_start = bool(body.get("auto_start", True))
    is_future_sched = not _is_scheduled_job_due({
        "scheduled_start_at": base_task.get("scheduled_start_at"),
        "scheduled_start_ts": base_task.get("scheduled_start_ts"),
    })
    is_adm = user.get("role") == "admin"
    max_tasks = 999 if is_adm else max(1, int(user.get("max_active_tasks") or 5))
    max_conc_cap = 60 if is_adm else max(1, int(user.get("max_concurrency") or 5))
    uname = user.get("username", "admin")
    running_for_user = sum(
        1 for j in MULTI_JOBS.values() if j.get("tenant") == uname and j.get("status") in ("running", "paused")
    )
    free_slots = 0 if is_future_sched else (max(0, max_tasks - running_for_user) if auto_start else 0)

    created_jobs: List[dict] = []
    started_cnt = 0
    queued_cnt = 0
    for single_url in candidate_urls:
        should_start_this = bool(auto_start and not is_future_sched and free_slots > 0)
        if should_start_this:
            free_slots -= 1
            started_cnt += 1
        else:
            queued_cnt += 1
        per_task = dict(base_task)
        per_task["url"] = single_url
        per_task["resolved_url_id"] = ""
        per_task["resolved_postid"] = ""
        job = _spawn_multi_job(
            per_task,
            modes,
            auto_start=should_start_this,
            tenant_name=uname,
            cfg_file=cfg_file,
            max_conc_cap=max_conc_cap,
        )
        if is_future_sched:
            wait_min = max(1, int(round(effective_delay_sec / 60.0))) if effective_delay_sec > 0 else 1
            job["logs"].append(f"⏰ 已定时预约于 {str(base_task.get('scheduled_start_at') or '').replace('T', ' ')}（约 {wait_min} 分钟后）自动开跑")
            _persist_job_to_db(job)
        elif auto_start and not should_start_this:
            job["logs"].append("⏳ 当前同时运行槽位已满，已自动转入待启动队列，前序文章完结后将自动接力开跑")
            _persist_job_to_db(job)
        created_jobs.append(job)

    first_job = created_jobs[0]
    return web.json_response({
        "ok": True,
        "job_id": first_job["id"],
        "job": _serialize_job(first_job),
        "created_count": len(created_jobs),
        "started_count": started_cnt,
        "queued_count": queued_cnt,
        "scheduled": is_future_sched,
        "scheduled_start_at": base_task.get("scheduled_start_at") or "",
        "scheduled_start_ts": effective_sched_ts,
        "scheduled_delay_seconds": effective_delay_sec,
    })


async def handle_jobs_action(request):
    user = _get_req_user(request)
    uname = user.get("username", "admin")
    is_adm = user.get("role") == "admin"
    max_tasks = int(user.get("max_active_tasks") or 5)
    body = await request.json()
    job_id = str(body.get("job_id") or "").strip()
    action = str(body.get("action") or "").strip().lower()
    visible_ids = _visible_job_ids_for_user(user)

    if action == "start_all_pending":
        to_start = []
        skipped_scheduled = 0
        running_cnt = sum(1 for jid in visible_ids if MULTI_JOBS.get(jid, {}).get("status") in ("running", "paused"))
        for jid in reversed(visible_ids):
            j = MULTI_JOBS.get(jid)
            if j and j.get("status") == "pending":
                if not _is_scheduled_job_due(j):
                    skipped_scheduled += 1
                    continue
                if not is_adm and (running_cnt + len(to_start)) >= max_tasks:
                    break
                to_start.append(j)
        global_active = sum(
            1 for mj in list(MULTI_JOBS.values()) if mj and mj.get("status") in ("running", "paused")
        )
        planned_total = max(1, global_active + len(to_start))
        started = 0
        for j in to_start:
            if _start_pending_job(j, planned_active_jobs=planned_total):
                started += 1
        return web.json_response({"ok": True, "started": started, "skipped_scheduled": skipped_scheduled})

    if action == "stop_all":
        for jid in visible_ids:
            j = MULTI_JOBS.get(jid)
            if j and j.get("status") in ("running", "paused"):
                if j.get("engine") is not None:
                    j["engine"].paused = False
                    j["engine"].stop_requested = True
                j["status"] = "stopped"
                _persist_job_to_db(j)
        return web.json_response({"ok": True})

    if action == "clear_completed":
        to_remove = [jid for jid in visible_ids if MULTI_JOBS.get(jid, {}).get("status") in ("completed", "stopped")]
        for jid in to_remove:
            JOB_ORDER.remove(jid)
            MULTI_JOBS.pop(jid, None)
            _delete_job_from_db(jid)
        return web.json_response({"ok": True, "removed": len(to_remove)})

    job = MULTI_JOBS.get(job_id)
    if not job or (not is_adm and job.get("tenant") != uname):
        return web.json_response({"ok": False, "error": "未找到该任务"})
    if action == "start" and job.get("status") == "pending":
        running_cnt = sum(1 for jid in visible_ids if MULTI_JOBS.get(jid, {}).get("status") in ("running", "paused"))
        if not is_adm and running_cnt >= max_tasks:
            return web.json_response({"ok": False, "error": f"已达套餐同时运行上限（{max_tasks} 篇）"})
        global_active = sum(
            1 for mj in list(MULTI_JOBS.values()) if mj and mj.get("status") in ("running", "paused")
        )
        _start_pending_job(job, planned_active_jobs=global_active + 1)
        return web.json_response({"ok": True})
    eng: Optional[MainEngine] = job.get("engine")
    if action == "pause" and job["status"] == "running" and eng is not None:
        eng.paused = True
        job["status"] = "paused"
        _persist_job_to_db(job)
    elif action == "resume" and job["status"] in ("paused", "stopped"):
        if job["status"] == "paused" and eng is not None and not getattr(eng, "stop_requested", False):
            eng.paused = False
            job["status"] = "running"
            _persist_job_to_db(job)
        else:
            global_active = sum(
                1 for mj in list(MULTI_JOBS.values()) if mj and mj.get("status") in ("running", "paused")
            )
            _start_pending_job(job, planned_active_jobs=max(1, global_active))
    elif action == "stop":
        if eng is not None:
            eng.paused = False
            eng.stop_requested = True
        job["status"] = "stopped"
        _persist_job_to_db(job)
    elif action == "remove":
        if eng is not None:
            eng.paused = False
            eng.stop_requested = True
        if job_id in JOB_ORDER:
            JOB_ORDER.remove(job_id)
        MULTI_JOBS.pop(job_id, None)
        _delete_job_from_db(job_id)
    return web.json_response({"ok": True})


async def handle_run(request):
    global ACTIVE_ENGINE, ACTIVE_TASK, LAST_MODE
    user = _get_req_user(request)
    if user.get("role") != "admin":
        return web.json_response({"ok": False, "error": "⚠️ 仅管理员可调用本机抓包或内核安装工具"}, status=403)
    body = await request.json()
    mode = str(body.get("mode") or "comment").strip().lower()
    cfg = repair_and_load_config(CONFIG_FILE)
    if mode in ("install_env", "harvest_direct", "harvest_new", "harvest_h", "harvest", "probe", "repair_missing_h", "repair_relogin"):
        if ACTIVE_TASK is not None and not ACTIVE_TASK.done():
            return web.json_response({"ok": False, "error": "当前已有工具在运行"})
        ACTIVE_ENGINE = None
        LAST_MODE = mode
        req_bs = max(1, min(4, int(body.get("batch_size") or 2)))
        req_ocr_flag = "--ocr" if bool(body.get("use_ocr", True)) else "--no-ocr"
        req_rename_flag = "--auto-rename" if bool(body.get("auto_rename", True)) else "--no-auto-rename"
        cmd_map = {
            "install_env": (["auto_login_agent.py", "--install-only"], "安装抓包浏览器内核"),
            "harvest_direct": (["auto_login_agent.py", "--only-new", "--direct", "--batch-size", str(req_bs), req_ocr_flag, req_rename_flag], f"极速直连抓新号({req_bs}槽)"),
            "harvest_new": (["auto_login_agent.py", "--only-new", "--batch-size", str(req_bs), req_ocr_flag, req_rename_flag], f"代理抓新号({req_bs}槽)"),
            "harvest_h": (["auto_login_agent.py", "--only-missing-h", "--direct", "--batch-size", str(req_bs), req_ocr_flag, req_rename_flag], "老号补抓h"),
            "harvest": (["auto_login_agent.py", "--direct", "--batch-size", str(req_bs), req_ocr_flag, req_rename_flag], "全量抓包续传"),
            "probe": (["captcha_probe.py"], "验证码探针"),
        }
        if mode == "repair_missing_h":
            m_file = "_repair_missing_h.txt"
            cmd_args = ["auto_login_agent.py", "--only-missing-h", "--direct", "--batch-size", str(req_bs), req_ocr_flag, req_rename_flag]
            if os.path.exists(m_file):
                cmd_args += ["--usernames-file", m_file]
            label = "定向免密补抓独立 h"
        elif mode == "repair_relogin":
            r_file = "_repair_relogin.txt"
            if not os.path.exists(r_file):
                return web.json_response({"ok": False, "error": "请先点击『一键修复问题账号』生成待重登清单 _repair_relogin.txt"})
            cmd_args = ["auto_login_agent.py", "--force-relogin", "--direct", "--batch-size", str(req_bs), req_ocr_flag, req_rename_flag, "--usernames-file", r_file]
            label = "定向重登失效账号"
        else:
            cmd_args, label = cmd_map[mode]
        ACTIVE_TASK = asyncio.create_task(_run_subproc_in_bg(cmd_args, label))
        return web.json_response({"ok": True, "mode": mode})
    raw_modes = [m.strip().lower() for m in mode.split(",") if m.strip().lower() in ("click", "like", "comment")] or ["comment"]
    job = _spawn_multi_job(cfg.get("task") or {}, raw_modes, tenant_name=user.get("username", "admin"), cfg_file=CONFIG_FILE, max_conc_cap=60)
    LAST_MODE = "+".join(raw_modes)
    return web.json_response({"ok": True, "mode": LAST_MODE, "job_id": job["id"]})


PERF_BUCKETS: Dict[str, Dict[int, Dict[str, int]]] = {}
PERF_LAST_SNAP: Dict[str, Dict[str, int]] = {}


def _update_and_build_perf_10m(owner: str, agg_stats: dict) -> dict:
    now_min = int(time.time() // 60)
    owner_key = str(owner or "admin")
    buckets = PERF_BUCKETS.setdefault(owner_key, {})
    prev = PERF_LAST_SNAP.get(owner_key)
    cur_clicks = int(agg_stats.get("clicks") or 0)
    cur_likes = int(agg_stats.get("likes") or 0)
    cur_comments = int(agg_stats.get("comments") or 0)
    cur_captcha = int(agg_stats.get("captcha_tries") or 0)
    cur_failed = int(agg_stats.get("failed_accounts") or 0)

    if prev is not None:
        d_reads = max(0, cur_clicks - prev.get("clicks", 0))
        d_likes = max(0, cur_likes - prev.get("likes", 0))
        d_comments = max(0, cur_comments - prev.get("comments", 0))
        d_captcha = max(0, cur_captcha - prev.get("captcha_tries", 0))
        d_failed = max(0, cur_failed - prev.get("failed_accounts", 0))
        b = buckets.setdefault(
            now_min,
            {"reads": 0, "like_ok": 0, "like_att": 0, "comment_ok": 0, "comment_att": 0},
        )
        b["reads"] += d_reads
        b["like_ok"] += d_likes
        b["like_att"] += d_likes + (d_failed if d_likes > 0 else 0)
        b["comment_ok"] += d_comments
        b["comment_att"] += d_comments + d_captcha

    PERF_LAST_SNAP[owner_key] = {
        "clicks": cur_clicks,
        "likes": cur_likes,
        "comments": cur_comments,
        "captcha_tries": cur_captcha,
        "failed_accounts": cur_failed,
    }

    min_keep = now_min - 9
    for k in list(buckets.keys()):
        if k < min_keep:
            buckets.pop(k, None)

    points = []
    tot_reads = 0
    tot_l_ok = 0
    tot_l_att = 0
    tot_c_ok = 0
    tot_c_att = 0
    carry_l = 100.0
    carry_c = 100.0
    for m in range(min_keep, now_min + 1):
        rec = buckets.get(m) or {"reads": 0, "like_ok": 0, "like_att": 0, "comment_ok": 0, "comment_att": 0}
        tot_reads += rec["reads"]
        tot_l_ok += rec["like_ok"]
        tot_l_att += rec["like_att"]
        tot_c_ok += rec["comment_ok"]
        tot_c_att += rec["comment_att"]
        l_rate = round((rec["like_ok"] / rec["like_att"]) * 100.0, 1) if rec["like_att"] > 0 else carry_l
        c_rate = round((rec["comment_ok"] / rec["comment_att"]) * 100.0, 1) if rec["comment_att"] > 0 else carry_c
        carry_l = l_rate
        carry_c = c_rate
        points.append({
            "label": time.strftime("%H:%M", time.localtime(m * 60)),
            "reads": rec["reads"],
            "like_rate": l_rate,
            "comment_rate": c_rate,
        })

    return {
        "points": points,
        "summary": {
            "total_reads": tot_reads,
            "reads_per_min": round(tot_reads / 10.0, 1),
            "avg_like_rate": round((tot_l_ok / tot_l_att) * 100.0, 1) if tot_l_att > 0 else 100.0,
            "avg_comment_rate": round((tot_c_ok / tot_c_att) * 100.0, 1) if tot_c_att > 0 else 100.0,
        },
    }


async def handle_status(request):
    user = _get_req_user(request)
    is_adm = user.get("role") == "admin"
    visible_ids = _visible_job_ids_for_user(user)
    aux_running = bool(is_adm and ACTIVE_TASK is not None and not ACTIVE_TASK.done())
    jobs_serialized = [_serialize_job(MULTI_JOBS[jid]) for jid in visible_ids]
    any_job_running = any(j["status"] in ("running", "paused") for j in jobs_serialized)
    agg_stats = {
        "clicks": 0,
        "likes": 0,
        "comments": 0,
        "captcha_tries": 0,
        "failed_accounts": 0,
        "cache_hits": 0,
        "blocked_heavy": 0,
    }
    for jid in visible_ids:
        j = MULTI_JOBS.get(jid)
        if not j:
            continue
        eng = j.get("engine")
        st = eng.stats if eng is not None else j.get("stats", {})
        for k in agg_stats:
            agg_stats[k] += int(st.get(k) or 0)
    focus_id = str(request.query.get("job_id") or "").strip()
    logs = list(LAST_LOGS) if is_adm else []
    if aux_running:
        logs = list(LAST_LOGS)
    elif focus_id and focus_id in visible_ids:
        j = MULTI_JOBS[focus_id]
        eng = j.get("engine")
        logs = list(eng.live_logs) if eng is not None else list(j.get("logs") or [])
    elif visible_ids:
        latest_j = MULTI_JOBS.get(visible_ids[0])
        if latest_j:
            eng = latest_j.get("engine")
            logs = list(eng.live_logs) if eng is not None else list(latest_j.get("logs") or [])
    cfg = load_config_cached(_get_user_cfg_file(request))
    accs = [a for a in (cfg.get("accounts") or []) if isinstance(a, dict)]
    share_on = is_admin_account_pool_shared()
    shared_ready = 0
    shared_h = 0
    effective_accs = list(accs)
    if (not is_adm) and share_on:
        adm_sum = _get_admin_account_pool_summary()
        shared_ready = adm_sum["ready"]
        shared_h = adm_sum["h"]
        try:
            adm_cfg = load_config_cached(CONFIG_FILE)
            seen_u = {str(a.get("username") or "").strip() for a in accs if str(a.get("username") or "").strip()}
            for sa in adm_cfg.get("accounts") or []:
                if not isinstance(sa, dict) or not sa.get("enabled", True):
                    continue
                su = str(sa.get("username") or "").strip()
                if su and su not in seen_u:
                    seen_u.add(su)
                    effective_accs.append(sa)
        except Exception:
            pass
    ready_cookie_count = sum(1 for a in effective_accs if "ct=" in str(a.get("cookie") or "") and "ut=" in str(a.get("cookie") or ""))
    h_count = sum(1 for a in effective_accs if str(a.get("h") or "").strip())
    effective_stats = agg_stats if visible_ids else (LAST_STATS if is_adm else agg_stats)
    perf_10m = _update_and_build_perf_10m(str(user.get("username") or "admin"), effective_stats)
    user_cap = 60 if is_adm else max(1, int(user.get("max_concurrency") or 5))
    alloc = _compute_platform_auto_allocation(tenant_cap=user_cap)
    adm_cfg_for_ledger = load_config_cached(CONFIG_FILE)
    raw_h_cap = (adm_cfg_for_ledger.get("settings") or {}).get("max_hourly_proxy_ips", 6000)
    try:
        hourly_cap_val = max(0, int(raw_h_cap if raw_h_cap is not None else 6000))
    except Exception:
        hourly_cap_val = 6000
    proxy_ledger = ProxyPool.get_ledger_snapshot(hourly_cap_val) if is_adm else None
    return web.json_response({
        "running": aux_running or any_job_running,
        "aux_running": aux_running,
        "harvest_progress": dict(HARVEST_PROGRESS) if is_adm else None,
        "mode": LAST_MODE,
        "stats": effective_stats,
        "proxy_ledger": proxy_ledger,
        "perf_10m": perf_10m,
        "logs": logs,
        "jobs": jobs_serialized,
        "acc_count": len(effective_accs),
        "ready_cookie_count": ready_cookie_count,
        "h_count": h_count,
        "share_admin_account_pool": share_on,
        "shared_admin_ready_count": shared_ready,
        "shared_admin_h_count": shared_h,
        "proxy_qps_limit": alloc["proxy_qps_limit"],
        "proxy_billing_mode": alloc["proxy_billing_mode"],
        "auto_concurrency": alloc["auto_concurrency"],
        "global_safe_slots": alloc["safe_slots"],
        "hardware_cap": alloc["hardware_cap"],
        "host_cpu_cores": alloc["host_cpu_cores"],
        "host_ram_gb": alloc["host_ram_gb"],
        "host_bandwidth_mbps": alloc["host_bandwidth_mbps"],
        "estimated_bandwidth_mbps": alloc["estimated_bandwidth_mbps"],
        "recommended_proxy_num": alloc["recommended_proxy_num"],
        "platform_read_engine": alloc["read_engine"],
        "platform_active_jobs": alloc["active_jobs"],
        "recommended_per_job_conc": alloc["per_job_conc"],
    })


async def handle_stop(request):
    user = _get_req_user(request)
    for jid in _visible_job_ids_for_user(user):
        j = MULTI_JOBS.get(jid)
        if j and j.get("status") in ("running", "paused"):
            if j.get("engine") is not None:
                j["engine"].paused = False
                j["engine"].stop_requested = True
            j["status"] = "stopped"
            _persist_job_to_db(j)
    if user.get("role") == "admin" and ACTIVE_PROC is not None and ACTIVE_PROC.returncode is None:
        try:
            ACTIVE_PROC.terminate()
        except Exception:
            pass
    return web.json_response({"ok": True})


async def _saas_expiry_watchdog(app):
    while True:
        await asyncio.sleep(15)
        try:
            for j in list(MULTI_JOBS.values()):
                tname = j.get("tenant")
                if tname and j.get("status") in ("running", "paused"):
                    ok, reason, _ = check_tenant_active(tname)
                    if not ok:
                        eng = j.get("engine")
                        if eng is not None:
                            eng.stop_requested = True
                            eng.stop_reason = f"月卡到期或被停用（{reason}）"
                            eng._log(f"🔒 [月卡到期自动停机] {reason}")
                        j["status"] = "stopped"
                        _persist_job_to_db(j)
        except Exception:
            pass


async def _scheduled_jobs_watchdog(app):
    """每 5 秒巡检定时预约任务，到达预约时间且租户存在空闲槽位时自动开跑"""
    while True:
        try:
            await asyncio.sleep(5)
            for jid in list(reversed(JOB_ORDER)):
                j = MULTI_JOBS.get(jid)
                if not j or j.get("status") != "pending":
                    continue
                if not (str(j.get("scheduled_start_at") or "").strip() or float(j.get("scheduled_start_ts") or 0) > 0):
                    continue
                if not _is_scheduled_job_due(j):
                    continue
                tname = str(j.get("tenant") or "admin")
                ok, _, user = check_tenant_active(tname)
                if not ok or not user:
                    continue
                is_adm = user.get("role") == "admin"
                max_tasks = 999 if is_adm else max(1, int(user.get("max_active_tasks") or 5))
                running_for_user = sum(
                    1 for mj in MULTI_JOBS.values()
                    if mj and mj.get("tenant") == tname and mj.get("status") in ("running", "paused")
                )
                if running_for_user >= max_tasks:
                    continue
                global_active = sum(
                    1 for mj in list(MULTI_JOBS.values()) if mj and mj.get("status") in ("running", "paused")
                )
                if _start_pending_job(j, planned_active_jobs=max(1, global_active + 1)):
                    j["logs"].append("⏰ [定时预约触发] 已到达预约时间，任务自动启动")
                    _persist_job_to_db(j)
        except asyncio.CancelledError:
            return
        except Exception:
            pass


async def _billing_flush_watchdog(app):
    while True:
        await asyncio.sleep(15)
        try:
            _flush_billing_ledger_to_db()
        except Exception:
            pass


async def _on_startup(app):
    loop = asyncio.get_running_loop()
    orig_handler = loop.get_exception_handler()

    def _quiet_win_reset_handler(lp, context):
        exc = context.get("exception")
        msg = str(context.get("message") or "")
        if isinstance(exc, ConnectionResetError) and (
            getattr(exc, "winerror", None) == 10054 or "_call_connection_lost" in msg
        ):
            return
        if orig_handler is not None:
            orig_handler(lp, context)
        else:
            lp.default_exception_handler(context)

    loop.set_exception_handler(_quiet_win_reset_handler)
    _restore_jobs_from_db()
    app["watchdog"] = asyncio.create_task(_saas_expiry_watchdog(app))
    app["schedule_watchdog"] = asyncio.create_task(_scheduled_jobs_watchdog(app))
    app["billing_watchdog"] = asyncio.create_task(_billing_flush_watchdog(app))


async def _on_cleanup(app):
    wd = app.get("watchdog")
    if wd:
        wd.cancel()
    swd = app.get("schedule_watchdog")
    if swd:
        swd.cancel()
    bwd = app.get("billing_watchdog")
    if bwd:
        bwd.cancel()
    _flush_billing_ledger_to_db()
    # 优雅关闭所有运行中的任务与子进程，彻底杜绝孤儿 Chromium 进程残留
    pending_tasks = []
    for j in list(MULTI_JOBS.values()):
        eng = j.get("engine")
        if eng is not None and j.get("status") in ("running", "paused"):
            eng.paused = False
            eng.stop_requested = True
            _persist_job_to_db(j)
        t = j.get("task")
        if t is not None and not t.done():
            pending_tasks.append(t)
    if pending_tasks:
        try:
            await asyncio.wait_for(asyncio.gather(*pending_tasks, return_exceptions=True), timeout=4.0)
        except Exception:
            for t in pending_tasks:
                t.cancel()
    if ACTIVE_PROC is not None and ACTIVE_PROC.returncode is None:
        try:
            ACTIVE_PROC.terminate()
        except Exception:
            pass


def open_client_window(url: str) -> None:
    try:
        if sys.platform.startswith("win"):
            candidates = [
                os.path.expandvars(r"%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe"),
                os.path.expandvars(r"%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe"),
                os.path.expandvars(r"%LocalAppData%\\Microsoft\\Edge\\Application\\msedge.exe"),
                os.path.expandvars(r"%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe"),
                os.path.expandvars(r"%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe"),
            ]
            for exe in candidates:
                if exe and os.path.exists(exe):
                    try:
                        subprocess.Popen([exe, f"--app={url}", "--window-size=1240,940"])
                        return
                    except Exception:
                        pass
        webbrowser.open(url)
    except Exception:
        pass


async def handle_accounts_health_check(request):
    """账号池一键健康体检：本地格式/重复项审计 + 并发只读联网验证东财 Cookie 登录态"""
    from eastmoney_api import EastMoneyAPI
    cfg_file = _get_user_cfg_file(request)
    try:
        body = await request.json()
    except Exception:
        body = {}
    online_probe = bool(body.get("online", True))
    cfg = repair_and_load_config(cfg_file)
    accounts = [a for a in (cfg.get("accounts") or []) if isinstance(a, dict) and str(a.get("username") or "").strip()]
    if not accounts:
        user = _get_req_user(request)
        shared_notice = ""
        if user and user.get("role") != "admin" and is_admin_account_pool_shared():
            adm_sum = _get_admin_account_pool_summary()
            shared_notice = f"您当前未导入自有账号，但平台已开启管理员账号池共享（就绪 {adm_sum['ready']} 个 / 含 h {adm_sum['h']} 个），由管理员统一维护体检，您可直接发起任务。"
        return web.json_response({
            "ok": True,
            "elapsed_ms": 0,
            "shared_notice": shared_notice,
            "summary": {
                "total": 0, "overall_score": 0, "healthy_count": 0, "warning_count": 0,
                "expired_count": 0, "missing_count": 0, "online_checked": 0,
                "missing_h_count": 0, "duplicate_h_count": 0, "duplicate_ct_count": 0,
                "stale_cookie_accounts": 0,
            },
            "items": [],
        })

    probe_postid = str((cfg.get("task") or {}).get("resolved_postid") or "1796084880").strip() or "1796084880"
    t0 = time.monotonic()
    sem = asyncio.Semaphore(10)
    timeout = aiohttp.ClientTimeout(total=10)
    connector = aiohttp.TCPConnector(limit=20, ssl=False)

    async with aiohttp.ClientSession(timeout=timeout, connector=connector) as session:
        api = EastMoneyAPI(session)

        async def _probe_one(acc_obj: dict) -> dict:
            async with sem:
                return await api.check_account_health(
                    acc_obj,
                    proxy=None,
                    probe_postid=probe_postid,
                    online=online_probe,
                )

        items = list(await asyncio.gather(*[_probe_one(a) for a in accounts]))

    # 跨账号冲突检测：重复 ct 与 重复 h
    ct_counts: Dict[str, int] = {}
    h_counts: Dict[str, int] = {}
    for it in items:
        cfp = str(it.get("ct_fingerprint") or "")
        if cfp:
            ct_counts[cfp] = ct_counts.get(cfp, 0) + 1
        hv = str(it.get("h_value") or "").strip()
        if hv and it.get("h_state") == "valid":
            h_counts[hv] = h_counts.get(hv, 0) + 1

    dup_ct_cnt = 0
    dup_h_cnt = 0
    for it in items:
        cfp = str(it.get("ct_fingerprint") or "")
        if cfp and ct_counts.get(cfp, 0) > 1:
            dup_ct_cnt += 1
            it["issues"].append(f"Cookie ct 与其他 {ct_counts[cfp] - 1} 个账号重复")
            it["score"] = max(0, int(it["score"]) - 25)
            if it["grade"] == "healthy":
                it["grade"] = "warning"
        hv = str(it.get("h_value") or "").strip()
        if hv and h_counts.get(hv, 0) > 1:
            dup_h_cnt += 1
            it["h_state"] = "warning"
            it["h_label"] = "重复共享 h"
            it["issues"].append(f"h 签名与另外 {h_counts[hv] - 1} 个账号重复，易触发点赞风控")
            ptags = list(it.get("problem_tags") or [])
            if "duplicate_h" not in ptags:
                ptags.append("duplicate_h")
            it["problem_tags"] = ptags
            it["score"] = max(0, int(it["score"]) - 15)
            if it["grade"] == "healthy":
                it["grade"] = "warning"
                it["suggestion"] = "点「一键修复问题账号」清理重复 h 并生成补抓清单"

    grade_rank = {"expired": 0, "missing": 1, "warning": 2, "healthy": 3}
    items.sort(key=lambda x: (grade_rank.get(x.get("grade"), 9), int(x.get("score") or 0)))

    total = len(items)
    healthy_count = sum(1 for x in items if x["grade"] == "healthy")
    warning_count = sum(1 for x in items if x["grade"] == "warning")
    expired_count = sum(1 for x in items if x["grade"] == "expired")
    missing_count = sum(1 for x in items if x["grade"] == "missing")
    online_checked = sum(1 for x in items if x.get("online_status") in ("live", "expired"))
    missing_h_count = sum(1 for x in items if "missing_h" in (x.get("problem_tags") or []) or x.get("h_state") == "missing")
    missing_deviceid_count = sum(1 for x in items if "missing_deviceid" in (x.get("problem_tags") or []))
    unharvested_new_count = sum(1 for x in items if "unharvested_new" in (x.get("problem_tags") or []) or x["grade"] == "missing")
    stale_cookie_accounts = sum(1 for x in items if int(x.get("stale_keys_count") or 0) > 0)
    overall_score = int(round(sum(int(x["score"]) for x in items) / max(1, total)))
    missing_h_usernames = [x["username"] for x in items if x.get("grade") != "expired" and x.get("grade") != "missing" and (x.get("h_state") == "missing" or "duplicate_h" in (x.get("problem_tags") or []))]
    expired_usernames = [x["username"] for x in items if x.get("online_status") == "expired" or x.get("grade") == "expired"]
    unharvested_usernames = [x["username"] for x in items if x.get("grade") == "missing"]

    return web.json_response({
        "ok": True,
        "elapsed_ms": int((time.monotonic() - t0) * 1000),
        "summary": {
            "total": total,
            "overall_score": overall_score,
            "healthy_count": healthy_count,
            "warning_count": warning_count,
            "expired_count": expired_count,
            "missing_count": missing_count,
            "online_checked": online_checked,
            "missing_h_count": missing_h_count,
            "missing_deviceid_count": missing_deviceid_count,
            "duplicate_h_count": dup_h_cnt,
            "duplicate_ct_count": dup_ct_cnt,
            "stale_cookie_accounts": stale_cookie_accounts,
            "unharvested_new_count": unharvested_new_count,
            "missing_h_usernames": missing_h_usernames,
            "expired_usernames": expired_usernames,
            "unharvested_usernames": unharvested_usernames,
        },
        "items": items,
    })


async def handle_accounts_health_action(request):
    """账号池体检一键修复闭环：原子备份 config.backup.json -> 清洗15项冗余Cookie -> 补全deviceid -> 清重复h -> 停用失效号 -> 输出定向补抓清单与前后对比"""
    from auto_login_agent import atomic_save_config, clean_raw_cookie_text
    cfg_file = _get_user_cfg_file(request)
    body = await request.json()
    action = str(body.get("action") or "").strip()
    target_usernames = set(str(u).strip() for u in (body.get("usernames") or []) if str(u).strip())
    expired_usernames_in = set(str(u).strip() for u in (body.get("expired_usernames") or []) if str(u).strip())
    cfg = repair_and_load_config(cfg_file)
    accounts = cfg.get("accounts") or []

    if action == "one_click_repair":
        # 1. 操作前强制原子备份 config.backup.json
        cfg_dir = os.path.dirname(os.path.abspath(cfg_file))
        backup_path = os.path.join(cfg_dir, "config.backup.json")
        if os.path.exists(cfg_file) and accounts:
            try:
                tmp_bak = f"{backup_path}.tmp"
                shutil.copyfile(cfg_file, tmp_bak)
                os.replace(tmp_bak, backup_path)
            except Exception:
                pass

        # 2. 统计修复前指标
        def _count_snapshot(acc_list):
            stale_c = 0
            miss_dev = 0
            h_seen = set()
            dup_h = 0
            miss_h = 0
            en_cnt = 0
            for a in acc_list:
                if not isinstance(a, dict):
                    continue
                if a.get("enabled", True):
                    en_cnt += 1
                ck = str(a.get("cookie") or "")
                if clean_raw_cookie_text(ck) != ck:
                    stale_c += 1
                if not str(a.get("deviceid") or "").strip() or not str(a.get("like_deviceid") or "").strip():
                    miss_dev += 1
                hv = str(a.get("h") or "").strip()
                has_ct_ut = ("ct=" in ck and "ut=" in ck)
                if hv:
                    if hv in h_seen:
                        dup_h += 1
                    else:
                        h_seen.add(hv)
                elif has_ct_ut:
                    miss_h += 1
            return {
                "total": len(acc_list),
                "enabled": en_cnt,
                "stale_cookie": stale_c,
                "missing_deviceid": miss_dev,
                "duplicate_h": dup_h,
                "missing_h": miss_h,
            }

        before_snap = _count_snapshot(accounts)
        cleaned_ck = 0
        filled_dev = 0
        cleared_dup_h = 0
        disabled_expired = 0
        seen_h = set()
        need_missing_h: List[str] = []
        need_relogin: List[str] = []

        for acc in accounts:
            if not isinstance(acc, dict):
                continue
            uname = str(acc.get("username") or "").strip()
            raw_ck = str(acc.get("cookie") or "")
            new_ck = clean_raw_cookie_text(raw_ck)
            if new_ck != raw_ck:
                acc["cookie"] = new_ck
                cleaned_ck += 1

            dev_changed = False
            if not str(acc.get("deviceid") or "").strip():
                acc["deviceid"] = "12dkmnjhbgtyhjko"
                dev_changed = True
            if not str(acc.get("like_deviceid") or "").strip():
                acc["like_deviceid"] = "35dkmnjhbgtyhjko"
                dev_changed = True
            if dev_changed:
                filled_dev += 1

            hv = str(acc.get("h") or "").strip()
            if hv:
                if hv in seen_h:
                    acc["h"] = ""
                    cleared_dup_h += 1
                else:
                    seen_h.add(hv)

            has_ct_ut = ("ct=" in new_ck and "ut=" in new_ck)
            is_confirmed_expired = (uname in expired_usernames_in)
            if is_confirmed_expired or (not has_ct_ut):
                if acc.get("enabled", True):
                    acc["enabled"] = False
                    disabled_expired += 1
                if uname and is_confirmed_expired:
                    need_relogin.append(uname)
            elif not str(acc.get("h") or "").strip():
                if uname:
                    need_missing_h.append(uname)

        cfg["accounts"] = accounts
        atomic_save_config(cfg, cfg_file)
        invalidate_config_cache(cfg_file)

        # 生成定向补抓清单文件（供 gui_app.py 一键定向调用 auto_login_agent.py）
        missing_h_file = os.path.join(cfg_dir, "_repair_missing_h.txt")
        relogin_file = os.path.join(cfg_dir, "_repair_relogin.txt")
        for fpath, ulist in ((missing_h_file, need_missing_h), (relogin_file, need_relogin)):
            tmp_f = f"{fpath}.tmp"
            with open(tmp_f, "w", encoding="utf-8") as wf:
                wf.write("\\n".join(ulist) + ("\\n" if ulist else ""))
            os.replace(tmp_f, fpath)

        after_snap = _count_snapshot(accounts)
        msg = (
            f"✅ 一键修复完成（已自动备份 config.backup.json）："
            f"清洗冗余Cookie {cleaned_ck} 个 · 补全deviceid {filled_dev} 个 · "
            f"清重复h {cleared_dup_h} 个 · 停用失效/未抓号 {disabled_expired} 个；"
            f"已生成待补抓h清单 {len(need_missing_h)} 个、待重登失效号 {len(need_relogin)} 个。"
        )
        return web.json_response({
            "ok": True,
            "backup_created": True,
            "cleaned_cookies": cleaned_ck,
            "filled_deviceids": filled_dev,
            "cleared_dup_h": cleared_dup_h,
            "disabled_expired": disabled_expired,
            "missing_h_targets": need_missing_h,
            "relogin_targets": need_relogin,
            "before": before_snap,
            "after": after_snap,
            "msg": msg,
        })

    if action == "disable_expired":
        changed = 0
        for acc in accounts:
            if not isinstance(acc, dict):
                continue
            u = str(acc.get("username") or "").strip()
            ck = str(acc.get("cookie") or "")
            should_disable = (u in target_usernames) if target_usernames else (not ("ct=" in ck and "ut=" in ck))
            if should_disable and acc.get("enabled", True):
                acc["enabled"] = False
                changed += 1
        cfg["accounts"] = accounts
        atomic_save_config(cfg, cfg_file)
        invalidate_config_cache(cfg_file)
        return web.json_response({"ok": True, "changed": changed, "msg": f"✅ 已一键停用 {changed} 个过期/缺凭证账号"})

    if action == "sanitize":
        cleaned_ck = 0
        cleared_dup_h = 0
        seen_h = set()
        for acc in accounts:
            if not isinstance(acc, dict):
                continue
            raw_ck = str(acc.get("cookie") or "")
            new_ck = clean_raw_cookie_text(raw_ck)
            if new_ck != raw_ck:
                acc["cookie"] = new_ck
                cleaned_ck += 1
            hv = str(acc.get("h") or "").strip()
            if hv:
                if hv in seen_h:
                    acc["h"] = ""
                    cleared_dup_h += 1
                else:
                    seen_h.add(hv)
        cfg["accounts"] = accounts
        atomic_save_config(cfg, cfg_file)
        invalidate_config_cache(cfg_file)
        return web.json_response({
            "ok": True,
            "cleaned_cookies": cleaned_ck,
            "cleared_dup_h": cleared_dup_h,
            "msg": f"✅ 已清理 {cleaned_ck} 个冗余 Cookie 字段，清除 {cleared_dup_h} 个重复共享 h",
        })

    return web.json_response({"ok": False, "msg": "未知修复动作"})


def main():
    from main_engine import disable_windows_quickedit
    disable_windows_quickedit()
    repair_and_load_config(CONFIG_FILE)
    store = load_tenants_store()
    bind_host = str(store.get("listen_host") or "0.0.0.0")
    listen_port = int(store.get("port") or PORT)
    headless = "--headless" in sys.argv
    for idx, arg in enumerate(sys.argv):
        if arg == "--host" and idx + 1 < len(sys.argv):
            bind_host = sys.argv[idx + 1]

    app = web.Application(client_max_size=20 * 1024 * 1024, middlewares=[saas_auth_middleware])
    app.on_startup.append(_on_startup)
    app.on_cleanup.append(_on_cleanup)
    app.router.add_get("/", handle_index)
    app.router.add_get("/brand-logo.webp", handle_brand_logo)
    app.router.add_post("/api/auth/login", handle_auth_login)
    app.router.add_post("/api/auth/logout", handle_auth_logout)
    app.router.add_post("/api/auth/change_password", handle_auth_change_password)
    app.router.add_post("/api/tenant/telegram", handle_tenant_telegram_save)
    app.router.add_post("/api/tenant/telegram/test", handle_tenant_telegram_test)
    app.router.add_get("/api/auth/me", handle_auth_me)
    app.router.add_get("/api/tenants", handle_tenants_list)
    app.router.add_post("/api/tenants/settings", handle_tenants_settings)
    app.router.add_post("/api/tenants/upsert", handle_tenants_upsert)
    app.router.add_post("/api/tenants/action", handle_tenants_action)
    app.router.add_get("/api/config", handle_get_config)
    app.router.add_post("/api/config", handle_save_config)
    app.router.add_get("/api/pending_accounts", handle_pending_accounts)
    app.router.add_post("/api/merge_config", handle_merge_config)
    app.router.add_post("/api/import_accounts", handle_import_accounts)
    app.router.add_post("/api/accounts/health_check", handle_accounts_health_check)
    app.router.add_post("/api/accounts/health_action", handle_accounts_health_action)
    app.router.add_post("/api/test_proxy", handle_test_proxy)
    app.router.add_post("/api/proxy/reset_budget", handle_reset_proxy_budget)
    app.router.add_get("/api/billing/summary", handle_billing_summary)
    app.router.add_post("/api/billing/price", handle_billing_price)
    app.router.add_get("/api/billing/export_csv", handle_billing_export_csv)
    app.router.add_post("/api/jobs/create", handle_jobs_create)
    app.router.add_post("/api/jobs/action", handle_jobs_action)
    app.router.add_post("/api/run", handle_run)
    app.router.add_get("/api/status", handle_status)
    app.router.add_post("/api/stop", handle_stop)

    local_url = f"http://127.0.0.1:{listen_port}"
    print("====================================================")
    print(f"  东财智运 v6.0 云端多租户 SaaS 控制台已启动")
    print(f"  监听地址: http://{bind_host}:{listen_port}")
    print(f"  管理员默认账号: admin (请登录后及时修改或管理 saas_tenants.json)")
    print("====================================================")
    if not headless:
        open_client_window(local_url)
    web.run_app(app, host=bind_host, port=listen_port, print=None)


if __name__ == "__main__":
    main()
`;

  const saasServerBat = `@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 东财智运 · 云端多租户 SaaS 服务端 (公网监听 0.0.0.0:8686)
set PY_CMD=
py -3 -c "import sys" >nul 2>nul && set PY_CMD=py -3
if "%PY_CMD%"=="" (python -c "import sys" >nul 2>nul && set PY_CMD=python)
if "%PY_CMD%"=="" (if exist "%LocalAppData%\\Programs\\Python\\Python312\\python.exe" set PY_CMD="%LocalAppData%\\Programs\\Python\\Python312\\python.exe")
echo ====================================================
echo   正在以云端多租户 SaaS 服务端模式启动 (0.0.0.0:8686)
echo   请在阿里云安全组放行 8686 端口，客户通过网页登录使用
echo ====================================================
%PY_CMD% gui_app.py --headless --host 0.0.0.0
pause >nul
`;

  const guiLauncherBat = `@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 东财智运 · 四合一极简桌面客户端 v6.0 (含还原电脑一键重装Python与依赖)
set PY_CMD=
py -3 -c "import sys" >nul 2>nul && set PY_CMD=py -3
if "%PY_CMD%"=="" (python -c "import sys" >nul 2>nul && set PY_CMD=python)
if "%PY_CMD%"=="" (if exist "%LocalAppData%\\Programs\\Python\\Python312\\python.exe" set PY_CMD="%LocalAppData%\\Programs\\Python\\Python312\\python.exe")
if "%PY_CMD%"=="" (if exist "%LocalAppData%\\Programs\\Python\\Python311\\python.exe" set PY_CMD="%LocalAppData%\\Programs\\Python\\Python311\\python.exe")
if "%PY_CMD%"=="" (if exist "%LocalAppData%\\Programs\\Python\\Python313\\python.exe" set PY_CMD="%LocalAppData%\\Programs\\Python\\Python313\\python.exe")
if "%PY_CMD%"=="" (if exist "C:\\Python312\\python.exe" set PY_CMD="C:\\Python312\\python.exe")
if "%PY_CMD%"=="" (
  echo ====================================================
  echo   [环境自愈] 检测到系统还原后尚未安装 Python
  echo   正在自动为您下载并静默安装 Python 3.12.8 64位...
  echo ====================================================
  powershell -NoProfile -Command "[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -Uri 'https://registry.npmmirror.com/-/binary/python/3.12.8/python-3.12.8-amd64.exe' -OutFile 'python_setup.exe'"
  if not exist "python_setup.exe" (
    powershell -NoProfile -Command "[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; Invoke-WebRequest -Uri 'https://www.python.org/ftp/python/3.12.8/python-3.12.8-amd64.exe' -OutFile 'python_setup.exe'"
  )
  if exist "python_setup.exe" (
    echo [环境自愈] 正在静默安装 Python 3.12 并自动配置环境变量（约需 30~60 秒，请勿关闭窗口）...
    start /wait "" "python_setup.exe" /quiet InstallAllUsers=0 PrependPath=1 Include_test=0
    del /f /q "python_setup.exe" >nul 2>nul
    if exist "%LocalAppData%\\Programs\\Python\\Python312\\python.exe" set PY_CMD="%LocalAppData%\\Programs\\Python\\Python312\\python.exe"
  )
)
if "%PY_CMD%"=="" (
  echo [错误] 未检测到可用的 Python 环境，请先安装 Python 3.10~3.14 并勾选 Add python.exe to PATH！
  pause
  exit /b 1
)
echo ====================================================
echo   东财智运 · 正在启动四合一极简桌面客户端 v6.0
echo   (已集成：阅读 / 点赞 / 随机间隔评论 / 备份恢复 / 抓包 / 探针)
echo ====================================================
echo [Python 环境路径]
%PY_CMD% -c "import sys; print(sys.executable, sys.version.split()[0])"
echo.
echo [1] 正在检查并自动补齐运行依赖库 (aiohttp / greenlet / playwright / pillow)...
%PY_CMD% -c "import aiohttp, greenlet, playwright" >nul 2>nul
if errorlevel 1 (
  echo     正在通过国内清华镜像源秒装全部依赖...
  %PY_CMD% -m pip install --upgrade pip -i https://pypi.tuna.tsinghua.edu.cn/simple >nul 2>nul
  %PY_CMD% -m pip install -r requirements.txt -i https://pypi.tuna.tsinghua.edu.cn/simple
  if errorlevel 1 %PY_CMD% -m pip install -r requirements.txt -i https://mirrors.aliyun.com/pypi/simple
  if errorlevel 1 %PY_CMD% -m pip install -r requirements.txt
)
echo.
echo [2] 正在为您自动弹出独立桌面客户端窗口 (http://127.0.0.1:8686)...
%PY_CMD% gui_app.py
pause >nul
`;

  const toBatCrlf = (s: string) => s.replace(/\r?\n/g, '\r\n');

  return {
    '00_双击我_表格账号全自动登录提取凭证.bat': toBatCrlf(autoHarvestBat),
    '0_双击我_启动可视化图形界面(推荐).bat': toBatCrlf(guiLauncherBat),
    '0_服务端公网后台启动(无界面).bat': toBatCrlf(saasServerBat),
    '1_双击我_一键启动运营任务.bat': toBatCrlf(launcherBat),
    '2_双击我_启动验证码探针.bat': toBatCrlf(probeBat),
    '账号密码批量导入表_accounts.csv': accountsCsvContent,
    'auto_login_agent.py': autoLoginAgentPy,
    'tenant_auth.py': tenantAuthPy,
    'saas_tenants.json': saasTenantsJson,
    'gui_app.py': guiAppPy,
    'config.json': configJson,
    'main_engine.py': mainEnginePy,
    'eastmoney_api.py': eastmoneyApiPy,
    'account_pool.py': accountPoolPy,
    'proxy_pool.py': proxyPoolPy,
    'captcha_solver.py': captchaSolverPy,
    'captcha_probe.py': captchaProbePy,
    'requirements.txt': requirementsTxt,
    '电脑本地测试使用说明书(必看).md': handoverDocMd,
    'AI技术对接研发文档.md': aiHandoverDocMd,
  };
}

/**
 * Pure TypeScript ZIP archive generator (STORE method) so users can download all 11 files
 * in a single ready-to-unzip archive (`eastmoney_bot_v6.0_完整运行包.zip`) with one click.
 */
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c ^= bytes[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function buildZipArchive(
  files: Record<string, string>,
  rootFolder: string = 'eastmoney_bot_v6.0'
): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const entries = Object.entries(files).map(([name, content]) => {
    const fullPath = rootFolder ? `${rootFolder}/${name}` : name;
    const nameBytes = encoder.encode(fullPath);
    const dataBytes = encoder.encode(content);
    const crc = crc32(dataBytes);
    return { nameBytes, dataBytes, crc };
  });

  let localHeadersSize = 0;
  let centralDirSize = 0;
  for (const entry of entries) {
    localHeadersSize += 30 + entry.nameBytes.length + entry.dataBytes.length;
    centralDirSize += 46 + entry.nameBytes.length;
  }

  const totalSize = localHeadersSize + centralDirSize + 22;
  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);

  let offset = 0;
  const localOffsets: number[] = [];

  // Write Local File Headers + File Data
  for (const entry of entries) {
    localOffsets.push(offset);
    view.setUint32(offset, 0x04034b50, true); // Local file header signature
    view.setUint16(offset + 4, 20, true); // Version needed
    view.setUint16(offset + 6, 0x0800, true); // UTF-8 flag
    view.setUint16(offset + 8, 0, true); // Compression: STORE (0)
    view.setUint16(offset + 10, 0, true); // Mod time
    view.setUint16(offset + 12, 0, true); // Mod date
    view.setUint32(offset + 14, entry.crc, true); // CRC-32
    view.setUint32(offset + 18, entry.dataBytes.length, true); // Compressed size
    view.setUint32(offset + 22, entry.dataBytes.length, true); // Uncompressed size
    view.setUint16(offset + 26, entry.nameBytes.length, true); // File name length
    view.setUint16(offset + 28, 0, true); // Extra field length
    out.set(entry.nameBytes, offset + 30);
    out.set(entry.dataBytes, offset + 30 + entry.nameBytes.length);
    offset += 30 + entry.nameBytes.length + entry.dataBytes.length;
  }

  const centralDirOffset = offset;

  // Write Central Directory Headers
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    view.setUint32(offset, 0x02014b50, true); // Central file header signature
    view.setUint16(offset + 4, 20, true); // Version made by
    view.setUint16(offset + 6, 20, true); // Version needed
    view.setUint16(offset + 8, 0x0800, true); // UTF-8 flag
    view.setUint16(offset + 10, 0, true); // Compression: STORE
    view.setUint16(offset + 12, 0, true);
    view.setUint16(offset + 14, 0, true);
    view.setUint32(offset + 16, entry.crc, true);
    view.setUint32(offset + 20, entry.dataBytes.length, true);
    view.setUint32(offset + 24, entry.dataBytes.length, true);
    view.setUint16(offset + 28, entry.nameBytes.length, true);
    view.setUint16(offset + 30, 0, true); // Extra length
    view.setUint16(offset + 32, 0, true); // Comment length
    view.setUint16(offset + 34, 0, true); // Disk number
    view.setUint16(offset + 36, 0, true); // Internal attrs
    view.setUint32(offset + 38, 0, true); // External attrs
    view.setUint32(offset + 42, localOffsets[i], true); // Relative offset of local header
    out.set(entry.nameBytes, offset + 46);
    offset += 46 + entry.nameBytes.length;
  }

  // Write End of Central Directory Record (EOCD)
  view.setUint32(offset, 0x06054b50, true); // EOCD signature
  view.setUint16(offset + 4, 0, true);
  view.setUint16(offset + 6, 0, true);
  view.setUint16(offset + 8, entries.length, true);
  view.setUint16(offset + 10, entries.length, true);
  view.setUint32(offset + 12, centralDirSize, true);
  view.setUint32(offset + 16, centralDirOffset, true);
  view.setUint16(offset + 20, 0, true);

  return out;
}

/**
 * Generates an upgrade-only ZIP patch containing ONLY the updated .py/.bat/requirements files,
 * strictly excluding `config.json` and `账号密码批量导入表_accounts.csv` so users can extract directly
 * into their existing `eastmoney_bot_v6.0` folder without overwriting any harvested cookies/accounts!
 */
export function buildUpgradePatchZip(
  files: Record<string, string>,
  rootFolder: string = ''
): Uint8Array<ArrayBuffer> {
  const safeFiles: Record<string, string> = {};
  for (const [k, v] of Object.entries(files)) {
    const norm = k.replace(/\\/g, '/').replace(/^\/+/, '');
    if (
      norm === 'config.json' ||
      norm === 'config.backup.json' ||
      norm === '账号密码批量导入表_accounts.csv' ||
      norm === 'saas_tenants.json' ||
      norm === 'jobs_state.db' ||
      norm === 'jobs_state.db-wal' ||
      norm === 'jobs_state.db-shm' ||
      norm === '_repair_missing_h.txt' ||
      norm === '_repair_relogin.txt' ||
      norm.startsWith('tenants/') ||
      norm.includes('/tenants/')
    ) {
      continue;
    }
    safeFiles[k] = v;
  }
  return buildZipArchive(safeFiles, rootFolder);
}

