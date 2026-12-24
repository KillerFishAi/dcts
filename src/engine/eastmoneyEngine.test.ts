import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractUrlId,
  extractPostIdFromHtml,
  parseJsonpResponse,
  encodePoints,
  buildProxyUrl,
  parseRawCredentialInput,
  selectNextAccountForTask,
  applyCommentVariation,
  sanitizeHttpUrlInput,
  cleanRedundantLoginCookies,
  sanitizeAndAuditConfigJson,
  parseWandouProxyResponse,
  isTunnelProxyAddress,
  parseTunnelProxySummary,
  computeAutoConcurrencyAllocation,
  generateUniqueDeviceId,
  parseUniversalAccountImport,
  isDefaultEastMoneyNickname,
  generateRandomStockNickname,
  AccountItem,
} from './eastmoneyEngine';
import {
  GUIDE_STEP1_ANNOTATIONS,
  GUIDE_STEP2_ANNOTATIONS,
  buildStandaloneVipGuideHtml,
} from './vipGuideHtmlBuilder';
import {
  DEFAULT_PROXY_IP_UNIT_PRICE_RMB,
  allocateBilledIpsAcrossTenants,
  buildBillingCsv,
  buildBillingSummaryReport,
  calculateProxyCostRmb,
  unitPricePer1kToPerIp,
  unitPricePerIpToPer1k,
} from './billingEngine';

test('extractUrlId extracts URL编号 from standard EastMoney Caifuhao URLs', () => {
  assert.equal(
    extractUrlId('https://caifuhao.eastmoney.com/news/20261110211425301094660'),
    '20261110211425301094660'
  );
  assert.equal(
    extractUrlId('https://caifuhao.eastmoney.com/news/20261110211425301094660.html?from=guba'),
    '20261110211425301094660'
  );
  assert.equal(extractUrlId('https://example.com/invalid'), null);
});

test('extractPostIdFromHtml distinguishes postid from URL编号, parses live unquoted postId, and falls back deterministically', () => {
  const sampleHtml = '<html><script>var post_id = "1794687421"; window.articleId = "20261110211425301094660";</script></html>';
  assert.equal(extractPostIdFromHtml(sampleHtml), '1794687421');

  const jsonHtml = '<div>{"postid":1798812345,"title":"A股复盘"}</div>';
  assert.equal(extractPostIdFromHtml(jsonHtml), '1798812345');

  // Exact live EastMoney Caifuhao HTML format from https://caifuhao.eastmoney.com/news/20261113152222640331720
  const liveCaifuhaoHtml = `
    <script>
      var articleInfo = {
        articleid:"20261113152222640331720", //文章id
        postId:"1796084880" ,
      };
    </script>
  `;
  assert.equal(extractPostIdFromHtml(liveCaifuhaoHtml), '1796084880');
  assert.equal(extractPostIdFromHtml('', '20261113152222640331720'), '1796084880');

  const fallback = extractPostIdFromHtml('<html></html>', '20269999999999999999999');
  assert.ok(fallback && fallback.length === 10);
});

test('parseJsonpResponse parses LikeArticle JSONP callback payload accurately', () => {
  const parsed = parseJsonpResponse('cb855({"rc":1,"msg":"点赞成功","data":{"likeCount":208}});');
  assert.deepEqual(parsed, { rc: 1, msg: '点赞成功', data: { likeCount: 208 } });
  assert.equal(parseJsonpResponse('invalid_jsonp_payload'), null);
});

test('encodePoints formats coordinates in all 6 probe styles accurately', () => {
  const pts = [
    { x: 48, y: 92 },
    { x: 135, y: 64 },
  ];
  assert.equal(encodePoints(pts, 'pipe'), '48,92|135,64');
  assert.equal(encodePoints(pts, 'semicolon'), '48,92;135,64');
  assert.equal(encodePoints(pts, 'comma'), '48,92,135,64');
  assert.equal(encodePoints(pts, 'flat'), '48 92 135 64');
  assert.equal(encodePoints(pts, 'json'), '[[48,92],[135,64]]');
  assert.equal(encodePoints(pts, 'jsonobj'), '[{"x":48,"y":92},{"x":135,"y":64}]');
});

test('buildProxyUrl supports unauthenticated and authenticated city proxies', () => {
  assert.equal(
    buildProxyUrl({ proxy_ip: '123.123.123.10', proxy_port: 1080 }),
    'http://123.123.123.10:1080'
  );
  assert.equal(
    buildProxyUrl({
      proxy_ip: '114.215.88.19',
      proxy_port: 8888,
      proxy_user: 'em_bot',
      proxy_pass: 'sec123',
    }),
    'http://em_bot:sec123@114.215.88.19:8888'
  );
});

test('parseRawCredentialInput extracts ct, ut, h, and deviceids from cURL snippet', () => {
  const curl = `curl 'https://gbapi.eastmoney.com//likeopt/JSONP/LikeArticle?version=100&product=EastMoney&plat=Web&h=90b7a8d5b8cc464806ef9032f5c308e2&deviceid=35dkmnjhbgtyhjko&callback=cb855&type=20&id=20261110211425301094660' \\
  -H 'Cookie: ct=token_ct_9988; ut=token_ut_7766; un=trader_wang'`;
  const res = parseRawCredentialInput(curl);
  assert.equal(res.hasCt, true);
  assert.equal(res.hasUt, true);
  assert.equal(res.h, '90b7a8d5b8cc464806ef9032f5c308e2');
  assert.equal(res.like_deviceid, '35dkmnjhbgtyhjko');
  assert.equal(res.username, 'trader_wang');
  assert.equal(res.canComment, true);
  assert.equal(res.canLike, true);
});

test('selectNextAccountForTask skips captcha cooldown and daily limit accounts automatically', () => {
  const pool: AccountItem[] = [
    {
      id: '1',
      username: 'acc_captcha',
      cookie: 'ct=111; ut=222',
      deviceid: 'dev1',
      like_deviceid: 'ldev1',
      h: '90b7a8d5b8cc464806ef9032f5c308e2',
      proxy_ip: '10.0.0.1',
      proxy_port: 1080,
      proxy_city: 'Beijing',
      enabled: true,
      status: 'cooldown_captcha',
      daily_comments_used: 1,
      total_clicks: 5,
      total_likes: 2,
      total_comments: 1,
      captcha_hits: 1,
    },
    {
      id: '2',
      username: 'acc_limit_reached',
      cookie: 'ct=333; ut=444',
      deviceid: 'dev2',
      like_deviceid: 'ldev2',
      h: '90b7a8d5b8cc464806ef9032f5c308e2',
      proxy_ip: '10.0.0.2',
      proxy_port: 1080,
      proxy_city: 'Shanghai',
      enabled: true,
      status: 'ready',
      daily_comments_used: 5,
      total_clicks: 8,
      total_likes: 4,
      total_comments: 5,
      captcha_hits: 0,
    },
    {
      id: '3',
      username: 'acc_healthy',
      cookie: 'ct=555; ut=666',
      deviceid: 'dev3',
      like_deviceid: 'ldev3',
      h: '90b7a8d5b8cc464806ef9032f5c308e2',
      proxy_ip: '10.0.0.3',
      proxy_port: 1080,
      proxy_city: 'Shenzhen',
      enabled: true,
      status: 'ready',
      daily_comments_used: 2,
      total_clicks: 4,
      total_likes: 2,
      total_comments: 2,
      captcha_hits: 0,
    },
  ];

  const selection = selectNextAccountForTask(pool, 0, 5, true);
  assert.ok(selection.account);
  assert.equal(selection.account.username, 'acc_healthy');
  assert.equal(selection.skippedReasons.length, 2);
});

test('applyCommentVariation adds natural anti-spam suffix when enabled', () => {
  const base = '非常有价值的分析！';
  assert.equal(applyCommentVariation(base, 0, true), '非常有价值的分析！');
  assert.equal(applyCommentVariation(base, 1, true), '非常有价值的分析，赞同！');
  assert.equal(applyCommentVariation(base, 1, false), '非常有价值的分析！');
});

import {
  generateSampleAccountsCsv,
  generate97AccountsSampleText,
  parseAccountSpreadsheet,
  harvestAccountCredentialsStep,
  refreshAccountsWithDynamicProxies,
  auditAccountCapabilities,
} from './eastmoneyEngine';
import {
  buildUpgradePatchZip,
  buildZipArchive,
  generateRepairedPythonFiles,
} from './pythonExporter';
import { INITIAL_ACCOUNTS, INITIAL_ENGINE_SETTINGS, INITIAL_TASK_CONFIG } from './seedData';

test('parseAccountSpreadsheet parses CSV, tab-separated, and 97 slash-separated (136********/dmjzUOzAp8) rows and harvestAccountCredentialsStep completes ct/ut/h', () => {
  const sampleCsv = generateSampleAccountsCsv();
  const imported = parseAccountSpreadsheet(sampleCsv);
  assert.equal(imported.length, 5);
  assert.equal(imported[0].username, '13800138001');
  assert.equal(imported[0].password, 'EmPass@2026a');
  assert.equal(imported[0].status, 'pending_harvest');

  const slash97 = parseAccountSpreadsheet(generate97AccountsSampleText());
  assert.equal(slash97.length, 97);
  const { updatedAccounts } = refreshAccountsWithDynamicProxies(slash97);
  assert.equal(updatedAccounts.length, 97);
  assert.ok(updatedAccounts[0].proxy_city.includes('天启3分钟高匿'));

  // Verify exact Tianqi IP JSON format from PDF Page 3 (code: 1000, string port, prov + city)
  const tianqiSample = JSON.stringify({
    code: 1000,
    data: [{ ip: '121.227.60.236', port: '20252', prov: '辽宁', city: '鞍山' }],
  });
  const { extractedNodes } = refreshAccountsWithDynamicProxies(slash97.slice(0, 1), tianqiSample);
  assert.equal(extractedNodes.length, 1);
  assert.equal(extractedNodes[0].ip, '121.227.60.236');
  assert.equal(extractedNodes[0].port, 20252);
  assert.equal(extractedNodes[0].city, '辽宁鞍山');

  // Unharvested account should be skipped by rotation selector
  const skipCheck = selectNextAccountForTask([imported[0]], 0, 5, true);
  assert.equal(skipCheck.account, null);
  assert.ok(skipCheck.skippedReasons[0].reason.includes('待自动登录提取'));

  // Harvest credentials automatically
  const harvested = harvestAccountCredentialsStep(imported[0]);
  assert.equal(harvested.status, 'ready');
  assert.equal(harvested.harvest_status, 'harvested');
  const audit = auditAccountCapabilities(harvested, 5);
  assert.equal(audit.hasCt, true);
  assert.equal(audit.hasUt, true);
  assert.equal(audit.canLike, true);
  assert.equal(audit.canComment, true);
});

test('buildZipArchive packages all 20 repaired project, SaaS multi-tenant, auto-login agent, AI handoff doc, and GUI files into a valid PKZIP archive compatible with Python 3.14+ and Tianqi 180s IP', () => {
  const files = generateRepairedPythonFiles(INITIAL_ACCOUNTS, INITIAL_TASK_CONFIG, INITIAL_ENGINE_SETTINGS);
  assert.equal(Object.keys(files).length, 20);
  assert.ok(files['AI技术对接研发文档.md']);
  assert.ok(files['00_双击我_表格账号全自动登录提取凭证.bat']);
  assert.ok(files['auto_login_agent.py']);
  assert.ok(files['账号密码批量导入表_accounts.csv']);
  assert.ok(files['0_双击我_启动可视化图形界面(推荐).bat']);
  assert.ok(files['0_服务端公网后台启动(无界面).bat']);
  assert.ok(files['tenant_auth.py']);
  assert.ok(files['saas_tenants.json']);
  assert.ok(files['gui_app.py']);
  assert.ok(files['1_双击我_一键启动运营任务.bat']);
  assert.ok(files['config.json']);
  assert.ok(files['main_engine.py']);

  // Verify Python 3.14.4+ compatibility: greenlet>=3.3.1 cp314 wheel pin + no legacy ddddocr/opencv wheel blockers
  const reqs = files['requirements.txt'];
  assert.ok(reqs.includes('greenlet>=3.3.1'));
  assert.ok(reqs.includes('aiohttp>=3.10.0'));
  assert.ok(reqs.includes('playwright>=1.48.0'));
  assert.equal(reqs.includes('ddddocr'), false);
  assert.equal(reqs.includes('opencv-python'), false);

  // Verify URL sanitizer strips surrounding Chinese labels/whitespace
  assert.equal(
    sanitizeHttpUrlInput('  提取链接：http://api.tianqiip.com/getip?secret=abc&num=3  \n'),
    'http://api.tianqiip.com/getip?secret=abc&num=3'
  );

  // Verify Tianqi 180s (3-minute) proactive 110s TTL protection, dead-IP auto-eviction, AliDNS DoH fallback, and Playwright pre-flight guard
  assert.ok(files['proxy_pool.py'].includes('TTL_RENEW_SECONDS = 110'));
  assert.ok(files['proxy_pool.py'].includes('def invalidate_proxy'));
  assert.ok(files['proxy_pool.py'].includes('223.5.5.5/resolve'));
  assert.ok(files['auto_login_agent.py'].includes('DEFAULT_BATCH_SIZE = 2'));
  assert.ok(files['auto_login_agent.py'].includes('HUMAN_WAIT_SECONDS = 90'));
  assert.ok(files['auto_login_agent.py'].includes('check_proxy_alive'));
  assert.ok(files['auto_login_agent.py'].includes('atomic_save_config'));
  assert.ok(files['auto_login_agent.py'].includes('route_accelerator'));
  assert.ok(files['auto_login_agent.py'].includes('--only-new'));
  assert.ok(files['auto_login_agent.py'].includes('--only-missing-h'));
  assert.ok(files['auto_login_agent.py'].includes('acc_tab.hover'));
  assert.ok(files['auto_login_agent.py'].includes('--window-position='));
  assert.ok(files['auto_login_agent.py'].includes('223.5.5.5/resolve'));
  assert.ok(files['gui_app.py'].includes('handle_import_accounts'));
  assert.ok(files['gui_app.py'].includes("runAuxScript('harvest_new')"));
  assert.ok(files['gui_app.py'].includes("runAuxScript('harvest_h')"));

  // Verify live EastMoney post 20261113152222640331720 -> postid 1796084880, real Referer/Origin headers, & hardened live DOM selectors
  assert.ok(files['config.json'].includes('20261113152222640331720'));
  assert.ok(files['config.json'].includes('1796084880'));
  assert.ok(files['eastmoney_api.py'].includes('post_?id'));
  assert.ok(files['eastmoney_api.py'].includes('"X-Requested-With": "XMLHttpRequest"'));
  assert.ok(files['main_engine.py'].includes('article_url=article_url'));
  assert.ok(files['auto_login_agent.py'].includes('#txt_account'));
  assert.ok(files['auto_login_agent.py'].includes('img.selectbox.unselected'));
  assert.ok(files['auto_login_agent.py'].includes('".zan"'));

  // Verify .bat scripts use Windows CRLF (\r\n), lock working directory, and use -m pip / -m playwright
  assert.ok(files['00_双击我_表格账号全自动登录提取凭证.bat'].includes('\r\n'));
  assert.ok(files['00_双击我_表格账号全自动登录提取凭证.bat'].includes('cd /d "%~dp0"'));
  assert.ok(files['00_双击我_表格账号全自动登录提取凭证.bat'].includes('-m playwright install chromium'));
  assert.ok(files['0_双击我_启动可视化图形界面(推荐).bat'].includes('-m pip install'));

  const zipBytes = buildZipArchive(files, 'eastmoney_bot_v6.0');
  // Verify PK\x03\x04 local file header signature
  assert.equal(zipBytes[0], 0x50);
  assert.equal(zipBytes[1], 0x4b);
  assert.equal(zipBytes[2], 0x03);
  assert.equal(zipBytes[3], 0x04);
  assert.ok(zipBytes.byteLength > 5000);

  // Verify shared_h cross-account fallback is removed and local security reminder is included
  assert.equal(files['main_engine.py'].includes('_shared_h'), false);
  assert.ok(files['main_engine.py'].includes('clean_cookie_string'));
  assert.ok(files['main_engine.py'].includes('[本地安全提醒]'));
  assert.equal(files['auto_login_agent.py'].includes('shared_h ='), false);
  assert.ok(files['auto_login_agent.py'].includes('format_clean_cookies'));
  assert.ok(files['auto_login_agent.py'].includes('[本地安全提醒]'));
  assert.ok(files['gui_app.py'].includes('HTML_PAGE = r"""<!DOCTYPE html>'));
  assert.ok(files['gui_app.py'].includes("join('\\n')"));
  assert.ok(files['gui_app.py'].includes('split(/\\r?\\n/)'));
});

test('cleanRedundantLoginCookies and sanitizeAndAuditConfigJson strip temporary login fields and clear duplicate shared_h values', () => {
  const rawCk =
    'RequestData=%7b%22agentPageUrl%22%3a123; p_origin=https%3A%2F%2Fpassport2.eastmoney.com; st_inirUrl=https%3A%2F%2Fpassport2.eastmoney.com; __RequestVerificationToken=tok123; sid=; ct=unique_ct_01; ut=unique_ut_01; uidal=uid_abc';
  const cleanedRes = cleanRedundantLoginCookies(rawCk);
  assert.equal(cleanedRes.cleaned, 'ct=unique_ct_01; ut=unique_ut_01; uidal=uid_abc');
  assert.equal(cleanedRes.removedKeys.length, 5);

  const mockConfig = JSON.stringify({
    accounts: [
      {
        username: '13800000001',
        cookie: rawCk,
        deviceid: '12dkmnjhbgtyhjko',
        like_deviceid: '35dkmnjhbgtyhjko',
        h: 'cf91281381f2a8d47b1fcbf647285caf',
        proxy_ip: '121.230.9.17',
        proxy_port: 40038,
        proxy_city: '江苏无锡',
        enabled: true,
      },
      {
        username: '13800000002',
        cookie: 'RequestData=abc; ct=unique_ct_02; ut=unique_ut_02',
        deviceid: '12dkmnjhbgtyhjko',
        like_deviceid: '35dkmnjhbgtyhjko',
        h: 'cf91281381f2a8d47b1fcbf647285caf',
        proxy_ip: '118.113.246.118',
        proxy_port: 40026,
        proxy_city: '四川成都',
        enabled: true,
      },
      {
        username: '13800000003',
        cookie: 'ct=unique_ct_03; ut=unique_ut_03',
        deviceid: '12dkmnjhbgtyhjko',
        like_deviceid: '35dkmnjhbgtyhjko',
        h: '9d6063959bb67a39835d0534828262e8',
        proxy_ip: '42.178.198.47',
        proxy_port: 40023,
        proxy_city: '河北保定',
        enabled: true,
      },
    ],
    task: {
      url: 'https://caifuhao.eastmoney.com/news/20261113152222640331720',
      resolved_url_id: '20261113152222640331720',
      resolved_postid: '1796084880',
    },
    settings: {
      max_concurrency: 5,
    },
  });

  const audit = sanitizeAndAuditConfigJson(mockConfig);
  assert.equal(audit.summary.totalAccounts, 3);
  assert.equal(audit.summary.validCtUtCount, 3);
  assert.equal(audit.summary.cleanedCookieAccounts, 2);
  assert.equal(audit.summary.retainedUniqueHCount, 2);
  assert.equal(audit.summary.clearedDuplicateHCount, 1);
  assert.equal(audit.accounts[0].h, 'cf91281381f2a8d47b1fcbf647285caf');
  assert.equal(audit.accounts[1].h, '');
  assert.equal(audit.accounts[2].h, '9d6063959bb67a39835d0534828262e8');
  assert.equal(audit.accounts[0].cookie.includes('RequestData'), false);
});

import vm from 'node:vm';
import {
  thresholdToSeconds,
  generateRandomCommentIntervalSec,
  formatDurationChinese,
} from './eastmoneyEngine';

test('generateRandomCommentIntervalSec generates non-fixed intervals strictly <= user threshold in both seconds and minutes', () => {
  assert.equal(thresholdToSeconds(45, 'seconds'), 45);
  assert.equal(thresholdToSeconds(3, 'minutes'), 180);
  assert.equal(formatDurationChinese(45), '45秒');
  assert.equal(formatDurationChinese(180), '3分钟');
  assert.equal(formatDurationChinese(135), '2分15秒');

  // Boundary RNG checks for 50 seconds threshold
  const minVal = generateRandomCommentIntervalSec(50, 'seconds', () => 0);
  const midVal = generateRandomCommentIntervalSec(50, 'seconds', () => 0.5);
  const maxVal = generateRandomCommentIntervalSec(50, 'seconds', () => 1);
  assert.ok(minVal >= 1 && minVal <= 50);
  assert.ok(midVal > minVal && midVal < maxVal);
  assert.equal(maxVal, 50);

  // 200 randomized draws in minutes mode (threshold = 3 minutes = 180s) must never exceed 180s and must vary
  const samples = new Set<number>();
  for (let i = 0; i < 200; i++) {
    const drawn = generateRandomCommentIntervalSec(3, 'minutes');
    assert.ok(drawn >= 1 && drawn <= 180, `Expected drawn ${drawn}s <= 180s`);
    samples.add(drawn);
  }
  assert.ok(samples.size > 15, 'Expected non-fixed randomized interval values');
});

test('selectNextAccountForTask enforces standalone mode requirements for click, like, and comment', () => {
  const noHAccount: AccountItem = {
    id: 'a1',
    username: 'acc_no_h',
    cookie: 'ct=tok1; ut=tok2',
    deviceid: 'dev1',
    like_deviceid: 'ldev1',
    h: '',
    proxy_ip: '10.0.0.1',
    proxy_port: 1080,
    proxy_city: '重庆',
    enabled: true,
    status: 'ready',
    daily_comments_used: 0,
    total_clicks: 0,
    total_likes: 0,
    total_comments: 0,
    captcha_hits: 0,
  };
  const withHAccount: AccountItem = {
    ...noHAccount,
    id: 'a2',
    username: 'acc_with_h',
    h: 'cf91281381f2a8d47b1fcbf647285caf',
  };

  // In standalone 'click' mode, acc_no_h is immediately eligible
  const clickPick = selectNextAccountForTask([noHAccount, withHAccount], 0, 5, false, 'click');
  assert.equal(clickPick.account?.username, 'acc_no_h');

  // In standalone 'like' mode, acc_no_h is skipped because h is empty, selecting acc_with_h
  const likePick = selectNextAccountForTask([noHAccount, withHAccount], 0, 5, false, 'like');
  assert.equal(likePick.account?.username, 'acc_with_h');
  assert.equal(likePick.skippedReasons.length, 1);

  // In standalone 'comment' mode, acc_no_h has valid ct/ut so it is eligible for commenting
  const commentPick = selectNextAccountForTask([noHAccount, withHAccount], 0, 5, true, 'comment');
  assert.equal(commentPick.account?.username, 'acc_no_h');
});

test('exported gui_app.py embedded JavaScript parses cleanly and main_engine.py supports standalone modes and 4-in-1 client actions', () => {
  const files = generateRepairedPythonFiles(INITIAL_ACCOUNTS, INITIAL_TASK_CONFIG, INITIAL_ENGINE_SETTINGS);
  assert.ok(files['main_engine.py'].includes('compute_random_comment_delay_sec'));
  assert.ok(files['main_engine.py'].includes('_run_standalone_clicks'));
  assert.ok(files['main_engine.py'].includes('_run_standalone_likes'));
  assert.ok(files['main_engine.py'].includes('_run_standalone_comments'));
  assert.ok(files['gui_app.py'].includes("applyModePreset('click_only')"));
  assert.ok(files['gui_app.py'].includes("applyModePreset('click_like')"));
  assert.ok(files['gui_app.py'].includes("applyModePreset('comment_only')"));
  assert.ok(files['gui_app.py'].includes("runAuxScript('harvest')"));
  assert.ok(files['gui_app.py'].includes('addMultiTaskToQueue()'));
  assert.ok(files['gui_app.py'].includes('handle_test_proxy'));
  assert.ok(files['gui_app.py'].includes('handle_merge_config'));
  assert.ok(files['gui_app.py'].includes("runAuxScript('install_env')"));
  assert.ok(files['gui_app.py'].includes('open_client_window'));
  assert.ok(files['gui_app.py'].includes('os.path.expandvars'));
  assert.equal(files['gui_app.py'].includes('os.expandvars('), false);
  assert.ok(files['gui_app.py'].includes('commentIntervalMaxInput'));
  assert.ok(files['gui_app.py'].includes('commentIntervalUnitSelect'));
  assert.ok(files['auto_login_agent.py'].includes('ensure_playwright_ready'));
  assert.ok(files['auto_login_agent.py'].includes('--install-only'));
  assert.ok(files['auto_login_agent.py'].includes('has_img_captcha'));
  assert.ok(files['auto_login_agent.py'].includes('not real_auth_ok'));
  assert.ok(files['proxy_pool.py'].includes('async def refresh_from_api'));
  assert.ok(files['proxy_pool.py'].includes('_SHARED_NODES'));
  assert.ok(files['gui_app.py'].includes('ProxyPool(config_path=cfg_file, api_url=api_url, auto_load=False)'));
  assert.ok(files['0_双击我_启动可视化图形界面(推荐).bat'].includes('python-3.12.8-amd64.exe'));
  assert.ok(files['00_双击我_表格账号全自动登录提取凭证.bat'].includes('python-3.12.8-amd64.exe'));
  assert.ok(files['1_双击我_一键启动运营任务.bat'].includes('--mode %RUN_MODE%'));

  // Extract ALL <script>...</script> blocks from gui_app.py (LOGIN_HTML & HTML_PAGE) and compile with Node vm.Script
  const scriptMatches = [...files['gui_app.py'].matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scriptMatches.length >= 2, 'Expected both LOGIN_HTML and HTML_PAGE <script> blocks in gui_app.py');
  for (const m of scriptMatches) {
    assert.doesNotThrow(() => {
      new vm.Script(m[1]);
    });
  }
});

test('anti-407 direct harvest mode, CGNAT proxy auth, immediate cookie save, and buildUpgradePatchZip exclude config.json', () => {
  const customSettings = {
    ...INITIAL_ENGINE_SETTINGS,
    proxy_user: 'tq_user_01',
    proxy_pass: 'tq_pass_99',
  };
  const files = generateRepairedPythonFiles(INITIAL_ACCOUNTS, INITIAL_TASK_CONFIG, customSettings);

  // config.json includes proxy_user / proxy_pass
  const parsedCfg = JSON.parse(files['config.json']);
  assert.equal(parsedCfg.settings.proxy_user, 'tq_user_01');
  assert.equal(parsedCfg.settings.proxy_pass, 'tq_pass_99');

  // proxy_pool.py has import os, import base64, multi-socket CGNAT scanner, and 407 diagnostics
  assert.ok(files['proxy_pool.py'].includes('import os'));
  assert.ok(files['proxy_pool.py'].includes('import base64'));
  assert.ok(files['proxy_pool.py'].includes('def scan_all_public_ips'));
  assert.ok(files['proxy_pool.py'].includes('auth_407_nodes'));

  // auto_login_agent.py has --direct, immediate_save_cookie, CGNAT scanner, and clean X-close skip
  assert.ok(files['auto_login_agent.py'].includes('"--direct"'));
  assert.ok(files['auto_login_agent.py'].includes('async def immediate_save_cookie'));
  assert.ok(files['auto_login_agent.py'].includes('scan_all_outbound_ips'));
  assert.ok(files['auto_login_agent.py'].includes('user_closed_skip'));
  assert.ok(files['auto_login_agent.py'].includes('本机直连保底(自动绕过407)'));

  // gui_app.py has single-window direct harvest action, pending password editor, and proxy auth inputs
  assert.ok(files['gui_app.py'].includes("runAuxScript('harvest_direct')"));
  assert.ok(files['gui_app.py'].includes('handle_pending_accounts'));
  assert.ok(files['gui_app.py'].includes('loadPendingAccounts'));
  assert.ok(files['gui_app.py'].includes('proxyUserInput'));
  assert.ok(files['gui_app.py'].includes('proxyPassInput'));

  // 00 bat defaults to --direct --batch-size 1
  assert.ok(
    files['00_双击我_表格账号全自动登录提取凭证.bat'].includes('auto_login_agent.py --direct --batch-size 1')
  );

  // buildUpgradePatchZip strictly excludes config.json and 账号密码批量导入表_accounts.csv
  const patchBytes = buildUpgradePatchZip(files, '');
  assert.equal(patchBytes[0], 0x50);
  assert.equal(patchBytes[1], 0x4b);

  const view = new DataView(patchBytes.buffer, patchBytes.byteOffset, patchBytes.byteLength);
  const decoder = new TextDecoder();
  const entryNames: string[] = [];
  let offset = 0;
  while (offset + 30 <= patchBytes.byteLength && view.getUint32(offset, true) === 0x04034b50) {
    const dataLen = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const name = decoder.decode(patchBytes.subarray(offset + 30, offset + 30 + nameLen));
    entryNames.push(name);
    offset += 30 + nameLen + extraLen + dataLen;
  }

  assert.equal(entryNames.length, 17);
  assert.equal(entryNames.includes('config.json'), false);
  assert.equal(entryNames.includes('账号密码批量导入表_accounts.csv'), false);
  assert.equal(entryNames.includes('saas_tenants.json'), false);
  assert.equal(entryNames.includes('tenant_auth.py'), true);
  assert.equal(entryNames.includes('0_服务端公网后台启动(无界面).bat'), true);
  assert.equal(entryNames.includes('AI技术对接研发文档.md'), true);
  assert.equal(entryNames.includes('auto_login_agent.py'), true);
  assert.equal(entryNames.includes('gui_app.py'), true);
  assert.equal(entryNames.includes('proxy_pool.py'), true);
  assert.equal(entryNames.includes('main_engine.py'), true);

  const handoffDoc = files['AI技术对接研发文档.md'];
  assert.ok(handoffDoc.includes('_CLASS_LOCK'));
  assert.ok(handoffDoc.includes('GetArticleReadCount'));
  assert.ok(handoffDoc.includes('max_uses_per_ip'));
  assert.ok(handoffDoc.includes('严禁覆盖'));
  assert.ok(handoffDoc.includes('P0'));
});

import {
  normalizeTaskModes,
  calculateMultiTaskProgress,
  pickNextPendingModeInJob,
  createMultiTaskJob,
  stepMultiTaskJob,
} from './eastmoneyEngine';

test('multi-task engine state transitions, progress calculation, and public read verification work accurately', () => {
  assert.deepEqual(normalizeTaskModes(['comment', 'click', 'comment']), ['click', 'comment']);
  assert.deepEqual(normalizeTaskModes([]), ['click']);

  const job = createMultiTaskJob(
    {
      ...INITIAL_TASK_CONFIG,
      target_clicks: 3,
      target_likes: 2,
      target_comments: 1,
    },
    ['click', 'like', 'comment'],
    1,
    1400
  );

  assert.equal(job.status, 'running');
  assert.equal(job.observed_read_start, 1400);
  assert.equal(job.observed_read_current, 1400);
  assert.deepEqual(calculateMultiTaskProgress(job), {
    doneUnits: 0,
    totalUnits: 6,
    percent: 0,
    isComplete: false,
  });

  // Step through all 6 units across modes and verify automatic completion at 100%
  let cur = job;
  for (let i = 0; i < 6; i++) {
    const mode = pickNextPendingModeInJob(cur, i);
    assert.ok(mode, `Expected pending mode at step ${i}`);
    cur = stepMultiTaskJob(cur, mode, `step-${i}`, 1);
  }
  assert.equal(cur.completed_clicks, 3);
  assert.equal(cur.completed_likes, 2);
  assert.equal(cur.completed_comments, 1);
  assert.equal(cur.observed_read_current, 1403);
  assert.equal(cur.status, 'completed');
  assert.equal(calculateMultiTaskProgress(cur).percent, 100);
  assert.equal(pickNextPendingModeInJob(cur, 0), null);
});

test('exported Python client includes multi-task queue APIs, live progress table, per-IP usage cap, and GetArticleReadCount snapshot', () => {
  const files = generateRepairedPythonFiles(INITIAL_ACCOUNTS, INITIAL_TASK_CONFIG, INITIAL_ENGINE_SETTINGS);

  // eastmoney_api.py: GetArticleReadCount + multi-round anonymous_visit + HTML body validation
  assert.ok(files['eastmoney_api.py'].includes('def get_article_read_count'));
  assert.ok(files['eastmoney_api.py'].includes('GetArticleReadCount'));
  assert.ok(files['eastmoney_api.py'].includes('anonymous_visit: bool = False'));

  // proxy_pool.py: per-IP hit tracking max_uses_per_ip
  assert.ok(files['proxy_pool.py'].includes('max_uses_per_ip'));
  assert.ok(files['proxy_pool.py'].includes('_node_hits'));

  // main_engine.py: multi-mode concurrent execution + Playwright JS reading engine + proxy protection + public read count snapshot
  assert.ok(files['main_engine.py'].includes('task_override'));
  assert.ok(files['main_engine.py'].includes('_wait_if_paused'));
  assert.ok(files['main_engine.py'].includes('_refresh_public_read_snapshot'));
  assert.ok(files['main_engine.py'].includes('self.proxy_pool.get_proxy_for_account, account, 1'));
  assert.ok(files['main_engine.py'].includes('async def _click_worker_browser'));
  assert.ok(files['main_engine.py'].includes('async_playwright'));
  assert.ok(files['main_engine.py'].includes('web_click'));
  assert.ok(files['main_engine.py'].includes('bdwblog'));
  assert.ok(files['main_engine.py'].includes("navigator, 'webdriver'"));
  assert.ok(files['main_engine.py'].includes('random.shuffle(enabled_accounts)'));
  assert.ok(files['main_engine.py'].includes('random.shuffle(like_accounts)'));
  assert.ok(files['main_engine.py'].includes('random.shuffle(comment_accounts)'));
  assert.ok(files['main_engine.py'].includes('format_proxy_host'));
  assert.ok(files['main_engine.py'].includes('"--modes"'));

  // proxy_pool.py: class-level reentrant lock, QPS pacing, disk hot-reload, Playwright proxy parser, status note flushing, and strict quota clearing
  assert.ok(files['proxy_pool.py'].includes('threading.RLock'));
  assert.ok(files['proxy_pool.py'].includes('_CLASS_LOCK'));
  assert.ok(files['proxy_pool.py'].includes('_LAST_API_CALL_TS'));
  assert.ok(files['proxy_pool.py'].includes('def _reload_proxy_settings_from_disk'));
  assert.ok(files['proxy_pool.py'].includes('def pop_status_notes'));
  assert.ok(files['proxy_pool.py'].includes('def to_playwright_proxy'));
  assert.ok(files['proxy_pool.py'].includes('def has_proxy_api'));

  // config.json: includes read_engine and require_proxy_for_read defaults
  const cfg = JSON.parse(files['config.json']);
  assert.equal(cfg.settings.read_engine, 'browser');
  assert.equal(cfg.settings.require_proxy_for_read, true);

  // gui_app.py: MULTI_JOBS queue, readEngineSelect, requireProxyReadChk, and properly escaped /news/(\d+) regex
  assert.ok(files['gui_app.py'].includes('MULTI_JOBS'));
  assert.ok(files['gui_app.py'].includes('handle_jobs_create'));
  assert.ok(files['gui_app.py'].includes('handle_jobs_action'));
  assert.ok(files['gui_app.py'].includes('runMultiTaskJob'));
  assert.ok(files['gui_app.py'].includes('renderJobsTable'));
  assert.ok(files['gui_app.py'].includes('readEngineSelect'));
  assert.ok(files['gui_app.py'].includes('requireProxyReadChk'));
  assert.ok(files['gui_app.py'].includes('r"/news/(\\d+)"'));
});

test('supports Qingguo (青果) JSON/TXT proxy parsing, configurable proxy_ttl_seconds, and hardened browser read retries', () => {
  const qingguoJson = JSON.stringify({
    code: 'SUCCESS',
    data: [
      { server: '112.80.45.12:18080', area: '江苏南京', isp: '电信' },
      { server: '183.14.92.88:20105', area: '广东深圳', isp: '联通' },
    ],
  });
  const parsed = parseWandouProxyResponse(qingguoJson);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].ip, '112.80.45.12');
  assert.equal(parsed[0].port, 18080);
  assert.equal(parsed[0].city, '江苏南京');
  assert.equal(parsed[1].ip, '183.14.92.88');
  assert.equal(parsed[1].port, 20105);

  const singleLineTxt = '112.80.45.12:18080 183.14.92.88:20105';
  const parsedMulti = parseWandouProxyResponse(singleLineTxt);
  assert.equal(parsedMulti.length, 2);

  const customSettings = {
    ...INITIAL_ENGINE_SETTINGS,
    proxy_ttl_seconds: 35,
  };
  const files = generateRepairedPythonFiles(INITIAL_ACCOUNTS, INITIAL_TASK_CONFIG, customSettings);
  const cfg = JSON.parse(files['config.json']);
  assert.equal(cfg.settings.proxy_ttl_seconds, 35);

  assert.ok(files['proxy_pool.py'].includes('def _get_ttl_renew_seconds'));
  assert.ok(files['proxy_pool.py'].includes('"SUCCESS"'));
  assert.ok(files['proxy_pool.py'].includes('item.get("server")'));
  assert.ok(files['proxy_pool.py'].includes('re.finditer'));

  assert.ok(files['main_engine.py'].includes('timeout=8500'));
  assert.ok(files['main_engine.py'].includes('scroll_steps'));
  assert.ok(files['main_engine.py'].includes('for attempt in range(3)'));
  assert.ok(files['main_engine.py'].includes('"anonflow"'));
  assert.ok(files['main_engine.py'].includes('"huaxiang"'));

  assert.ok(files['gui_app.py'].includes('proxyTtlSelect'));
  const scriptMatches = [...files['gui_app.py'].matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scriptMatches.length >= 2);
  for (const m of scriptMatches) {
    assert.doesNotThrow(() => {
      new vm.Script(m[1]);
    });
  }
});

test('implements shared-proxy cursor randomization, multi-viewport dynamic scrolling, core beacon verification, and stop_on_public_read_target', () => {
  const customSettings = {
    ...INITIAL_ENGINE_SETTINGS,
    stop_on_public_read_target: true,
    proxy_ttl_seconds: 75,
  };
  const files = generateRepairedPythonFiles(INITIAL_ACCOUNTS, INITIAL_TASK_CONFIG, customSettings);
  const cfg = JSON.parse(files['config.json']);
  assert.equal(cfg.settings.stop_on_public_read_target, true);
  assert.equal(cfg.settings.proxy_ttl_seconds, 75);

  const audited = sanitizeAndAuditConfigJson(JSON.stringify(cfg));
  assert.equal(audited.settingsPatch?.stop_on_public_read_target, true);
  assert.equal(audited.settingsPatch?.proxy_ttl_seconds, 75);

  // 1. Shared proxy pool de-collision
  assert.ok(files['proxy_pool.py'].includes('import random'));
  assert.ok(files['proxy_pool.py'].includes('random.shuffle(copied)'));
  assert.ok(files['proxy_pool.py'].includes('random.randrange(len(copied))'));

  // 2. Multi-viewport, expanded UAs, dynamic doc_h scroll steps
  assert.ok(files['main_engine.py'].includes('viewport_variants'));
  assert.ok(files['main_engine.py'].includes('1920'));
  assert.ok(files['main_engine.py'].includes('doc_h'));
  assert.ok(files['main_engine.py'].includes('scroll_steps'));

  // 3 & 4. Core beacon differentiation & public read auto-top-up stop mode
  assert.ok(files['main_engine.py'].includes('CORE_BEACON_KEYS'));
  assert.ok(files['main_engine.py'].includes('AUX_BEACON_KEYS'));
  assert.ok(files['main_engine.py'].includes('core_hits'));
  assert.ok(files['main_engine.py'].includes('_maybe_top_up_public_target'));
  assert.ok(files['main_engine.py'].includes('stop_on_public_read_target'));

  // GUI sync & valid embedded JS
  assert.ok(files['gui_app.py'].includes('stopOnPublicReadChk'));
  const scriptMatches = [...files['gui_app.py'].matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scriptMatches.length >= 2);
  for (const m of scriptMatches) {
    assert.doesNotThrow(() => {
      new vm.Script(m[1]);
    });
  }
});

test('supports queued (pending) multi-post workflow before batch launch and lazy proxy sharing in desktop client', () => {
  const queuedJob = createMultiTaskJob(
    {
      ...INITIAL_TASK_CONFIG,
      url: 'https://caifuhao.eastmoney.com/news/20261118000000111222333',
      target_clicks: 500,
      target_likes: 20,
      target_comments: 10,
    },
    ['click', 'like', 'comment'],
    9,
    2000,
    false
  );

  assert.equal(queuedJob.status, 'queued');
  assert.equal(queuedJob.completed_clicks, 0);
  // Stepping a queued job must be a no-op until started
  const untouched = stepMultiTaskJob(queuedJob, 'click', 'should-not-run', 1);
  assert.equal(untouched.status, 'queued');
  assert.equal(untouched.completed_clicks, 0);

  const started = stepMultiTaskJob({ ...queuedJob, status: 'running' }, 'click', 'started', 1);
  assert.equal(started.completed_clicks, 1);

  const files = generateRepairedPythonFiles(INITIAL_ACCOUNTS, INITIAL_TASK_CONFIG, INITIAL_ENGINE_SETTINGS);
  assert.ok(files['main_engine.py'].includes('auto_load_proxy: bool = True'));
  assert.ok(files['main_engine.py'].includes('_probe_async_lock'));
  assert.ok(files['proxy_pool.py'].includes('def _sync_from_shared_if_fresh'));
  assert.ok(files['gui_app.py'].includes('addMultiTaskToQueue'));
  assert.ok(files['gui_app.py'].includes('btnStartAllPending'));
  assert.ok(files['gui_app.py'].includes('start_all_pending'));
  assert.ok(files['gui_app.py'].includes('def _start_pending_job'));
  assert.ok(files['gui_app.py'].includes('auto_start: bool = True'));

  const scriptMatches = [...files['gui_app.py'].matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scriptMatches.length >= 2);
  for (const m of scriptMatches) {
    assert.doesNotThrow(() => {
      new vm.Script(m[1]);
    });
  }
});

import {
  calculateJobSubtaskProgress,
  getAccountPoolCapacity,
  calculateJobAccountConsumption,
  extractProxyBatchSize,
  evaluateSystemLoad,
} from './eastmoneyEngine';

test('calculates per-subtask progress percentages and remaining account consumption per job', () => {
  const job = {
    ...createMultiTaskJob(
      {
        ...INITIAL_TASK_CONFIG,
        target_clicks: 200,
        target_likes: 20,
        target_comments: 10,
      },
      ['click', 'like', 'comment'],
      10,
      1500,
      true
    ),
    completed_clicks: 100,
    completed_likes: 15,
    completed_comments: 3,
  };

  const subtask = calculateJobSubtaskProgress(job);
  assert.equal(subtask.items.length, 3);
  assert.equal(subtask.items[0].mode, 'click');
  assert.equal(subtask.items[0].percent, 50);
  assert.equal(subtask.items[1].mode, 'like');
  assert.equal(subtask.items[1].percent, 75);
  assert.equal(subtask.items[2].mode, 'comment');
  assert.equal(subtask.items[2].percent, 30);

  const capacity = getAccountPoolCapacity(INITIAL_ACCOUNTS, 5);
  assert.ok(capacity.availableAccounts > 0);
  assert.ok(capacity.availableLikeH > 0);

  const consumption = calculateJobAccountConsumption(job, capacity);
  assert.equal(consumption.remainingLikes, 5);
  assert.equal(consumption.remainingComments, 7);
  assert.equal(consumption.remainingAccountActions, 12);
  assert.equal(consumption.shortLabel, '赞余 5 · 评余 7');
  assert.equal(consumption.isTight, false);

  // Tight account pool flags warning when remaining likes exceed available h
  const tightConsumption = calculateJobAccountConsumption(job, {
    availableAccounts: 3,
    availableLikeH: 2,
    availableCommentQuota: 10,
  });
  assert.equal(tightConsumption.isTight, true);

  // Read-only job consumes 0 accounts
  const readOnlyJob = createMultiTaskJob(INITIAL_TASK_CONFIG, ['click'], 11, 1000, true);
  const readOnlyCons = calculateJobAccountConsumption(readOnlyJob, capacity);
  assert.equal(readOnlyCons.remainingAccountActions, 0);
  assert.equal(readOnlyCons.isTight, false);
  assert.ok(readOnlyCons.shortLabel.includes('免耗号'));
});

test('evaluates global stress load, CPU/RAM estimates, proxy batch sizing, and account backup warnings', () => {
  assert.equal(extractProxyBatchSize('http://api.tianqiip.com/getip?secret=abc&num=30&type=json'), 30);
  assert.equal(extractProxyBatchSize('https://share.proxy.qg.net/get?key=xxx&num=45'), 45);
  assert.equal(extractProxyBatchSize(''), 0);

  // Low load: 2 posts x 3 concurrency = 6 workers
  const lowLoad = evaluateSystemLoad({
    taskCount: 2,
    concurrencyPerTask: 3,
    proxyBatchNum: 20,
    availableAccounts: 247,
    availableLikeH: 200,
    dailyCommentLimit: 5,
    readEngine: 'browser',
  });
  assert.equal(lowLoad.level, 'low');
  assert.equal(lowLoad.totalWorkers, 6);
  assert.equal(lowLoad.proxyNeedsAdjust, false);
  assert.equal(lowLoad.accountNeedsBackup, false);

  // Medium load benchmark: 6 posts x 6 concurrency = 36 browsers -> ~23% CPU, ~8.3G RAM
  const midLoad = evaluateSystemLoad({
    taskCount: 6,
    concurrencyPerTask: 6,
    proxyBatchNum: 30,
    availableAccounts: 247,
    availableLikeH: 200,
    dailyCommentLimit: 5,
    readEngine: 'browser',
  });
  assert.equal(midLoad.level, 'medium');
  assert.equal(midLoad.totalWorkers, 36);
  assert.ok(midLoad.estimatedCpuPercent >= 20 && midLoad.estimatedCpuPercent <= 30);

  // Overload: 24 posts x 6 concurrency = 144 browsers -> overload, CPU >= 80%, proxy & account backup tips
  const overload = evaluateSystemLoad({
    taskCount: 24,
    concurrencyPerTask: 6,
    proxyBatchNum: 30,
    availableAccounts: 30,
    availableLikeH: 15,
    dailyCommentLimit: 5,
    readEngine: 'browser',
    avgLikesPerTask: 20,
    avgCommentsPerTask: 10,
  });
  assert.equal(overload.level, 'overload');
  assert.equal(overload.totalWorkers, 144);
  assert.ok(overload.estimatedCpuPercent >= 80);
  assert.equal(overload.proxyNeedsAdjust, true);
  assert.equal(overload.accountNeedsBackup, true);
  assert.ok(overload.accountHint.includes('需增号备份'));

  // Exported desktop gui_app.py includes global load evaluator & per-subtask bars & valid JS
  const files = generateRepairedPythonFiles(INITIAL_ACCOUNTS, INITIAL_TASK_CONFIG, INITIAL_ENGINE_SETTINGS);
  assert.ok(files['gui_app.py'].includes('globalLoadBar'));
  assert.ok(files['gui_app.py'].includes('updateGlobalLoadPanel'));
  assert.ok(files['gui_app.py'].includes('sub-prog-row'));
  assert.ok(files['gui_app.py'].includes('可用号余量'));
  assert.ok(files['gui_app.py'].includes('赞/评已完'));
  const scriptMatches = [...files['gui_app.py'].matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scriptMatches.length >= 2);
  for (const m of scriptMatches) {
    assert.doesNotThrow(() => {
      new vm.Script(m[1]);
    });
  }
});

import {
  addDaysIso,
  getTenantDaysRemaining,
  getTenantEffectiveStatus,
  extendTenantDays,
  enforceTenantLimits,
  evaluateClusterTenantCapacity,
  buildTenantDeliveryCard,
  createInitialTenants,
  extractCleanArticleUrl,
  predictTenantJobOutcome,
  resolveTenantEffectiveAccounts,
  DEFAULT_SAAS_SETTINGS,
} from './tenantEngine';

test('tenantEngine validates expiry status, renewals, concurrency/task limits, and cluster capacity', () => {
  const nowIso = '2026-11-18';
  const tenants = createInitialTenants(nowIso);
  assert.equal(tenants.length, 4);

  const zhang = tenants[0]; // +25d
  assert.equal(getTenantDaysRemaining(zhang.expiresAt, nowIso), 25);
  assert.equal(getTenantEffectiveStatus(zhang, nowIso).code, 'active');

  const trial = tenants[2]; // +2d
  assert.equal(getTenantEffectiveStatus(trial, nowIso).code, 'expiring_soon');
  assert.equal(getTenantEffectiveStatus(trial, nowIso).canLogin, true);

  const expired = tenants[3]; // -3d
  assert.equal(getTenantEffectiveStatus(expired, nowIso).code, 'expired');
  assert.equal(getTenantEffectiveStatus(expired, nowIso).canLogin, false);

  // Renewing an expired tenant starts 30 days from today (not from stale past date)
  const renewed = extendTenantDays(expired, 30, nowIso);
  assert.equal(renewed.expiresAt, addDaysIso(nowIso, 30));
  assert.equal(renewed.enabled, true);

  // Extending an active tenant stacks on top of existing expiresAt
  const stacked = extendTenantDays(zhang, 30, nowIso);
  assert.equal(stacked.expiresAt, addDaysIso(zhang.expiresAt, 30));

  // Enforce limits
  const blockedExpired = enforceTenantLimits(expired, 5, 0, nowIso);
  assert.equal(blockedExpired.allowed, false);

  const blockedDisabled = enforceTenantLimits({ ...zhang, enabled: false }, 5, 0, nowIso);
  assert.equal(blockedDisabled.allowed, false);

  const blockedTaskCap = enforceTenantLimits(zhang, 3, zhang.maxActiveTasks, nowIso);
  assert.equal(blockedTaskCap.allowed, false);

  const clampedOk = enforceTenantLimits(zhang, 20, 1, nowIso);
  assert.equal(clampedOk.allowed, true);
  assert.equal(clampedOk.cappedConcurrency, zhang.maxConcurrency);

  // Cluster capacity anti-oversell check
  const capNormal = evaluateClusterTenantCapacity(tenants, nowIso);
  assert.equal(capNormal.activeTenants, 3);
  assert.equal(capNormal.expiredOrDisabledTenants, 1);
  assert.equal(capNormal.oversold, false);

  const capOversold = evaluateClusterTenantCapacity(
    [
      ...tenants,
      {
        ...zhang,
        id: 'heavy-vip',
        username: 'vip_heavy',
        maxConcurrency: 12,
        maxActiveTasks: 8,
      },
    ],
    nowIso
  );
  assert.equal(capOversold.oversold, true);

  // Delivery card contains credentials & origin
  const card = buildTenantDeliveryCard(zhang, 'http://47.100.1.2:8686/');
  assert.ok(card.includes('http://47.100.1.2:8686'));
  assert.ok(card.includes(zhang.username));
  assert.ok(card.includes(zhang.password));
});

test('exported SaaS multi-tenant server includes tenant_auth, expiry watchdog, 3x speed boost, and headless bat', () => {
  const tenants = createInitialTenants('2026-11-18');
  const files = generateRepairedPythonFiles(
    INITIAL_ACCOUNTS,
    INITIAL_TASK_CONFIG,
    INITIAL_ENGINE_SETTINGS,
    tenants,
    DEFAULT_SAAS_SETTINGS
  );

  // tenant_auth.py & saas_tenants.json & headless bat
  assert.ok(files['tenant_auth.py'].includes('def authenticate_user'));
  assert.ok(files['tenant_auth.py'].includes('def check_tenant_active'));
  assert.ok(files['tenant_auth.py'].includes('def get_tenant_config_path'));
  assert.ok(files['tenant_auth.py'].includes('pbkdf2_sha256'));

  const tenantsJson = JSON.parse(files['saas_tenants.json']);
  assert.equal(tenantsJson.listen_host, '0.0.0.0');
  assert.equal(tenantsJson.port, 8686);
  assert.equal(tenantsJson.users[0].username, 'admin');
  assert.ok(tenantsJson.users.some((u: any) => u.username === 'zmt_zhang'));

  assert.ok(files['0_服务端公网后台启动(无界面).bat'].includes('gui_app.py --headless --host 0.0.0.0'));

  // High-throughput speed optimization in main_engine.py (16C32G cap up to 60 + fast Early Exit dwell 350~500ms)
  assert.ok(files['main_engine.py'].includes('min(60, int(settings.get("max_concurrency_cap") or hw_slots))'));
  assert.ok(files['main_engine.py'].includes('asyncio.sleep(random.uniform(0.35, 0.50))'));

  // gui_app.py SaaS middleware, login HTML, tenant admin modal, and watchdog
  assert.ok(files['gui_app.py'].includes('LOGIN_HTML'));
  assert.ok(files['gui_app.py'].includes('saas_auth_middleware'));
  assert.ok(files['gui_app.py'].includes('_saas_expiry_watchdog'));
  assert.ok(files['gui_app.py'].includes('/api/auth/login'));
  assert.ok(files['gui_app.py'].includes('/api/tenants/upsert'));
  assert.ok(files['gui_app.py'].includes('tenantModal'));
  assert.ok(files['gui_app.py'].includes('--headless'));

  // Paid-user UX upgrades in gui_app.py
  assert.ok(files['gui_app.py'].includes('tenant-mode'));
  assert.ok(files['gui_app.py'].includes('taskPredictBanner'));
  assert.ok(files['gui_app.py'].includes('actionToast'));
  assert.ok(files['gui_app.py'].includes('applyModePreset'));
  assert.ok(files['gui_app.py'].includes('toggleSetupSection'));
  assert.ok(files['gui_app.py'].includes('toggleLogsDrawer'));
  assert.ok(files['gui_app.py'].includes('onUrlInputChanged'));
});

test('paid-user extractCleanArticleUrl and predictTenantJobOutcome guide outcomes accurately', () => {
  const nowIso = '2026-11-18';
  const tenants = createInitialTenants(nowIso);
  const zhang = tenants[0]; // active, maxConcurrency=5, maxActiveTasks=4
  const expired = tenants[3]; // expired

  // URL cleanup from share text & bare numeric ID
  assert.equal(
    extractCleanArticleUrl('快来看看这篇好文章： https://caifuhao.eastmoney.com/news/20261119001122334?from=share 很有用'),
    'https://caifuhao.eastmoney.com/news/20261119001122334?from=share'
  );
  assert.equal(
    extractCleanArticleUrl('20261119001122334'),
    'https://caifuhao.eastmoney.com/news/20261119001122334'
  );
  assert.equal(extractCleanArticleUrl('   '), '');

  // Blocked when expired or disabled
  const blockedExp = predictTenantJobOutcome({
    url: 'https://caifuhao.eastmoney.com/news/20261119001122334',
    modes: ['click'],
    targetClicks: 500,
    targetLikes: 20,
    targetComments: 10,
    concurrency: 5,
    hasProxyApi: true,
    readyAccountsCount: 40,
    availableLikeH: 40,
    dailyCommentLimit: 5,
    tenant: expired,
    runningJobsCount: 0,
    nowIso,
  });
  assert.equal(blockedExp.status, 'blocked');
  assert.equal(blockedExp.canStartNow, false);
  assert.equal(blockedExp.canQueue, false);

  // Missing URL warning
  const noUrl = predictTenantJobOutcome({
    url: '',
    modes: ['click', 'like'],
    targetClicks: 500,
    targetLikes: 20,
    targetComments: 10,
    concurrency: 4,
    hasProxyApi: true,
    readyAccountsCount: 40,
    availableLikeH: 40,
    dailyCommentLimit: 5,
    tenant: zhang,
    runningJobsCount: 0,
    nowIso,
  });
  assert.equal(noUrl.status, 'warn');
  assert.equal(noUrl.canQueue, false);

  // Missing proxy warning for click mode (allows queue, blocks immediate start)
  const noProxy = predictTenantJobOutcome({
    url: 'https://caifuhao.eastmoney.com/news/20261119001122334',
    modes: ['click'],
    targetClicks: 500,
    targetLikes: 20,
    targetComments: 10,
    concurrency: 4,
    hasProxyApi: false,
    readyAccountsCount: 40,
    availableLikeH: 40,
    dailyCommentLimit: 5,
    tenant: zhang,
    runningJobsCount: 0,
    nowIso,
  });
  assert.equal(noProxy.status, 'warn');
  assert.equal(noProxy.canStartNow, false);
  assert.equal(noProxy.canQueue, true);

  // Active task cap reached -> warn & allow queueing only
  const atCap = predictTenantJobOutcome({
    url: 'https://caifuhao.eastmoney.com/news/20261119001122334',
    modes: ['click'],
    targetClicks: 500,
    targetLikes: 20,
    targetComments: 10,
    concurrency: 5,
    hasProxyApi: true,
    readyAccountsCount: 40,
    availableLikeH: 40,
    dailyCommentLimit: 5,
    tenant: zhang,
    runningJobsCount: zhang.maxActiveTasks,
    nowIso,
  });
  assert.equal(atCap.status, 'warn');
  assert.equal(atCap.canStartNow, false);
  assert.equal(atCap.canQueue, true);

  // Tight account pool warning
  const tightAcc = predictTenantJobOutcome({
    url: 'https://caifuhao.eastmoney.com/news/20261119001122334',
    modes: ['click', 'like', 'comment'],
    targetClicks: 500,
    targetLikes: 50,
    targetComments: 10,
    concurrency: 5,
    hasProxyApi: true,
    readyAccountsCount: 10,
    availableLikeH: 10,
    dailyCommentLimit: 5,
    tenant: zhang,
    runningJobsCount: 0,
    nowIso,
  });
  assert.equal(tightAcc.status, 'warn');
  assert.equal(tightAcc.requiredAccounts, 50);

  // Ready state caps concurrency display to tenant ceiling and estimates time
  const ready = predictTenantJobOutcome({
    url: 'https://caifuhao.eastmoney.com/news/20261119001122334',
    modes: ['click', 'like', 'comment'],
    targetClicks: 600,
    targetLikes: 20,
    targetComments: 10,
    concurrency: 12,
    hasProxyApi: true,
    readyAccountsCount: 60,
    availableLikeH: 40,
    dailyCommentLimit: 5,
    tenant: zhang,
    runningJobsCount: 1,
    nowIso,
  });
  assert.equal(ready.status, 'ready');
  assert.equal(ready.canStartNow, true);
  assert.equal(ready.canQueue, true);
  assert.equal(ready.requiredAccounts, 20);
  assert.ok(ready.detail.includes('5线程'));
  assert.ok(ready.estimatedMinutes >= 1);
});

import {
  computeAutoProxyNum,
  applyProxyBatchNumToUrl,
  parseCommentLines,
} from './eastmoneyEngine';

test('auto proxy num sizing, URL num rewriting, comment line auto-count, and platform-managed tenant proxy', () => {
  // 1. Economical shared-pool dynamic proxy batch sizing (clamped to [10, 80] for 16C32G/100Mbps hosts)
  assert.equal(computeAutoProxyNum(1, 3), 10); // min floor 10
  assert.equal(computeAutoProxyNum(5, 5), 19); // 5 posts x 5 conc -> 19 shared IPs (not 73!)
  assert.equal(computeAutoProxyNum(5, 6), 21); // 5 posts x 6 conc -> 21 shared IPs
  assert.equal(computeAutoProxyNum(24, 6), 68); // scales smoothly up to 80 on high-spec hosts
  assert.equal(computeAutoProxyNum(50, 6), 80); // capped at max 80 shared IPs
  assert.equal(computeAutoProxyNum(1, 1, 20), 16); // override 20 * 0.8 = 16

  // 2. Rewrite num= / count= / size= or append num=
  assert.equal(
    applyProxyBatchNumToUrl('http://api.tianqiip.com/getip?secret=abc&num=3&type=json', 35),
    'http://api.tianqiip.com/getip?secret=abc&num=35&type=json'
  );
  assert.equal(
    applyProxyBatchNumToUrl('https://share.proxy.qg.net/get?key=xxx&count=10', 24),
    'https://share.proxy.qg.net/get?key=xxx&count=24'
  );
  assert.equal(
    applyProxyBatchNumToUrl('https://proxy.example.com/api?key=123', 18),
    'https://proxy.example.com/api?key=123&num=18'
  );
  assert.equal(applyProxyBatchNumToUrl('', 20), '');

  // 3. Parse pasted comment lines (ignoring blank lines and trimming whitespace)
  const pasted = '\n  逻辑非常清晰，已关注！ \r\n\n  这个赛道今年确定性很高  \n  点赞收藏慢慢看 \n  ';
  assert.deepEqual(parseCommentLines(pasted), [
    '逻辑非常清晰，已关注！',
    '这个赛道今年确定性很高',
    '点赞收藏慢慢看',
  ]);

  // 4. Platform-managed proxy bypasses tenant proxy missing warning
  const nowIso = '2026-11-18';
  const zhang = createInitialTenants(nowIso)[0];
  const managedReady = predictTenantJobOutcome({
    url: 'https://caifuhao.eastmoney.com/news/20261119001122334',
    modes: ['click'],
    targetClicks: 500,
    targetLikes: 20,
    targetComments: 10,
    concurrency: 5,
    hasProxyApi: false,
    platformManagedProxy: true,
    readyAccountsCount: 40,
    availableLikeH: 40,
    dailyCommentLimit: 5,
    tenant: zhang,
    runningJobsCount: 0,
    nowIso,
  });
  assert.equal(managedReady.status, 'ready');
  assert.equal(managedReady.canStartNow, true);

  // 5. Exported Python SaaS includes single-flight shared proxy pool, 407/balance circuit breakers, mtime throttle, and economical num= sizing
  const files = generateRepairedPythonFiles(
    INITIAL_ACCOUNTS,
    INITIAL_TASK_CONFIG,
    INITIAL_ENGINE_SETTINGS,
    createInitialTenants(nowIso),
    DEFAULT_SAAS_SETTINGS
  );
  assert.ok(files['proxy_pool.py'].includes('_DYNAMIC_NUM_PROVIDER'));
  assert.ok(files['proxy_pool.py'].includes('def rewrite_url_num'));
  assert.ok(files['proxy_pool.py'].includes('proxy_settings_config_path'));
  assert.ok(files['proxy_pool.py'].includes('ProxyPool._SHARED_API_URL = base_api_url'));
  assert.ok(files['proxy_pool.py'].includes('_API_COOLDOWN_UNTIL'));
  assert.ok(files['proxy_pool.py'].includes('_API_BALANCE_EXHAUSTED'));
  assert.ok(files['proxy_pool.py'].includes('def is_balance_exhausted'));
  assert.ok(files['proxy_pool.py'].includes('_last_cfg_mtime'));
  assert.ok(files['main_engine.py'].includes('proxy_config_path'));
  assert.ok(files['main_engine.py'].includes('def _record_proxy_error_and_maybe_trip'));
  assert.ok(files['main_engine.py'].includes('def _check_balance_breaker'));
  assert.ok(files['main_engine.py'].includes('407 鉴权熔断保护'));
  assert.ok(files['gui_app.py'].includes('def _compute_dynamic_proxy_num'));
  assert.ok(files['gui_app.py'].includes('ProxyPool._DYNAMIC_NUM_PROVIDER = _compute_dynamic_proxy_num'));
  assert.ok(files['gui_app.py'].includes('proxy_config_path=CONFIG_FILE'));
  assert.ok(files['gui_app.py'].includes('platform_proxy_ready'));
  assert.ok(files['gui_app.py'].includes('onCommentsInputChanged'));
  assert.ok(files['gui_app.py'].includes('class="btn btn-aux admin-only" id="btnTestProxy"'));
  assert.ok(files['gui_app.py'].includes('代理: <span id="proxyStatusSummary"'));

  const scriptMatches = [...files['gui_app.py'].matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scriptMatches.length >= 2);
  for (const m of scriptMatches) {
    assert.doesNotThrow(() => {
      new vm.Script(m[1]);
    });
  }
});

import {
  PERF_WINDOW_MINUTES,
  createInitialPerformanceBuckets,
  createZeroPerformanceBuckets,
  recordPerformanceEvent,
  rollPerformanceWindow,
  derivePerformanceSeries,
} from './telemetryEngine';

test('telemetryEngine maintains a rolling 10-minute window for reads, like success rate, and comment success rate', () => {
  const baseMs = Date.UTC(2026, 10, 19, 10, 30, 15);
  const initial = createInitialPerformanceBuckets(baseMs);
  assert.equal(initial.length, PERF_WINDOW_MINUTES);

  const zero = createZeroPerformanceBuckets(baseMs);
  let state = recordPerformanceEvent(zero, { type: 'read', success: true, count: 12 }, baseMs);
  state = recordPerformanceEvent(state, { type: 'like', success: true, count: 9 }, baseMs);
  state = recordPerformanceEvent(state, { type: 'like', success: false, count: 1 }, baseMs);
  state = recordPerformanceEvent(state, { type: 'comment', success: true, count: 4 }, baseMs);
  state = recordPerformanceEvent(state, { type: 'comment', success: false, count: 1 }, baseMs);

  const derived = derivePerformanceSeries(state);
  assert.equal(derived.points.length, 10);
  assert.equal(derived.summary.totalReads10m, 12);
  assert.equal(derived.summary.avgLikeRate, 90);
  assert.equal(derived.summary.avgCommentRate, 80);

  // Rolling forward by 11 minutes prunes old buckets completely
  const laterMs = baseMs + 11 * 60_000;
  const rolled = rollPerformanceWindow(state, laterMs);
  assert.equal(rolled.length, 10);
  assert.equal(derivePerformanceSeries(rolled).summary.totalReads10m, 0);

  // Verify exported Python gui_app.py includes perfDashboardCard, renderPerfDashboard10m, _update_and_build_perf_10m, and valid JS
  const files = generateRepairedPythonFiles(
    INITIAL_ACCOUNTS,
    INITIAL_TASK_CONFIG,
    INITIAL_ENGINE_SETTINGS,
    createInitialTenants('2026-11-18'),
    DEFAULT_SAAS_SETTINGS
  );
  assert.ok(files['gui_app.py'].includes('id="perfDashboardCard"'));
  assert.ok(files['gui_app.py'].includes('function renderPerfDashboard10m'));
  assert.ok(files['gui_app.py'].includes('def _update_and_build_perf_10m'));
  assert.ok(files['gui_app.py'].includes('"perf_10m": perf_10m'));

  const scriptMatches = [...files['gui_app.py'].matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scriptMatches.length >= 2);
  for (const m of scriptMatches) {
    assert.doesNotThrow(() => {
      new vm.Script(m[1]);
    });
  }
});

import {
  inspectAccountHealth,
  runAccountPoolHealthReport,
  disableUnhealthyAccounts,
} from './accountHealthEngine';

test('accountHealthEngine audits Cookie/h/deviceid/like_deviceid, flags expiry & duplicates, and disables broken accounts', () => {
  const baseAcc: AccountItem = {
    id: 'acc_ok',
    username: '13800001001',
    cookie: 'ct=live_ct_token_998877; ut=live_ut_token_665544',
    deviceid: 'dev_unique_001122',
    like_deviceid: 'ldev_unique_334455',
    h: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
    proxy_ip: '127.0.0.1',
    proxy_port: 1080,
    proxy_city: '上海',
    enabled: true,
    status: 'ready',
    daily_comments_used: 0,
    total_clicks: 10,
    total_likes: 5,
    total_comments: 2,
    captcha_hits: 0,
  };

  const expiredAcc: AccountItem = {
    ...baseAcc,
    id: 'acc_exp',
    username: '13800001002',
    cookie: 'ct=live_ct_only_no_ut',
    h: 'a1b2c3d4e5f60718293a4b5c6d7e8f90', // duplicate h with acc_ok
  };

  const missingAcc: AccountItem = {
    ...baseAcc,
    id: 'acc_miss',
    username: '13800001003',
    cookie: '',
    h: '',
    deviceid: '',
    like_deviceid: '',
    status: 'pending_harvest',
  };

  const warnAcc: AccountItem = {
    ...baseAcc,
    id: 'acc_warn',
    username: '13800001004',
    cookie: 'RequestData=stale; ct=live_ct_token_445566; ut=live_ut_token_778899',
    h: '',
    deviceid: '12dkmnjhbgtyhjko',
    like_deviceid: '35dkmnjhbgtyhjko',
  };

  const onlineExpiredAcc: AccountItem = {
    ...baseAcc,
    id: 'acc_live_exp',
    username: '13800001005',
    cookie: 'ct=valid_format_ct_123456; ut=valid_format_ut_123456',
    h: '11223344556677889900aabbccddeeff',
  };

  const pool = [baseAcc, expiredAcc, missingAcc, warnAcc, onlineExpiredAcc];

  // Single-account live probe inspection
  const liveExpiredItem = inspectAccountHealth(onlineExpiredAcc, pool, 5, {
    status: 'expired',
    detail: 'HTTP 401 登录态失效',
    latencyMs: 88,
  });
  assert.equal(liveExpiredItem.grade, 'expired');
  assert.equal(liveExpiredItem.cookieCheck.status, 'expired');
  assert.equal(liveExpiredItem.canComment, false);
  assert.equal(liveExpiredItem.canLike, false);

  // Full pool report with online probe map
  const report = runAccountPoolHealthReport(pool, 5, {
    '13800001001': { status: 'valid', latencyMs: 65 },
    '13800001005': { status: 'expired', detail: 'rc=-1 未登录', latencyMs: 74 },
  });
  assert.equal(report.mode, 'live');
  assert.equal(report.total, 5);
  assert.equal(report.expiredCount, 2); // acc_exp (no ut) + acc_live_exp (online expired)
  assert.equal(report.missingCount, 1); // acc_miss
  assert.equal(report.warningCount, 2); // acc_ok (duplicate h with acc_exp) + acc_warn (stale cookie & missing h)
  assert.equal(report.duplicateHCount, 2);
  assert.equal(report.staleCookieCount, 1);

  // One-click disable removes expired + missing accounts while preserving healthy/warning ones
  const { updatedAccounts, disabledCount } = disableUnhealthyAccounts(pool, report);
  assert.equal(disabledCount, 3);
  assert.equal(updatedAccounts.find((a) => a.id === 'acc_ok')?.enabled, true);
  assert.equal(updatedAccounts.find((a) => a.id === 'acc_warn')?.enabled, true);
  assert.equal(updatedAccounts.find((a) => a.id === 'acc_exp')?.enabled, false);
  assert.equal(updatedAccounts.find((a) => a.id === 'acc_exp')?.status, 'invalid_auth');
  assert.equal(updatedAccounts.find((a) => a.id === 'acc_live_exp')?.enabled, false);
  assert.equal(updatedAccounts.find((a) => a.id === 'acc_miss')?.enabled, false);

  // Exported Python includes live online check_account_health + gui_app.py routes & UI & valid JS
  const files = generateRepairedPythonFiles(
    INITIAL_ACCOUNTS,
    INITIAL_TASK_CONFIG,
    INITIAL_ENGINE_SETTINGS,
    createInitialTenants('2026-11-18'),
    DEFAULT_SAAS_SETTINGS
  );
  assert.ok(files['eastmoney_api.py'].includes('async def check_account_health'));
  assert.ok(files['eastmoney_api.py'].includes('ArticleAndReplyLikeInfo?postid='));
  assert.ok(files['gui_app.py'].includes('import aiohttp'));
  assert.ok(files['gui_app.py'].includes('async def handle_accounts_health_check'));
  assert.ok(files['gui_app.py'].includes('async def handle_accounts_health_action'));
  assert.ok(files['gui_app.py'].includes('"/api/accounts/health_check"'));
  assert.ok(files['gui_app.py'].includes('"/api/accounts/health_action"'));
  assert.ok(files['gui_app.py'].includes('id="btnHealthCheck"'));
  assert.ok(files['gui_app.py'].includes('id="accountHealthCard"'));
  assert.ok(files['gui_app.py'].includes('async function runAccountHealthCheck'));

  const scriptMatches = [...files['gui_app.py'].matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scriptMatches.length >= 2);
  for (const m of scriptMatches) {
    assert.doesNotThrow(() => {
      new vm.Script(m[1]);
    });
  }
});

test('SaaS admin account pool sharing merges enabled admin accounts safely without exposing secrets and exports full Python support', () => {
  const adminPool: AccountItem[] = [
    { ...INITIAL_ACCOUNTS[0], id: 'adm_1', username: '13900001001', enabled: true },
    { ...INITIAL_ACCOUNTS[0], id: 'adm_2', username: '13900001002', enabled: true },
    { ...INITIAL_ACCOUNTS[0], id: 'adm_disabled', username: '13900001003', enabled: false },
  ];
  const tenantOwn: AccountItem[] = [
    { ...INITIAL_ACCOUNTS[0], id: 't_1', username: '13900001001', enabled: true }, // overlaps with adm_1
    { ...INITIAL_ACCOUNTS[0], id: 't_2', username: '13900002001', enabled: true },
  ];

  // When sharing is OFF, tenant only gets own accounts
  const offResult = resolveTenantEffectiveAccounts(tenantOwn, adminPool, false);
  assert.equal(offResult.usingSharedPool, false);
  assert.equal(offResult.ownCount, 2);
  assert.equal(offResult.sharedCount, 0);
  assert.equal(offResult.effectiveAccounts.length, 2);

  // When sharing is ON, tenant gets own accounts + enabled non-duplicate admin accounts (skipping disabled & duplicate)
  const onResult = resolveTenantEffectiveAccounts(tenantOwn, adminPool, true);
  assert.equal(onResult.usingSharedPool, true);
  assert.equal(onResult.ownCount, 2);
  assert.equal(onResult.sharedCount, 1); // adm_2 only (adm_1 deduped, adm_disabled skipped)
  assert.equal(onResult.effectiveAccounts.length, 3);
  assert.ok(onResult.effectiveAccounts.some((a) => a.username === '13900001002'));
  assert.ok(!onResult.effectiveAccounts.some((a) => a.username === '13900001003'));

  // Brand-new tenant with 0 own accounts gets all enabled admin accounts when sharing is ON
  const emptyTenantOn = resolveTenantEffectiveAccounts([], adminPool, true);
  assert.equal(emptyTenantOn.ownCount, 0);
  assert.equal(emptyTenantOn.sharedCount, 2);
  assert.equal(emptyTenantOn.effectiveAccounts.length, 2);

  // Delivery card reflects sharing state
  const sampleTenant = createInitialTenants('2026-11-18')[0];
  const cardOff = buildTenantDeliveryCard(sampleTenant, 'http://1.2.3.4:8686', false);
  const cardOn = buildTenantDeliveryCard(sampleTenant, 'http://1.2.3.4:8686', true);
  assert.ok(cardOff.includes('无需下载源码'));
  assert.ok(cardOn.includes('已由平台共享提供'));

  // Exported Python artifacts carry share_admin_account_pool + backend routes + in-memory merge + valid JS
  const files = generateRepairedPythonFiles(
    adminPool,
    INITIAL_TASK_CONFIG,
    INITIAL_ENGINE_SETTINGS,
    createInitialTenants('2026-11-18'),
    { ...DEFAULT_SAAS_SETTINGS, shareAdminAccountPool: true }
  );
  const tenantsJson = JSON.parse(files['saas_tenants.json']);
  assert.equal(tenantsJson.share_admin_account_pool, true);

  assert.ok(files['tenant_auth.py'].includes('"share_admin_account_pool": False'));
  assert.ok(files['tenant_auth.py'].includes('def is_admin_account_pool_shared'));
  assert.ok(files['account_pool.py'].includes('extra_accounts_config_path'));
  assert.ok(files['main_engine.py'].includes('shared_accounts_config_path'));
  assert.ok(files['gui_app.py'].includes('async def handle_tenants_settings'));
  assert.ok(files['gui_app.py'].includes('"/api/tenants/settings"'));
  assert.ok(files['gui_app.py'].includes('id="tShareAdminPoolChk"'));
  assert.ok(files['gui_app.py'].includes('async function toggleShareAdminPool'));
  assert.ok(files['gui_app.py'].includes('id="tenantSharedPoolNotice"'));
  assert.ok(files['gui_app.py'].includes('shared_admin_ready_count'));

  const scriptMatches = [...files['gui_app.py'].matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scriptMatches.length >= 2);
  for (const m of scriptMatches) {
    assert.doesNotThrow(() => {
      new vm.Script(m[1]);
    });
  }
});

test('Qingguo tunnel proxy detection, URL preservation, load evaluation, and Python sticky channel generation', () => {
  // 1. Tunnel address vs extraction API detection
  assert.equal(isTunnelProxyAddress('tun-szbhry.qg.net:25889'), true);
  assert.equal(isTunnelProxyAddress('http://authkey:authpwd@tun-szbhry.qg.net:25889'), true);
  assert.equal(isTunnelProxyAddress('authkey-A-120100:authpwd@tun-szbhry.qg.net:25889'), true);
  assert.equal(isTunnelProxyAddress('socks5://user:pass@tun.qg.net:1080'), true);
  assert.equal(isTunnelProxyAddress('http://api.tianqiip.com/getip?secret=abc&num=10'), false);
  assert.equal(isTunnelProxyAddress('https://share.proxy.qg.net/get?key=abc&num=5'), false);
  assert.equal(isTunnelProxyAddress(''), false);

  // 2. Sanitization preserves bare tunnel addresses and user:pass@host:port cleanly
  assert.equal(
    sanitizeHttpUrlInput(' 隧道地址: tun-szbhry.qg.net:25889 '),
    'tun-szbhry.qg.net:25889'
  );
  assert.equal(
    sanitizeHttpUrlInput('curl -x http://authkey:authpwd@tun-szbhry.qg.net:25889'),
    'http://authkey:authpwd@tun-szbhry.qg.net:25889'
  );
  const summary = parseTunnelProxySummary('http://authkey:authpwd@tun-szbhry.qg.net:25889');
  assert.ok(summary);
  assert.equal(summary.displayAddress, 'tun-szbhry.qg.net:25889');
  assert.equal(summary.hasEmbeddedCreds, true);
  assert.equal(summary.scheme, 'http');

  // 3. Batch-num rewriter and extractor never modify tunnel proxy addresses
  assert.equal(extractProxyBatchSize('tun-szbhry.qg.net:25889'), 0);
  assert.equal(
    applyProxyBatchNumToUrl('tun-szbhry.qg.net:25889', 20),
    'tun-szbhry.qg.net:25889'
  );
  assert.equal(
    applyProxyBatchNumToUrl('http://authkey:authpwd@tun-szbhry.qg.net:25889', 35),
    'http://authkey:authpwd@tun-szbhry.qg.net:25889'
  );

  // 4. Load assessment recognizes tunnel proxy without suggesting num=
  const load = evaluateSystemLoad({
    taskCount: 3,
    concurrencyPerTask: 5,
    proxyBatchNum: 0,
    isTunnelProxy: true,
    availableAccounts: 50,
    availableLikeH: 50,
    dailyCommentLimit: 5,
    readEngine: 'http',
  });
  assert.equal(load.proxyNeedsAdjust, false);
  assert.equal(load.recommendedProxyNum, 0);
  assert.ok(load.proxyHint.includes('隧道直连'));

  // 5. Exported Python files contain Qingguo tunnel implementation + sticky/stateless routing + valid JS
  const files = generateRepairedPythonFiles(
    INITIAL_ACCOUNTS,
    INITIAL_TASK_CONFIG,
    { ...INITIAL_ENGINE_SETTINGS, proxy_api_url: 'tun-szbhry.qg.net:25889', proxy_user: 'ak', proxy_pass: 'ap' },
    createInitialTenants('2026-11-23'),
    DEFAULT_SAAS_SETTINGS
  );
  assert.ok(files['proxy_pool.py'].includes('def is_tunnel_address'));
  assert.ok(files['proxy_pool.py'].includes('def build_tunnel_proxy_url'));
  assert.ok(files['proxy_pool.py'].includes('def _probe_tunnel_gateway'));
  assert.ok(files['proxy_pool.py'].includes('-S-{safe_chan}-T-{safe_ttl}'));
  assert.ok(files['main_engine.py'].includes('_next_browser_channel'));
  assert.ok(files['main_engine.py'].includes('is_tunnel_verified_fresh'));
  assert.ok(files['main_engine.py'].includes('隧道并发限流 429'));
  assert.ok(files['gui_app.py'].includes('青果隧道代理测活通过'));
  assert.ok(files['gui_app.py'].includes('隧道直连 (云端动态换IP)'));

  const scriptMatches = [...files['gui_app.py'].matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scriptMatches.length >= 2);
  for (const m of scriptMatches) {
    assert.doesNotThrow(() => {
      new vm.Script(m[1]);
    });
  }
});

test('computeAutoConcurrencyAllocation allocates threads dynamically from proxy QPS, post count, engine mode, and tenant caps', () => {
  // 1. Qingguo X=6 QPS, browser mode (floor(6*0.7) = 4 safe slots):
  //    1 post -> 4/post; 2 posts -> 2/post; 3 posts -> 1/post; 6 posts -> 1/post + globalThrottled
  const q6p1 = computeAutoConcurrencyAllocation({
    proxyQpsLimit: 6,
    readEngine: 'browser',
    activePostCount: 1,
    tenantMaxConcurrency: 10,
    autoConcurrency: true,
  });
  assert.equal(q6p1.totalSafeSlots, 4);
  assert.equal(q6p1.perPostConcurrency, 4);
  assert.equal(q6p1.totalScheduledSlots, 4);
  assert.equal(q6p1.globalThrottled, false);

  const q6p2 = computeAutoConcurrencyAllocation({
    proxyQpsLimit: 6,
    readEngine: 'browser',
    activePostCount: 2,
    tenantMaxConcurrency: 10,
    autoConcurrency: true,
  });
  assert.equal(q6p2.perPostConcurrency, 2);
  assert.equal(q6p2.globalThrottled, false);

  const q6p3 = computeAutoConcurrencyAllocation({
    proxyQpsLimit: 6,
    readEngine: 'browser',
    activePostCount: 3,
    tenantMaxConcurrency: 10,
    autoConcurrency: true,
  });
  assert.equal(q6p3.perPostConcurrency, 1);
  assert.equal(q6p3.totalScheduledSlots, 3);
  assert.equal(q6p3.globalThrottled, false);

  const q6p6 = computeAutoConcurrencyAllocation({
    proxyQpsLimit: 6,
    readEngine: 'browser',
    activePostCount: 6,
    tenantMaxConcurrency: 10,
    autoConcurrency: true,
  });
  assert.equal(q6p6.perPostConcurrency, 1);
  assert.equal(q6p6.totalScheduledSlots, 4);
  assert.equal(q6p6.globalThrottled, true);
  assert.ok(q6p6.reasonText.includes('全服 4 槽排队防 429'));

  // 2. Pure HTTP mode uses full QPS safe slots (6 QPS -> 6 safe slots; 20 QPS -> 20 safe slots)
  const q6HttpP1 = computeAutoConcurrencyAllocation({
    proxyQpsLimit: 6,
    readEngine: 'http',
    activePostCount: 1,
    tenantMaxConcurrency: 10,
    autoConcurrency: true,
  });
  assert.equal(q6HttpP1.totalSafeSlots, 6);
  assert.equal(q6HttpP1.perPostConcurrency, 6);

  // 3. Tenant package maxConcurrency caps per-post concurrency even when pool has higher capacity
  const q20Capped = computeAutoConcurrencyAllocation({
    proxyQpsLimit: 20,
    readEngine: 'browser',
    activePostCount: 1,
    tenantMaxConcurrency: 5,
    autoConcurrency: true,
  });
  assert.equal(q20Capped.totalSafeSlots, 14);
  assert.equal(q20Capped.perPostConcurrency, 5);
  assert.ok(q20Capped.reasonText.includes('月卡套餐上限(5)'));

  // 4. All Qingguo tiers in browser mode match expected safe slots (5->3, 6->4, 10->7, 15->10, 20->14)
  assert.deepEqual(
    [5, 6, 10, 15, 20].map((qps) =>
      computeAutoConcurrencyAllocation({ proxyQpsLimit: qps, readEngine: 'browser', activePostCount: 1 }).totalSafeSlots
    ),
    [3, 4, 7, 10, 14]
  );

  // 5. Manual mode respects manualConcurrency clamped by tenantMaxConcurrency
  const manual = computeAutoConcurrencyAllocation({
    proxyQpsLimit: 6,
    readEngine: 'browser',
    activePostCount: 1,
    tenantMaxConcurrency: 5,
    autoConcurrency: false,
    manualConcurrency: 8,
  });
  assert.equal(manual.autoMode, false);
  assert.equal(manual.perPostConcurrency, 5);

  // 6. predictTenantJobOutcome outputs auto-allocated concurrency and global throttle hint
  const tenant = createInitialTenants('2026-11-23')[0];
  const pred = predictTenantJobOutcome({
    url: 'https://caifuhao.eastmoney.com/news/20261113152222640331720',
    modes: ['click'],
    targetClicks: 60,
    targetLikes: 0,
    targetComments: 0,
    concurrency: 2,
    hasProxyApi: false,
    platformManagedProxy: true,
    readyAccountsCount: 20,
    availableLikeH: 10,
    dailyCommentLimit: 5,
    tenant: { ...tenant, maxConcurrency: 5, expiresAt: '2099-12-31' },
    runningJobsCount: 1,
    autoConcurrency: true,
    proxyQpsLimit: 6,
    activePostCount: 2,
    globalThrottled: true,
    nowIso: '2026-11-23',
  });
  assert.equal(pred.status, 'ready');
  assert.equal(pred.allocatedConcurrency, 2);
  assert.ok(pred.detail.includes('智能分配 2线程/篇(全局防429排队)'));

  // 7. Exported Python files contain proxy_qps_limit, auto_concurrency, global slot semaphores, and valid JS
  const files = generateRepairedPythonFiles(
    INITIAL_ACCOUNTS,
    INITIAL_TASK_CONFIG,
    { ...INITIAL_ENGINE_SETTINGS, proxy_qps_limit: 10, auto_concurrency: true },
    createInitialTenants('2026-11-23'),
    DEFAULT_SAAS_SETTINGS
  );
  const cfg = JSON.parse(files['config.json']);
  assert.equal(cfg.settings.proxy_qps_limit, 10);
  assert.equal(cfg.settings.auto_concurrency, true);

  assert.ok(files['main_engine.py'].includes('_GLOBAL_SLOT_SEMS'));
  assert.ok(files['main_engine.py'].includes('def get_global_slot_semaphore'));
  assert.ok(files['main_engine.py'].includes('err_tunnel_connection_failed'));
  assert.ok(files['gui_app.py'].includes('def _compute_platform_auto_allocation'));
  assert.ok(files['gui_app.py'].includes('id="proxyQpsInput"'));
  assert.ok(files['gui_app.py'].includes('id="autoConcChk"'));
  assert.ok(files['gui_app.py'].includes('id="composerConcText"'));
  assert.ok(files['gui_app.py'].includes('function computeGuiAutoAllocation'));

  const scriptMatches = [...files['gui_app.py'].matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scriptMatches.length >= 2);
  for (const m of scriptMatches) {
    assert.doesNotThrow(() => {
      new vm.Script(m[1]);
    });
  }
});

import {
  DEFAULT_HOST_HARDWARE,
  computeHostHardwareCap,
  detectProxyBillingMode,
  computeTaskComplexityProfile,
  STALE_LOGIN_COOKIE_KEYS,
} from './eastmoneyEngine';
import {
  repairProblemAccounts,
} from './accountHealthEngine';

test('Goal 1: sliding Worker Pool, jitter outside semaphores, LRU static asset cache with strict EastMoney/HTML exclusions, Early Exit & timing telemetry', () => {
  const files = generateRepairedPythonFiles(
    INITIAL_ACCOUNTS,
    INITIAL_TASK_CONFIG,
    INITIAL_ENGINE_SETTINGS,
    createInitialTenants('2026-11-29'),
    DEFAULT_SAAS_SETTINGS
  );
  const enginePy = files['main_engine.py'];

  // 1. Sliding Worker Pool replaces per-batch gather (no slow-proxy straggler tail)
  assert.ok(enginePy.includes('async def _browser_pool_worker(worker_id: int)'));
  assert.ok(enginePy.includes('async def _http_pool_worker(worker_id: int)'));

  // 2. Random jitter happens outside sem & global_sem
  assert.ok(enginePy.includes('jitter_sec = random.uniform(0.08, 0.38)'));
  assert.ok(enginePy.includes('await self._sleep_cancelable(jitter_sec)'));

  // 3. Direct segmented scroll + parallel beacon Early Exit + fast 8.5s goto timeout
  assert.ok(enginePy.includes('timeout=8500'));
  assert.ok(enginePy.includes('beacon_event = asyncio.Event()'));
  assert.ok(enginePy.includes('if (core_hits >= 1 and beacon_hits >= 2) or core_hits >= 2:'));
  assert.ok(enginePy.includes('beacon_event.set()'));
  assert.ok(enginePy.includes('scroll_deadline = time.perf_counter() + 4.5'));
  assert.ok(enginePy.includes('asyncio.wait_for(beacon_event.wait(), timeout=rem_wait)'));
  assert.ok(enginePy.includes('window.scrollTo(0, {top_y})'));
  assert.ok(!enginePy.includes('behavior: "smooth"'));

  // 4. StaticAssetLRUCache with strict exclusions (never caches main HTML or EastMoney/beacon domains)
  assert.ok(enginePy.includes('class StaticAssetLRUCache:'));
  assert.ok(enginePy.includes('def is_cacheable(cls, url: str, resource_type: str) -> bool:'));
  assert.ok(enginePy.includes('FORBIDDEN_HOST_TOKENS'));
  assert.ok(enginePy.includes('FORBIDDEN_PATH_TOKENS'));
  assert.ok(enginePy.includes('caifuhao.eastmoney.com'));
  assert.ok(enginePy.includes('gbapi.eastmoney.com'));
  assert.ok(enginePy.includes('bdwblog'));
  assert.ok(enginePy.includes('huaxiang'));
  assert.ok(enginePy.includes('anonflow'));
  assert.ok(enginePy.includes('if rtype in ("stylesheet", "script") and StaticAssetLRUCache.is_cacheable(orig_url, rtype):'));

  // 5. Beacon whitelist preserved 100% (Redline 3)
  for (const token of [
    '.gif', 'web_click', 'web_js', 'web_other', 'CommonRecommend',
    'gbapi.eastmoney', 'bdwblog', 'bddtlog', 'huaxiang', 'anonflow',
    'articleclick', 'webreport', 'tongji', 'beacon',
  ]) {
    assert.ok(enginePy.includes(token), `Missing required beacon whitelist token: ${token}`);
  }

  // 6. Segmented timing telemetry (proxy_ms / ctx_ms / goto_ms / beacon_ms / total_ms + P50/P95)
  assert.ok(enginePy.includes('"proxy_ms": proxy_ms'));
  assert.ok(enginePy.includes('def _record_timing_sample'));
  assert.ok(enginePy.includes('def _format_timing_summary'));
  assert.ok(enginePy.includes('P50='));
  assert.ok(enginePy.includes('P95='));
  assert.ok(enginePy.includes('建窗:'));
  assert.ok(enginePy.includes('载页:'));
  assert.ok(enginePy.includes('埋点:'));
});

test('Goal 2: 16C32G/100Mbps hardware cap, proxy billing mode, complexity weighting, getnum rewrite, and up to 60/120/80 scaling', () => {
  // 1. Default 16 vCPU / 32 GB RAM / 100 Mbps baseline
  assert.equal(DEFAULT_HOST_HARDWARE.hostCpuCores, 16);
  assert.equal(DEFAULT_HOST_HARDWARE.hostRamGb, 32);
  assert.equal(DEFAULT_HOST_HARDWARE.hostBandwidthMbps, 100);

  const browserCap = computeHostHardwareCap(DEFAULT_HOST_HARDWARE, 'browser');
  const httpCap = computeHostHardwareCap(DEFAULT_HOST_HARDWARE, 'http');
  assert.ok(browserCap >= 48 && browserCap <= 60, `Expected browserCap in [48,60], got ${browserCap}`);
  assert.ok(httpCap >= 90 && httpCap <= 120, `Expected httpCap in [90,120], got ${httpCap}`);

  // 2. Proxy billing mode detection (tunnel vs extraction API)
  assert.equal(detectProxyBillingMode('tun-abc.qg.net:18080'), 'tunnel_qps');
  assert.equal(detectProxyBillingMode('http://api.tianqiip.com/getip?secret=abc&num=10'), 'extraction_api');
  assert.equal(detectProxyBillingMode('http://api.51daili.com/get?getnum=20'), 'extraction_api');

  // 3. Task complexity weighting
  const pureClick = computeTaskComplexityProfile(['click'], 100, 'browser');
  const fullCombo = computeTaskComplexityProfile(['click', 'like', 'comment'], 1500, 'browser');
  assert.ok(fullCombo.weight > pureClick.weight);
  assert.ok(fullCombo.label.includes('阅+赞+评'));

  // 4. Auto allocation scales beyond old 24 cap on 16C32G/100M extraction API
  const highSpecAlloc = computeAutoConcurrencyAllocation({
    proxyApiUrl: 'http://api.51daili.com/get?key=abc&num=20',
    proxyQpsLimit: 20,
    activePostCount: 4,
    readEngine: 'browser',
    proxyBillingMode: 'extraction_api',
    hostCpuCores: DEFAULT_HOST_HARDWARE.hostCpuCores,
    hostRamGb: DEFAULT_HOST_HARDWARE.hostRamGb,
    hostBandwidthMbps: DEFAULT_HOST_HARDWARE.hostBandwidthMbps,
    modes: ['click'],
    targetClicks: 800,
    autoConcurrency: true,
  });
  assert.ok(highSpecAlloc.totalSafeSlots >= 48 && highSpecAlloc.totalSafeSlots <= 60);
  assert.ok(highSpecAlloc.perPostConcurrency >= 10);
  assert.ok(highSpecAlloc.recommendedProxyNum >= 20 && highSpecAlloc.recommendedProxyNum <= 80);

  // 5. Tunnel proxy URL is NEVER rewritten; extraction URL supports num/count/size/getnum/qty (51代理)
  assert.equal(
    applyProxyBatchNumToUrl('tun-xyz.qg.net:18080', 48),
    'tun-xyz.qg.net:18080'
  );
  assert.equal(
    applyProxyBatchNumToUrl('http://api.51daili.com/get?key=abc&getnum=5&format=json', 64),
    'http://api.51daili.com/get?key=abc&getnum=64&format=json'
  );
  assert.equal(
    applyProxyBatchNumToUrl('http://bapi.51daili.com/getapi2?qty=10&packid=12345&port=1&format=json&field=ipport,regioncode', 48),
    'http://bapi.51daili.com/getapi2?qty=48&packid=12345&port=1&format=json&field=ipport,regioncode'
  );
  assert.equal(
    extractProxyBatchSize('http://bapi.51daili.com/getapi2?qty=25&packid=12345&port=1'),
    25
  );
  assert.equal(
    applyProxyBatchNumToUrl('https://proxy.example.com/get?size=8&key=k', 50),
    'https://proxy.example.com/get?size=50&key=k'
  );
});

test('Goal 3: unified 15 stale cookie keys, 6 problem categories, one-click repair closed loop, and targeted auto_login_agent modes', () => {
  // 1. Unified 15 stale cookie keys
  assert.equal(STALE_LOGIN_COOKIE_KEYS.size, 15);
  assert.ok(STALE_LOGIN_COOKIE_KEYS.has('qgqp_b_id'));
  assert.ok(STALE_LOGIN_COOKIE_KEYS.has('RequestData'));
  assert.ok(STALE_LOGIN_COOKIE_KEYS.has('__RequestVerificationToken'));
  assert.ok(STALE_LOGIN_COOKIE_KEYS.has('st_si'));

  const sharedH = 'h_dup_12345678901234567890';
  const baseAcc = {
    proxy_ip: '127.0.0.1',
    proxy_port: 1080,
    proxy_city: '测试',
    daily_comments_used: 0,
    total_clicks: 0,
    total_likes: 0,
    total_comments: 0,
    captcha_hits: 0,
    last_action_at: '-',
  };
  const testPool: AccountItem[] = [
    {
      ...baseAcc,
      id: 'a1',
      username: '13800000001',
      password: 'p1',
      enabled: true,
      status: 'ready',
      cookie: 'ut=abc12345678901234567890; ct=def12345678901234567890; qgqp_b_id=stale1; RequestData=tmp; st_si=9',
      h: sharedH,
      deviceid: '',
      like_deviceid: '',
    },
    {
      ...baseAcc,
      id: 'a2',
      username: '13800000002',
      password: 'p2',
      enabled: true,
      status: 'ready',
      cookie: 'ut=zzz12345678901234567890; ct=yyy12345678901234567890',
      h: sharedH,
      deviceid: 'devid_valid_000002',
      like_deviceid: 'ldevid_valid_000002',
    },
    {
      ...baseAcc,
      id: 'a3',
      username: '13800000003',
      password: 'p3',
      enabled: true,
      status: 'ready',
      cookie: 'ut=old12345678901234567890; ct=old2345678901234567890',
      h: 'h_unique_00000000000000000003',
      deviceid: 'devid_valid_000003',
      like_deviceid: 'ldevid_valid_000003',
    },
    {
      ...baseAcc,
      id: 'a4',
      username: '13800000004',
      password: 'p4',
      enabled: true,
      status: 'pending_harvest',
      cookie: '',
      h: '',
      deviceid: '',
      like_deviceid: '',
    },
  ];

  const probeMap = {
    '13800000003': { status: 'expired' as const, detail: 'Cookie已过期，需重新登录' },
  };

  // 2. Audit classifies all 6 categories accurately
  const beforeReport = runAccountPoolHealthReport(testPool, 5, probeMap);
  assert.equal(beforeReport.categoryCounts.stale_cookie, 1);
  assert.equal(beforeReport.categoryCounts.missing_deviceid, 2); // a1 & a4
  assert.equal(beforeReport.categoryCounts.duplicate_h, 2);
  assert.equal(beforeReport.categoryCounts.expired_cookie, 1);
  assert.equal(beforeReport.categoryCounts.unharvested_new, 1);

  // 3. One-click repair fixes cookies, fills deviceid/like_deviceid, deduplicates h, disables expired/unharvested, builds targeted lists
  const repaired = repairProblemAccounts(testPool, beforeReport, 5, probeMap);

  const r1 = repaired.updatedAccounts.find((a) => a.id === 'a1')!;
  const r2 = repaired.updatedAccounts.find((a) => a.id === 'a2')!;
  const r3 = repaired.updatedAccounts.find((a) => a.id === 'a3')!;
  const r4 = repaired.updatedAccounts.find((a) => a.id === 'a4')!;

  assert.equal(repaired.summary.cleanedCookieAccounts, 1);
  assert.ok(!r1.cookie.includes('qgqp_b_id'));
  assert.ok(!r1.cookie.includes('RequestData'));
  assert.ok(Boolean(r1.deviceid) && Boolean(r1.like_deviceid));
  assert.equal(r1.h, sharedH); // First valid owner keeps h
  assert.equal(r2.h, '');      // Duplicate cleared
  assert.equal(repaired.summary.clearedDuplicateHCount, 1);
  assert.equal(r3.enabled, false);  // Expired account disabled
  assert.equal(r4.enabled, false);  // Unharvested account disabled
  assert.ok(repaired.summary.missingHTargets.includes('13800000002'));
  assert.ok(repaired.summary.expiredReloginTargets.includes('13800000003'));
  assert.ok(repaired.summary.unharvestedNewTargets.includes('13800000004'));
  assert.equal(repaired.afterReport.categoryCounts.stale_cookie, 0);
  assert.equal(repaired.afterReport.categoryCounts.duplicate_h, 0);

  // 4. Python side supports targeted repair + auto_login_agent flags
  const files = generateRepairedPythonFiles(testPool, INITIAL_TASK_CONFIG, INITIAL_ENGINE_SETTINGS);
  assert.ok(files['eastmoney_api.py'].includes('check_account_health'));
  assert.ok(files['auto_login_agent.py'].includes('STALE_LOGIN_COOKIE_NAMES'));
  assert.ok(files['auto_login_agent.py'].includes('--usernames'));
  assert.ok(files['auto_login_agent.py'].includes('--usernames-file'));
  assert.ok(files['auto_login_agent.py'].includes('--force-relogin'));
  assert.ok(files['gui_app.py'].includes('one_click_repair'));
  assert.ok(files['gui_app.py'].includes('repair_missing_h'));
  assert.ok(files['gui_app.py'].includes('repair_relogin'));
  assert.ok(files['gui_app.py'].includes('btnHealthOneClickRepair'));
});

test('Goal 4: P0/P1 hardening (atomic writes, account-safe save, async proxy pool, pure-click empty pool, SQLite WAL persistence, security guards & 6 redlines)', () => {
  const files = generateRepairedPythonFiles(
    INITIAL_ACCOUNTS,
    INITIAL_TASK_CONFIG,
    INITIAL_ENGINE_SETTINGS,
    createInitialTenants('2026-11-29'),
    DEFAULT_SAAS_SETTINGS
  );

  // 1. Atomic .tmp + os.replace + config.backup.json across all writers (Redline 1)
  assert.ok(files['main_engine.py'].includes('def write_json_atomic'));
  assert.ok(files['main_engine.py'].includes('os.replace(tmp_path, abs_target)'));
  assert.ok(files['gui_app.py'].includes('os.replace(tmp_path, path)'));
  assert.ok(files['gui_app.py'].includes('config.backup.json'));
  assert.ok(files['auto_login_agent.py'].includes('def atomic_save_config'));
  assert.ok(files['auto_login_agent.py'].includes('os.replace(tmp_path, path)'));
  assert.ok(files['tenant_auth.py'].includes('os.replace(tmp, path)'));

  // 2. handle_save_config preserves disk accounts without overwriting newly harvested credentials
  assert.ok(files['gui_app.py'].includes('merged_cfg["accounts"] = list(disk_cfg.get("accounts") or [])'));

  // 3. proxy_pool.py async non-blocking API + incremental _SHARED_NODES merge + low-cost test probe (3 IPs)
  assert.ok(files['proxy_pool.py'].includes('async def get_proxy_for_account_async'));
  assert.ok(files['proxy_pool.py'].includes('ProxyPool._SHARED_NODES = merged_list'));
  assert.ok(files['proxy_pool.py'].includes('getnum|qty'));
  assert.ok(files['proxy_pool.py'].includes('async def refresh_from_api(self, probe_num: int = 3)'));
  assert.ok(files['gui_app.py'].includes('refresh_from_api(probe_num=3)'));
  assert.ok(files['gui_app.py'].includes('def _detect_proxy_billing_mode'));

  // 4. Empty AccountPool allowed for pure click tasks (never raises on empty list)
  assert.ok(files['account_pool.py'].includes('def get_next_account(self) -> Optional[Dict]:'));
  assert.ok(!files['account_pool.py'].includes('raise ValueError("No enabled accounts'));

  // 5. SQLite WAL jobs persistence & restart-to-paused recovery + graceful _on_cleanup
  assert.ok(files['gui_app.py'].includes('JOBS_DB_FILE'));
  assert.ok(files['gui_app.py'].includes('PRAGMA journal_mode=WAL'));
  assert.ok(files['gui_app.py'].includes('def _init_jobs_db'));
  assert.ok(files['gui_app.py'].includes('def _restore_jobs_from_db'));
  assert.ok(files['gui_app.py'].includes('async def _on_cleanup'));
  assert.ok(files['gui_app.py'].includes('app.on_cleanup.append(_on_cleanup)'));

  // 6. Security hardening: handle_test_proxy admin-only 403, login rate-limit, Secure cookie on HTTPS, CSS job-table fix
  assert.ok(files['gui_app.py'].includes('仅系统管理员可测试平台代理网关'));
  assert.ok(files['gui_app.py'].includes('_LOGIN_FAIL_TRACKER'));
  assert.ok(files['gui_app.py'].includes('secure=is_https'));
  assert.ok(files['gui_app.py'].includes('.job-table'));

  // 7. Redline 1: buildUpgradePatchZip strictly excludes sensitive production & runtime files (inspect real ZIP entry filenames)
  const patchBytes = buildUpgradePatchZip({
    ...files,
    'jobs_state.db': 'sqlite-placeholder',
    '_repair_missing_h.txt': '13800000001',
    '_repair_relogin.txt': '13800000002',
  });
  const dv = new DataView(patchBytes.buffer, patchBytes.byteOffset, patchBytes.byteLength);
  const zipEntryNames: string[] = [];
  for (let i = 0; i <= patchBytes.byteLength - 46; i++) {
    if (dv.getUint32(i, true) === 0x02014b50) {
      const nameLen = dv.getUint16(i + 28, true);
      const nameBytes = patchBytes.subarray(i + 46, i + 46 + nameLen);
      zipEntryNames.push(new TextDecoder('utf-8').decode(nameBytes));
    }
  }
  assert.ok(zipEntryNames.includes('main_engine.py'));
  assert.ok(zipEntryNames.includes('gui_app.py'));
  for (const forbidden of [
    'config.json',
    'saas_tenants.json',
    '账号密码批量导入表_accounts.csv',
    'jobs_state.db',
    '_repair_missing_h.txt',
    '_repair_relogin.txt',
  ]) {
    assert.ok(!zipEntryNames.includes(forbidden), `Upgrade patch ZIP must NEVER include ${forbidden}`);
  }
});

test('P0 anti-IP-burn & Windows Chromium crash self-healing: browser closed never invalidates proxies, eliminates route.fetch, reuses shared pool, and caps likes', () => {
  const files = generateRepairedPythonFiles(INITIAL_ACCOUNTS, INITIAL_TASK_CONFIG, INITIAL_ENGINE_SETTINGS);
  const mainPy = files['main_engine.py'];
  const proxyPy = files['proxy_pool.py'];
  const guiPy = files['gui_app.py'];

  // 1. Strict browser-closed classification vs proxy error + hit rollback
  assert.ok(mainPy.includes('def _is_browser_closed_error('));
  assert.ok(mainPy.includes('target page, context or browser has been closed'));
  assert.ok(mainPy.includes('target.createtarget'));
  assert.ok(mainPy.includes('release_proxy_hit'));
  assert.ok(mainPy.includes('return "browser_dead"'));
  assert.ok(proxyPy.includes('def release_proxy_hit('));

  // 2. Eliminated fragile Playwright route.fetch() and in-route network awaits in favor of instant LRU cache + detached background warm-up + unroute_all teardown
  assert.ok(mainPy.includes('async def _fetch_static_asset_direct('));
  assert.ok(!mainPy.includes('await route.fetch('), 'Must not call fragile Playwright route.fetch inside _abort_heavy');
  assert.ok(!mainPy.includes('fetched_pair = await self._fetch_static_asset_direct('), 'Must not await network I/O directly inside Playwright route callback');
  assert.ok(mainPy.includes('asyncio.create_task(self._fetch_static_asset_direct(orig_url, rtype, static_session))'));
  assert.ok(mainPy.includes('context.unroute_all(behavior="ignoreErrors")'));

  // 3. Shared single Playwright driver + Chromium runtime across all concurrent jobs, zero Playwright coroutine cancellation, OS-level PID stall watchdog, and Windows 16-slot cap
  assert.ok(mainPy.includes('def get_shared_browser_runtime(cls) -> dict:'));
  assert.ok(mainPy.includes('def _force_kill_playwright_process(pw_inst) -> None:'));
  assert.ok(mainPy.includes('"taskkill", "/F", "/T", "/PID"'));
  assert.ok(mainPy.includes('async def _shared_browser_watchdog() -> None:'));
  assert.ok(mainPy.includes('async def _start_fresh_pw_and_browser():'));
  assert.ok(mainPy.includes('await asyncio.wait_for(async_playwright().start(), timeout=15.0)'));
  assert.ok(mainPy.includes('channel="chromium"'));
  assert.ok(mainPy.includes('async def _ensure_healthy_browser('));
  assert.ok(mainPy.includes('browser_state["consecutive_fast_crashes"] >= 3'));
  assert.ok(mainPy.includes('浏览器崩溃熔断保护'));
  assert.ok(!mainPy.includes('"--disable-software-rasterizer"'), 'Must not pass --disable-software-rasterizer on GPU-less Windows Server');
  assert.ok(!mainPy.includes('scroll_task.cancel()'), 'Must NEVER cancel an active Playwright page.evaluate task');
  assert.ok(!mainPy.includes('asyncio.wait_for(cur_b.new_context('), 'Must NEVER wrap active Playwright new_context in asyncio.wait_for');
  assert.ok(!mainPy.includes('asyncio.wait_for(\n                        page.goto('), 'Must NEVER wrap active Playwright page.goto in asyncio.wait_for');
  assert.ok(mainPy.includes('page.set_default_timeout(8500)'));
  assert.ok(mainPy.includes('page.set_default_navigation_timeout(9000)'));
  assert.ok(mainPy.includes('"context_create_sem": asyncio.Semaphore(3)'));
  assert.ok(mainPy.includes('browser_state["force_relaunch"] = True'));
  assert.ok(mainPy.includes('global_browser_slots = min(safe_slots, 16) if os.name == "nt" else safe_slots'));
  assert.ok(mainPy.includes('"err_aborted" in err_lower'));

  // 4. ProxyPool concurrent single-flight shared-node reuse (no redundant paid API call on ip_quota_saturated)
  assert.ok(proxyPy.includes('self._try_load_dynamic_api(force_fetch=False, max_uses_per_ip=max_uses_per_ip)'));
  assert.ok(guiPy.includes('max_remaining_clicks'));
  assert.ok(guiPy.includes('if max_remaining_clicks <= 0:'));

  // 5. Like worker strict budget reservation prevents 13/8 overshoot
  assert.ok(mainPy.includes('like_budget = {"reserved": 0}'));
  assert.ok(mainPy.includes('self.stats["likes"] + int(like_budget.get("reserved", 0))'));

  // 6. Seamless resume for paused/stopped jobs skips finished modes and preserves completed progress
  assert.ok(guiPy.includes("j.status === 'stopped' && (j.percent || 0) < 100"));
  assert.ok(guiPy.includes('elif action == "resume" and job["status"] in ("paused", "stopped"):'));
  assert.ok(guiPy.includes('job["resume_modes"] = run_modes'));
});

test('10GB Traffic Plan 85% bandwidth optimization & 17,000-IP over-extraction circuit breaker: blocks non-beacon PNG/SVG/iframe assets, skips slow beacons per-post, micro-batches extractions, and exposes live IP ledger', () => {
  const files = generateRepairedPythonFiles(INITIAL_ACCOUNTS, INITIAL_TASK_CONFIG, INITIAL_ENGINE_SETTINGS);
  const mainPy = files['main_engine.py'];
  const proxyPy = files['proxy_pool.py'];
  const guiPy = files['gui_app.py'];

  // 1. 85% proxy traffic reduction: aborts non-beacon images (.png stock charts, .svg, .ico, extensionless illustrations) and 3P sub_frame ads while preserving CommonRecommend.png & .gif beacons
  assert.ok(mainPy.includes('self._blocked_heavy_total += 1'));
  assert.ok(mainPy.includes('rtype == "sub_frame"'));
  assert.ok(mainPy.includes('rtype == "image"'));
  assert.ok(mainPy.includes('"commonrecommend" in rurl'));
  assert.ok(mainPy.includes('CommonRecommend.png'));
  assert.ok(mainPy.includes('".gif" in rurl'));
  assert.ok(mainPy.includes('self.stats["blocked_heavy"]'));
  assert.ok(mainPy.includes('self.stats["cache_hits"]'));

  // 2. Post-local slow-beacon skip (`skip_proxy_for_post`) never globally evicts healthy proxies from _SHARED_NODES
  assert.ok(mainPy.includes('def _is_post_local_slow_beacon_error('));
  assert.ok(mainPy.includes('self.proxy_pool.skip_proxy_for_post(proxy_str)'));
  assert.ok(proxyPy.includes('def skip_proxy_for_post(self, proxy_url: Optional[str]) -> None:'));
  assert.ok(proxyPy.includes('ProxyPool._LEDGER_LOCAL_SKIPS += 1'));

  // 3. Caller-aware & velocity-capped micro-batch extraction + zero-duplicate preflight check
  assert.ok(guiPy.includes('def _compute_dynamic_proxy_num(caller_max_uses: int = 1) -> int:'));
  assert.ok(guiPy.includes('ProxyPool.is_read_stalled(25.0)'));
  assert.ok(proxyPy.includes('async def ensure_preflight_ready(self, probe_num: int = 3) -> Dict:'));
  assert.ok(mainPy.includes('await self.proxy_pool.ensure_preflight_ready(probe_num=3)'));
  assert.ok(mainPy.includes('ProxyPool.record_read_completion()'));

  // 4. Hourly IP extraction hard circuit breaker + live tabular ledger + reset API
  assert.ok(proxyPy.includes('DEFAULT_MAX_HOURLY_EXTRACTED_IPS = 6000'));
  assert.ok(proxyPy.includes('def get_ledger_snapshot(cls, max_hourly_limit: int = 6000) -> Dict:'));
  assert.ok(proxyPy.includes('def reset_hourly_budget_breaker(cls) -> None:'));
  assert.ok(guiPy.includes('"/api/proxy/reset_budget"'));
  assert.ok(guiPy.includes('id="proxyLedgerStrip"'));
  assert.ok(guiPy.includes('id="maxHourlyIpInput"'));
  assert.ok(guiPy.includes('async function resetProxyBudgetBreaker()'));

  // 5. All inline <script> blocks inside gui_app.py parse cleanly as valid JavaScript
  const scriptBlocks = [...guiPy.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scriptBlocks.length >= 1, 'Expected at least one <script> block in gui_app.py');
  for (const [, jsSource] of scriptBlocks) {
    assert.doesNotThrow(() => new vm.Script(jsSource), 'Embedded JS in gui_app.py must have zero syntax errors');
  }
});

test('Workbench streamlining & deduplication: removes probe & HTTP trap, shrinks topbar to 5 core actions, collapses setup card, groups maintenance & secondary health actions', () => {
  const files = generateRepairedPythonFiles(INITIAL_ACCOUNTS, INITIAL_TASK_CONFIG, INITIAL_ENGINE_SETTINGS);
  const guiPy = files['gui_app.py'];

  // 1. Removed probe button, 3 redundant solo submit buttons, and duplicate topbar harvest buttons
  assert.ok(!guiPy.includes('id="btnProbe"'), 'Topbar must not render removed captcha probe button');
  assert.ok(!guiPy.includes('id="btnRunClick"'), 'Redundant solo click button must be removed');
  assert.ok(!guiPy.includes('id="btnRunLike"'), 'Redundant solo like button must be removed');
  assert.ok(!guiPy.includes('id="btnRunComment"'), 'Redundant solo comment button must be removed');
  assert.ok(!guiPy.includes('id="btnHarvestDirect"'), 'Duplicate topbar harvest_direct button must be removed');
  assert.ok(!guiPy.includes('id="btnHarvestNew"'), 'Duplicate topbar harvest_new button must be removed');
  assert.ok(!guiPy.includes('id="btnHarvestH"'), 'Duplicate topbar harvest_h button must be removed');

  // 2. Setup section collapsed by default with unified toggle & single btnTestProxy & maintenance disclosure
  assert.ok(guiPy.includes('id="setupSectionCard" style="display:none;"'));
  assert.ok(guiPy.includes('id="btnToggleSetupCard"'));
  assert.ok(guiPy.includes('class="btn btn-aux admin-only" id="btnTestProxy"'));
  assert.ok(guiPy.includes('class="admin-only maint-details"'));
  assert.ok(guiPy.includes('class="health-more-details"'));

  // 3. Reading engine locked to real browser (no trap HTTP <option>) while preserving hidden readEngineSelect ID
  assert.ok(guiPy.includes('<input type="hidden" id="readEngineSelect" value="browser" />'));
  assert.ok(!guiPy.includes('<option value="http">'), 'Trap HTTP read engine dropdown option must be removed');

  // 4. Null-safe setButtonsRunning and valid inline JS syntax
  assert.ok(guiPy.includes("['btnHarvest', 'btnFastDirect2', 'btnFastNew2', 'btnFastH2', 'btnInstallEnv'].forEach"));
  const scriptBlocks = [...guiPy.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  for (const [, jsSource] of scriptBlocks) {
    assert.doesNotThrow(() => new vm.Script(jsSource), 'Streamlined gui_app.py JS must parse cleanly');
  }
});

test('Universal high-efficiency account import, Cookie-direct fast-path, unique deviceid, ddddocr OCR & Context reuse pipeline', () => {
  // 1. Unique deviceid generator never emits legacy hardcoded placeholders
  const used = new Set<string>();
  for (let i = 0; i < 40; i++) {
    const d1 = generateUniqueDeviceId('12', used);
    const d2 = generateUniqueDeviceId('35', used);
    assert.equal(d1.length, 16);
    assert.equal(d2.length, 16);
    assert.ok(d1.startsWith('12'));
    assert.ok(d2.startsWith('35'));
    assert.notEqual(d1, '12dkmnjhbgtyhjko');
    assert.notEqual(d2, '35dkmnjhbgtyhjko');
  }
  assert.equal(used.size, 80);

  // 2. Universal multi-format parser + Cookie-direct fast-path + dedup preview
  const existingAcc: AccountItem = {
    id: 'acc_old_1',
    username: '13800138001',
    password: 'OldPassword',
    cookie: '',
    deviceid: '12dkmnjhbgtyhjko',
    like_deviceid: '35dkmnjhbgtyhjko',
    h: '',
    proxy_ip: '127.0.0.1',
    proxy_port: 1080,
    proxy_city: '本地',
    enabled: false,
    status: 'pending_harvest',
    daily_comments_used: 0,
    total_clicks: 0,
    total_likes: 0,
    total_comments: 0,
    captcha_hits: 0,
  };
  const rawInput = [
    '序号\t手机号\t密码',
    '# 注释行自动忽略',
    '13800138001----NewPassword123',
    '13800138002:PassColon88',
    '1\t13800138003\tPassExcel99',
    '13800138004----PassCookie----ct=abc123; ut=xyz789; RequestData=stale_junk----a1b2c3d4e5f60718293a4b5c6d7e8f90',
    '13800138002:PassDuplicateIgnored',
    'bad_single_token_without_password',
  ].join('\n');

  const parsed = parseUniversalAccountImport(rawInput, [existingAcc]);
  assert.equal(parsed.summary.newCount, 3);
  assert.equal(parsed.summary.updateCount, 1);
  assert.equal(parsed.summary.cookieDirectCount, 1);
  assert.equal(parsed.summary.duplicateSkipped, 1);
  assert.equal(parsed.summary.invalidLines, 1);

  const updByUser = new Map(parsed.updates.map((u) => [u.username, u]));
  assert.equal(updByUser.get('13800138001')?.password, 'NewPassword123');
  assert.notEqual(updByUser.get('13800138001')?.deviceid, '12dkmnjhbgtyhjko');

  const addedByUser = new Map(parsed.accountsToAdd.map((a) => [a.username, a]));
  assert.equal(addedByUser.get('13800138003')?.password, 'PassExcel99');

  const ckAcc = addedByUser.get('13800138004');
  assert.ok(ckAcc);
  assert.equal(ckAcc.enabled, true, 'Cookie-direct account must be enabled immediately');
  assert.ok(ckAcc.cookie.includes('ct=abc123') && ckAcc.cookie.includes('ut=xyz789'));
  assert.ok(!ckAcc.cookie.includes('RequestData='), 'Stale login cookie keys must be stripped');
  assert.equal(ckAcc.h, 'a1b2c3d4e5f60718293a4b5c6d7e8f90');

  const devSet = new Set(parsed.accountsToAdd.map((a) => a.deviceid));
  assert.equal(devSet.size, parsed.accountsToAdd.length, 'Every newly imported account must have a distinct deviceid');

  // 3. Exported Python auto_login_agent.py & gui_app.py invariants
  const files = generateRepairedPythonFiles(INITIAL_ACCOUNTS, INITIAL_TASK_CONFIG, INITIAL_ENGINE_SETTINGS);
  const agentPy = files['auto_login_agent.py'];
  const guiPy = files['gui_app.py'];

  assert.ok(agentPy.includes('def generate_unique_deviceid('));
  assert.ok(agentPy.includes('def parse_xlsx_bytes_to_text('));
  assert.ok(agentPy.includes('async def _try_solve_login_captcha_ocr('));
  assert.ok(agentPy.includes('shared_browser=shared_browser'));
  assert.ok(agentPy.includes('--no-ocr'));
  assert.ok(agentPy.includes('[HARVEST_PROGRESS] done='));

  assert.ok(guiPy.includes('id="accountDropzone"'));
  assert.ok(guiPy.includes('id="accountImportFile" accept=".txt,.csv,.xlsx"'));
  assert.ok(guiPy.includes('id="importPreviewBar"'));
  assert.ok(guiPy.includes('id="harvestUseOcrChk"'));
  assert.ok(guiPy.includes('id="harvestBatchSizeSelect"'));
  assert.ok(guiPy.includes('id="btnImportAndActivate"'));
  assert.ok(guiPy.includes('id="harvestProgressBar"'));
  assert.ok(guiPy.includes('parse_xlsx_bytes_to_text'));
  assert.ok(guiPy.includes('"harvest_progress": dict(HARVEST_PROGRESS)'));

  const scriptBlocks = [...guiPy.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scriptBlocks.length >= 1);
  for (const [, jsSource] of scriptBlocks) {
    assert.doesNotThrow(() => new vm.Script(jsSource), 'Upgraded gui_app.py inline JS must be valid');
  }
});

test('click-word captcha dual-engine solver and default 股友XXX nickname auto-rename invariants', () => {
  // 1. Default nickname detection
  assert.equal(isDefaultEastMoneyNickname('股友10A8693377'), true);
  assert.equal(isDefaultEastMoneyNickname('股友99881122'), true);
  assert.equal(isDefaultEastMoneyNickname(''), true);
  assert.equal(isDefaultEastMoneyNickname('清风看趋势'), false);
  assert.equal(isDefaultEastMoneyNickname('稳健价值派88'), false);

  // 2. Random stock-forum nickname generator uniqueness & natural constraints
  const used = new Set<string>(['股友10A8693377']);
  const generated = new Set<string>();
  for (let i = 0; i < 60; i++) {
    const name = generateRandomStockNickname(used);
    assert.ok(name.length >= 4 && name.length <= 12, `Nickname length out of range: ${name}`);
    assert.equal(isDefaultEastMoneyNickname(name), false, `Generated nickname must not look like default 股友XXX: ${name}`);
    assert.ok(!name.startsWith('股友'), `Generated nickname must never start with 股友: ${name}`);
    generated.add(name);
  }
  assert.equal(generated.size, 60, 'All 60 generated nicknames must be unique');

  // 3. Exported config.json, auto_login_agent.py, and gui_app.py invariants
  const files = generateRepairedPythonFiles(
    INITIAL_ACCOUNTS,
    INITIAL_TASK_CONFIG,
    {
      ...INITIAL_ENGINE_SETTINGS,
      captcha_api_provider: 'jfbym',
      captcha_api_token: 'demo_token_123',
      auto_rename_default_nickname: true,
    }
  );

  const cfgObj = JSON.parse(files['config.json']);
  assert.equal(cfgObj.settings.captcha_api_provider, 'jfbym');
  assert.equal(cfgObj.settings.captcha_api_token, 'demo_token_123');
  assert.equal(cfgObj.settings.auto_rename_default_nickname, true);

  const agentPy = files['auto_login_agent.py'];
  assert.ok(agentPy.includes('def is_default_eastmoney_nickname('));
  assert.ok(agentPy.includes('def generate_random_stock_nickname('));
  assert.ok(agentPy.includes('def _call_cloud_click_captcha_api_sync('));
  assert.ok(agentPy.includes('def _solve_click_captcha_local_sync('));
  assert.ok(agentPy.includes('async def _try_solve_click_word_captcha('));
  assert.ok(agentPy.includes('async def _try_auto_rename_default_nickname('));
  assert.ok(agentPy.includes('验证成功'));
  assert.ok(agentPy.includes('--no-auto-rename'));
  assert.ok(agentPy.includes('基本资料') || agentPy.includes('basicinfo'));

  const guiPy = files['gui_app.py'];
  assert.ok(guiPy.includes('id="harvestAutoRenameChk"'));
  assert.ok(guiPy.includes('id="captchaApiProviderSelect"'));
  assert.ok(guiPy.includes('id="captchaApiTokenInput"'));
  assert.ok(guiPy.includes('--auto-rename'));
  assert.ok(guiPy.includes('--no-auto-rename'));
  assert.ok(guiPy.includes('auto_rename_default_nickname'));
  assert.ok(guiPy.includes('captcha_api_provider'));

  const scriptBlocks = [...guiPy.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scriptBlocks.length >= 2);
  for (const [, jsSource] of scriptBlocks) {
    assert.doesNotThrow(() => new vm.Script(jsSource), 'gui_app.py inline JS must remain syntactically valid');
  }

  // 4. Regression guard: proxy_pool.py must import Tuple for _HOURLY_EXTRACT_EVENTS
  const proxyPoolPy = files['proxy_pool.py'];
  assert.ok(
    /from typing import [^\n]*\bTuple\b/.test(proxyPoolPy),
    'proxy_pool.py must import Tuple from typing to avoid NameError on startup'
  );

  // 5. Regression guard: ddddocr/onnxruntime 0xC0000005 (3221225477) crash isolation probe
  assert.ok(agentPy.includes('def _probe_local_ocr_safe('));
  assert.ok(agentPy.includes('if not _probe_local_ocr_safe():'));
  assert.ok(agentPy.includes('importlib.util.find_spec("ddddocr")'));
  const solverPy = files['captcha_solver.py'];
  assert.ok(solverPy.includes('def _probe_ddddocr_subprocess_safe('));

  // 6. Regression guard: official UpdateBasicInfo API & UserAlias form extraction
  assert.ok(agentPy.includes('https://passport2.eastmoney.com/pub/JsonAPI/UpdateBasicInfo'));
  assert.ok(agentPy.includes("input[name='UserAlias']"));
  assert.ok(agentPy.includes('__RequestVerificationToken'));
});

import {
  extractAllCleanArticleUrls,
  TENANT_COMMENT_PRESETS,
  pickTenantPresetComments,
  buildTenantJobReportText,
  buildTenantBatchReportText,
} from './tenantEngine';

test('Tenant UX v6.3: multi-URL batch extraction, auto-queue relay, financial comment presets, delivery reports, self-service password change & obsidian-lava consistency', () => {
  // 1. Multi-URL extraction from share paragraphs, duplicate IDs, and bare numeric IDs
  const multiInput = `
    老师早上好，今天帮忙安排这三篇：
    1) 【盘面复盘】https://caifuhao.eastmoney.com/news/202611190011223344?from=weixin 麻烦先跑
    2) 重复粘贴一次 https://caifuhao.eastmoney.com/news/202611190011223344
    3) https://caifuhao.eastmoney.com/news/202611190055667788.html
    4) 纯编号 202611190099887766
  `;
  const extracted = extractAllCleanArticleUrls(multiInput);
  assert.deepEqual(extracted, [
    'https://caifuhao.eastmoney.com/news/202611190011223344?from=weixin',
    'https://caifuhao.eastmoney.com/news/202611190055667788.html',
    'https://caifuhao.eastmoney.com/news/202611190099887766',
  ]);
  assert.deepEqual(
    extractAllCleanArticleUrls(
      'https://caifuhao.eastmoney.com/news/202611190011223344https://caifuhao.eastmoney.com/news/202611190055667788'
    ),
    [
      'https://caifuhao.eastmoney.com/news/202611190011223344',
      'https://caifuhao.eastmoney.com/news/202611190055667788',
    ]
  );
  assert.deepEqual(extractAllCleanArticleUrls('   '), []);

  // 2. Batch prediction & auto-queue relay slot allocation
  const tenants = createInitialTenants('2026-11-18');
  const zhang = tenants[0]; // maxActiveTasks = 4
  const batchPred = predictTenantJobOutcome({
    url: extracted.join('\n'),
    modes: ['click', 'like'],
    targetClicks: 500,
    targetLikes: 15,
    targetComments: 5,
    concurrency: 5,
    hasProxyApi: true,
    platformManagedProxy: true,
    readyAccountsCount: 40,
    availableLikeH: 40,
    dailyCommentLimit: 5,
    tenant: zhang,
    runningJobsCount: 3, // 1 free slot left out of 4
    nowIso: '2026-11-18',
  });
  assert.equal(batchPred.status, 'ready');
  assert.equal(batchPred.immediateStartCount, 1);
  assert.equal(batchPred.autoQueuedCount, 2);
  assert.ok(batchPred.headline.includes('已识别 3 篇文章'));
  assert.ok(batchPred.headline.includes('立即开跑 1 篇 + 2 篇满槽自动接力'));

  // 3. Built-in financial comment presets & rotation
  assert.equal(TENANT_COMMENT_PRESETS.length, 4);
  for (const pack of TENANT_COMMENT_PRESETS) {
    const pickedA = pickTenantPresetComments(pack.key, 5, 0);
    const pickedB = pickTenantPresetComments(pack.key, 5, 2);
    assert.equal(pickedA.length, 5);
    assert.notDeepEqual(pickedA, pickedB, `Preset rotation must shift comments for ${pack.key}`);
  }

  // 4. Clean client-facing delivery report (zero proxy/cookie leakage)
  const sampleJob = {
    id: 'JOB-101',
    title: '半导体设备国产替代深度复盘',
    url: 'https://caifuhao.eastmoney.com/news/202611190011223344?from=share',
    resolved_url_id: '202611190011223344',
    modes: ['click', 'like', 'comment'] as ('click' | 'like' | 'comment')[],
    status: 'completed',
    target_clicks: 500,
    completed_clicks: 500,
    target_likes: 20,
    completed_likes: 20,
    target_comments: 8,
    completed_comments: 8,
    observed_read_start: 1200,
    observed_read_current: 1735,
    created_at: '14:30:00',
  };
  const singleReport = buildTenantJobReportText(sampleJob);
  assert.ok(singleReport.includes('【东财天枢 · 任务执行战报】'));
  assert.ok(singleReport.includes('半导体设备国产替代深度复盘'));
  assert.ok(singleReport.includes('有效阅读 500/500 ｜ 点赞互动 20/20 ｜ 精选评论 8/8'));
  assert.ok(singleReport.includes('公开阅读：1200 → 1735（净增 +535）'));
  assert.ok(!/cookie|proxy|ct=|ut=|deviceid/i.test(singleReport));

  const batchReport = buildTenantBatchReportText([sampleJob]);
  assert.ok(batchReport.includes('【东财天枢 · 批量结单汇总战报（共 1 篇）】'));
  assert.ok(batchReport.includes('累计完成：阅读 +500 ｜ 点赞 +20 ｜ 评论 +8'));

  // 5. Exported Python SaaS tenant UX invariants & obsidian-lava theme compliance
  const files = generateRepairedPythonFiles(
    INITIAL_ACCOUNTS,
    INITIAL_TASK_CONFIG,
    INITIAL_ENGINE_SETTINGS
  );
  const tenantAuthPy = files['tenant_auth.py'];
  assert.ok(tenantAuthPy.includes('def change_user_password('));

  const guiPy = files['gui_app.py'];
  assert.ok(guiPy.includes('/api/auth/change_password'));
  assert.ok(guiPy.includes('async def handle_auth_change_password('));
  assert.ok(guiPy.includes('def _auto_relay_next_pending_job('));
  assert.ok(guiPy.includes('async def _probe_job_article_title_bg('));
  assert.ok(guiPy.includes('def _extract_all_article_urls_from_text('));
  assert.ok(guiPy.includes('id="enableSpintaxChk"'));
  assert.ok(guiPy.includes('id="batchUrlTextarea"'));
  assert.ok(guiPy.includes('id="changePwdModal"'));
  assert.ok(guiPy.includes('function fillGuiCommentPreset('));
  assert.ok(guiPy.includes('function copyGuiJobReport('));
  assert.ok(guiPy.includes('function copyGuiBatchReport('));
  assert.ok(guiPy.includes('function cloneGuiJobToComposer('));
  assert.ok(!guiPy.includes('#2563EB') && !guiPy.includes('#4F46E5'), 'No cheap blue-purple gradient colors in gui_app.py');

  // Verify buildUpgradePatchZip still strictly excludes all user/tenant asset files (by real ZIP entry filenames)
  const patchBytes = buildUpgradePatchZip(
    {
      ...files,
      'config.backup.json': '{}',
      'saas_tenants.json': '{}',
      'jobs_state.db': 'sqlite',
      'tenants/zhang/config.json': '{}',
    },
    ''
  );
  const view = new DataView(patchBytes.buffer, patchBytes.byteOffset, patchBytes.byteLength);
  const dec = new TextDecoder();
  const entryNames: string[] = [];
  let off = 0;
  while (off + 30 <= patchBytes.byteLength && view.getUint32(off, true) === 0x04034b50) {
    const nameLen = view.getUint16(off + 26, true);
    const extraLen = view.getUint16(off + 28, true);
    const compSize = view.getUint32(off + 18, true);
    entryNames.push(dec.decode(patchBytes.subarray(off + 30, off + 30 + nameLen)));
    off += 30 + nameLen + extraLen + compSize;
  }
  assert.ok(entryNames.includes('gui_app.py'));
  assert.ok(entryNames.includes('tenant_auth.py'));
  for (const excluded of ['config.json', 'config.backup.json', 'saas_tenants.json', 'jobs_state.db']) {
    assert.ok(!entryNames.includes(excluded), `${excluded} must never appear in upgrade patch ZIP`);
  }
  assert.ok(!entryNames.some((n) => n.endsWith('_accounts.csv') || n.startsWith('tenants/')));
});

import {
  SAAS_PLAN_PRESETS,
  computeNaturalPacingPlan,
  isScheduledJobDue,
  formatScheduledStartLabel,
  isEnterpriseVipTenant,
  buildTelegramJobReportHtml,
} from './tenantEngine';

test('v6.4 Enterprise VIP quota, smooth natural pacing, scheduled launch, Telegram HTML report, and full Python parity', () => {
  // 1. Enterprise VIP preset matches 16 threads x 12 concurrent posts (16C/32G ECS dedicated tier)
  const vipPreset = SAAS_PLAN_PRESETS.enterprise_vip;
  assert.equal(vipPreset.maxConcurrency, 16);
  assert.equal(vipPreset.maxActiveTasks, 12);
  assert.ok(vipPreset.priceLabel.includes('10,000'));

  const initialTenants = createInitialTenants('2026-12-10');
  const vipSeed = initialTenants.find((t) => t.username === 'studio_vip')!;
  assert.equal(isEnterpriseVipTenant(vipSeed), true);
  assert.equal(vipSeed.hideExpiryCountdown, true);
  assert.ok((vipSeed.vipBrandTitle || '').includes('专属云端中枢'));
  assert.equal(isEnterpriseVipTenant(initialTenants[0]), false);

  // 2. Smooth natural pacing downscales concurrency and computes organic per-worker sleep
  const fastPlan = computeNaturalPacingPlan(500, 60, 16, 'fast');
  assert.equal(fastPlan.mode, 'fast');
  assert.equal(fastPlan.perWorkerDelaySec, 0);
  assert.equal(fastPlan.recommendedConcurrency, 16);

  const smoothPlan = computeNaturalPacingPlan(600, 120, 16, 'smooth');
  assert.equal(smoothPlan.mode, 'smooth');
  assert.equal(smoothPlan.clicksPerMinute, 5);
  assert.equal(smoothPlan.recommendedConcurrency, 2);
  assert.ok(smoothPlan.perWorkerDelaySec >= 10 && smoothPlan.perWorkerDelaySec <= 30);
  assert.ok(smoothPlan.summaryText.includes('匀速自然投放'));

  // 3. Scheduled start evaluation & human label
  const baseMs = Date.parse('2026-12-10T10:00:00');
  assert.equal(isScheduledJobDue('', baseMs), true);
  assert.equal(isScheduledJobDue('2026-12-10T09:55', baseMs), true);
  assert.equal(isScheduledJobDue('2026-12-10T10:30', baseMs), false);
  const label30 = formatScheduledStartLabel('2026-12-10T10:30', baseMs);
  assert.ok(label30.includes('10:30') && label30.includes('30 分钟'));

  // 4. Telegram HTML report formatting (clean HTML, zero secrets)
  const tgHtml = buildTelegramJobReportHtml(
    {
      id: 'JOB-VIP-1',
      title: '算力与半导体龙头资金复盘 <精选>',
      url: 'https://caifuhao.eastmoney.com/news/20261210100000123456789',
      resolved_url_id: '20261210100000123456789',
      modes: ['click', 'like'],
      status: 'completed',
      target_clicks: 1000,
      completed_clicks: 1000,
      target_likes: 50,
      completed_likes: 50,
      target_comments: 0,
      completed_comments: 0,
      observed_read_start: 2000,
      observed_read_current: 3042,
      pacing_mode: 'smooth',
      pacing_duration_minutes: 120,
    },
    '量化投研 · 专属云端中枢'
  );
  assert.ok(tgHtml.includes('量化投研 · 专属云端中枢 · 结单战报'));
  assert.ok(tgHtml.includes('&lt;精选&gt;'));
  assert.ok(tgHtml.includes('匀速自然投放（120 分钟曲线）'));
  assert.ok(tgHtml.includes('净增 <b>+1042</b>'));
  assert.ok(!/cookie|ct=|ut=|token|password/i.test(tgHtml));

  // 5. Exported Python SaaS carries full VIP, Telegram, Smooth Pacing, Scheduled Watchdog, and valid inline JS
  const files = generateRepairedPythonFiles(
    INITIAL_ACCOUNTS,
    INITIAL_TASK_CONFIG,
    INITIAL_ENGINE_SETTINGS,
    initialTenants,
    DEFAULT_SAAS_SETTINGS
  );
  const tenantsJson = JSON.parse(files['saas_tenants.json']);
  const exportedVip = tenantsJson.users.find((u: { username: string }) => u.username === 'studio_vip');
  assert.equal(exportedVip.plan_tier, 'enterprise_vip');
  assert.equal(exportedVip.hide_expiry_countdown, true);
  assert.equal(exportedVip.telegram_api_base, 'https://api.telegram.org');

  assert.ok(files['tenant_auth.py'].includes('def update_tenant_telegram_settings('));
  assert.ok(files['tenant_auth.py'].includes('"telegram_has_token"'));
  assert.ok(files['main_engine.py'].includes('is_smooth_pacing'));
  assert.ok(files['main_engine.py'].includes('smooth_delay_sec'));
  assert.ok(files['gui_app.py'].includes('/api/tenant/telegram'));
  assert.ok(files['gui_app.py'].includes('/api/tenant/telegram/test'));
  assert.ok(files['gui_app.py'].includes('async def _send_telegram_message('));
  assert.ok(files['gui_app.py'].includes('async def _scheduled_jobs_watchdog('));
  assert.ok(files['gui_app.py'].includes('def _is_scheduled_job_due('));
  assert.ok(files['gui_app.py'].includes('id="tgConfigModal"'));
  assert.ok(files['gui_app.py'].includes('id="pacingModeSelect"'));
  assert.ok(files['gui_app.py'].includes('id="scheduledStartInput"'));

  const scriptMatches = [...files['gui_app.py'].matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scriptMatches.length >= 2);
  for (const m of scriptMatches) {
    assert.doesNotThrow(() => {
      new vm.Script(m[1]);
    });
  }
});

test('VIP illustrated web guide builder generates escaped standalone HTML with all 12 annotation pins and valid inline JS', () => {
  assert.equal(GUIDE_STEP1_ANNOTATIONS.length, 6);
  assert.equal(GUIDE_STEP2_ANNOTATIONS.length, 6);

  const html = buildStandaloneVipGuideHtml({
    brandTitle: '东财声量 · <独享中枢>',
    badgeLabel: '机构独享席位',
    accessUrl: 'https://vip.zjacai.com',
    quotaSummary: '16核32G · 16线程 × 12篇',
    image1Src: 'data:image/png;base64,AAA',
    image2Src: 'data:image/png;base64,BBB',
  });

  assert.ok(html.startsWith('<!doctype html>'));
  assert.ok(html.includes('东财声量 · &lt;独享中枢&gt;'));
  assert.ok(html.includes('https://vip.zjacai.com'));
  assert.ok(html.includes('data:image/png;base64,AAA'));
  assert.ok(html.includes('data:image/png;base64,BBB'));
  assert.ok(html.includes('data-id="s1-1"'));
  assert.ok(html.includes('data-id="s2-6"'));
  assert.ok(!html.includes('月卡'));

  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'standalone guide HTML must include interactive script');
  assert.doesNotThrow(() => {
    new vm.Script(scriptMatch[1]);
  });
});

test('v6.5 3-minute per-IP cost optimization: Paid-IP-First bin-packing, billed_ips ledger, 145s TTL option, and versioned CDN JS cache with strict Redline 3 exclusions', () => {
  const customSettings = {
    ...INITIAL_ENGINE_SETTINGS,
    proxy_ttl_seconds: 145,
  };
  const files = generateRepairedPythonFiles(INITIAL_ACCOUNTS, INITIAL_TASK_CONFIG, customSettings);
  const proxyPy = files['proxy_pool.py'];
  const mainPy = files['main_engine.py'];
  const guiPy = files['gui_app.py'];
  const cfg = JSON.parse(files['config.json']);

  assert.equal(cfg.settings.proxy_ttl_seconds, 145);

  // 1. ProxyPool Paid-IP-First bin-packing, billed_ips accounting, zero-waste sequential preflight, 51daili ExpireTime, and typing.Set import
  assert.ok(/from typing import [^\n]*\bSet\b/.test(proxyPy), 'proxy_pool.py must import Set from typing');
  assert.ok(proxyPy.includes('_SHARED_GLOBAL_HITS: Dict[str, int] = {}'));
  assert.ok(proxyPy.includes('_LEDGER_BILLED_IPS: int = 0'));
  assert.ok(proxyPy.includes('def _parse_expire_ts('));
  assert.ok(proxyPy.includes('def _is_node_alive('));
  assert.ok(proxyPy.includes('item.get("ExpireTime")'));
  assert.ok(proxyPy.includes('def _absorb_paid_shared_nodes_locked('));
  assert.ok(proxyPy.includes('def _select_optimal_node_locked('));
  assert.ok(proxyPy.includes('"billed_ips": billed'));
  assert.ok(proxyPy.includes('"billed_reuse_ratio": billed_reuse_ratio'));
  assert.ok(proxyPy.includes('"untouched_ips": max(0, extracted - billed)'));
  assert.ok(proxyPy.includes('for cand_node in sample:'));

  // 2. StaticAssetLRUCache allows versioned static CDN scripts while strictly forbidding dynamic/beacon/business URLs
  assert.ok(mainPy.includes('from urllib.parse import parse_qsl, urlparse'));
  assert.ok(mainPy.includes('SAFE_SCRIPT_QUERY_KEYS'));
  assert.ok(mainPy.includes('FORBIDDEN_QUERY_TOKENS'));
  assert.ok(mainPy.includes('def _is_safe_static_query(cls, query: str) -> bool:'));
  assert.ok(mainPy.includes('"cfhstatic."'));
  assert.ok(mainPy.includes('"emres."'));
  assert.ok(mainPy.includes('max_entries=384'));

  // 3. GUI exposes 145s 3-minute deep-reuse option, 51daili getapi2 recognition, and billed IP metrics with zero JS syntax errors
  assert.ok(guiPy.includes('<option value="145">145秒 (3分钟深度榨干·最省IP)</option>'));
  assert.ok(guiPy.includes('getapi2|51daili'));
  assert.ok(guiPy.includes('lg.billed_ips'));
  assert.ok(guiPy.includes('实扣复用'));

  const scriptMatches = [...guiPy.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scriptMatches.length >= 2);
  for (const m of scriptMatches) {
    assert.doesNotThrow(() => new vm.Script(m[1]));
  }
});

test('v6.6 tenant optimization: concurrent read+like+comment execution, like random interval, drift-proof scheduled launch, and proxy breaker auto-heal', () => {
  // 1. TypeScript concurrent round-robin in pickNextPendingModeInJob (click + like + comment run together)
  const comboTask = {
    ...INITIAL_TASK_CONFIG,
    target_clicks: 5,
    target_likes: 3,
    target_comments: 2,
    like_interval_max: 30,
    like_interval_unit: 'seconds' as const,
  };
  const job = createMultiTaskJob(comboTask, ['click', 'like', 'comment'], 1, 1000, true);
  assert.equal(job.like_interval_max, 30);
  assert.equal(job.like_interval_unit, 'seconds');
  assert.equal(pickNextPendingModeInJob(job, 0), 'click');
  assert.equal(pickNextPendingModeInJob(job, 1), 'like');
  assert.equal(pickNextPendingModeInJob(job, 2), 'comment');

  // 2. TypeScript scheduled timestamp safety (UTC epoch priority + malformed fail-safe)
  const nowMs = Date.now();
  const oneHourFutureTs = Math.round((nowMs + 3600_000) / 1000);
  const pastTs = Math.round((nowMs - 60_000) / 1000);
  assert.equal(isScheduledJobDue('2020-01-01T00:00', nowMs, oneHourFutureTs), false);
  assert.equal(isScheduledJobDue('2099-01-01T00:00', nowMs, pastTs), true);
  assert.equal(isScheduledJobDue('invalid-datetime-str', nowMs), false);
  assert.equal(isScheduledJobDue('', nowMs), true);

  // 3. Exported Python main_engine.py, proxy_pool.py & gui_app.py parity checks
  const files = generateRepairedPythonFiles(INITIAL_ACCOUNTS, comboTask, INITIAL_ENGINE_SETTINGS);
  const mainPy = files['main_engine.py'];
  const proxyPy = files['proxy_pool.py'];
  const guiPy = files['gui_app.py'];
  const cfg = JSON.parse(files['config.json']);

  assert.equal(cfg.task.like_interval_max, 30);
  assert.equal(cfg.task.like_interval_unit, 'seconds');

  const runIdx = mainPy.indexOf('async def run(');
  const runBody = mainPy.slice(runIdx, mainPy.indexOf('def print_summary(', runIdx));
  assert.ok(runBody.includes('coros.append(self._run_standalone_clicks())'));
  assert.ok(runBody.includes('coros.append(self._run_standalone_likes())'));
  assert.ok(runBody.includes('coros.append(self._run_standalone_comments())'));
  assert.ok(runBody.includes('await asyncio.gather(*coros)'));
  assert.ok(!runBody.includes('post_click_coros'), 'click/like/comment must run concurrently, not sequentially');
  assert.ok(mainPy.includes('like_interval_max = max(0.0, float(task_cfg.get("like_interval_max", 0) or 0))'));
  assert.ok(mainPy.includes('skip_initial_delay: bool = False'));
  assert.ok(mainPy.includes('点赞子任务启动 · 随机间隔模式'));

  assert.ok(proxyPy.includes('滑动1小时窗口自然回落或管理员调高/关闭上限后'));

  assert.ok(guiPy.includes('id="likeIntervalMaxInput"'));
  assert.ok(guiPy.includes('id="likeIntervalUnitSelect"'));
  assert.ok(guiPy.includes('id="btnInlineResetBreaker"'));
  assert.ok(guiPy.includes('function _parseGuiLocalDtMs('));
  assert.ok(guiPy.includes('scheduled_delay_seconds'));
  assert.ok(guiPy.includes('scheduled_start_ts'));
  assert.ok(guiPy.includes('def _parse_scheduled_start_ts('));
  assert.ok(guiPy.includes('skipped_scheduled'));
  assert.ok(guiPy.includes('hasScheduledPending'));

  const scriptMatches = [...guiPy.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scriptMatches.length >= 2);
  for (const m of scriptMatches) {
    assert.doesNotThrow(() => new vm.Script(m[1]));
  }
});

test('v6.7 billingEngine pure calculations: unit price conversion, proportional IP allocation, multi-day summary, and BOM CSV', () => {
  assert.equal(unitPricePerIpToPer1k(DEFAULT_PROXY_IP_UNIT_PRICE_RMB), 1.09);
  assert.equal(unitPricePer1kToPerIp(1.09), 0.00109);
  assert.equal(calculateProxyCostRmb(20183, 0.001091), 22.02);

  // Proportional allocation across concurrent tenants
  const alloc = allocateBilledIpsAcrossTenants(100, {
    vip_a: { reads: 750, likes: 0, comments: 0 },
    vip_b: { reads: 250, likes: 0, comments: 0 },
  });
  assert.equal(alloc.vip_a, 75);
  assert.equal(alloc.vip_b, 25);

  const tenants = createInitialTenants('2026-12-17');
  const report = buildBillingSummaryReport({
    todayIso: '2026-12-17',
    daysWindow: 30,
    unitPricePerIpRmb: 0.001091,
    tenants,
    dailyTenantRows: [
      { day: '2026-12-17', tenant: 'vip_a', jobs_completed: 20, reads: 20000, likes: 200, comments: 200, proxy_hits: 20400, est_billed_ips: 6000 },
      { day: '2026-12-17', tenant: 'admin', jobs_completed: 10, reads: 10000, likes: 100, comments: 100, proxy_hits: 10200, est_billed_ips: 4000 },
      { day: '2026-12-16', tenant: 'vip_a', jobs_completed: 10, reads: 10000, likes: 100, comments: 100, proxy_hits: 10200, est_billed_ips: 3000 },
    ],
    dailyProxyRows: [
      { day: '2026-12-17', api_calls: 400, extracted_ips: 10000, billed_ips: 10000, assigned_hits: 45000, hard_evicts: 12 },
      { day: '2026-12-16', api_calls: 120, extracted_ips: 3000, billed_ips: 3000, assigned_hits: 13500, hard_evicts: 4 },
    ],
  });
  assert.equal(report.today.billed_ips, 10000);
  assert.equal(report.today.cost_rmb, 10.91);
  assert.equal(report.today.reuse_ratio, 4.5);
  assert.equal(report.period_total.active_days, 2);
  assert.equal(report.period_total.billed_ips, 13000);
  assert.equal(report.by_tenant[0].tenant, 'vip_a');
  assert.equal(report.by_tenant[0].est_billed_ips, 9000);

  const csv = buildBillingCsv(report);
  assert.ok(csv.startsWith('\uFEFF报表类型,日期/租户'));
  assert.ok(csv.includes('vip_a'));
  assert.ok(csv.includes('2026-12-17'));
});

test('v6.7 exported Python: global dead-proxy blacklist, 8.5s fast goto timeout, slow-node demotion, and persistent SQLite daily/tenant billing', () => {
  const files = generateRepairedPythonFiles(INITIAL_ACCOUNTS, INITIAL_TASK_CONFIG, INITIAL_ENGINE_SETTINGS);
  const mainPy = files['main_engine.py'];
  const proxyPy = files['proxy_pool.py'];
  const guiPy = files['gui_app.py'];
  const cfg = JSON.parse(files['config.json']);

  assert.equal(cfg.settings.proxy_ip_unit_price_rmb, 0.001091);

  // Fast timeout & slow proxy reporting in main_engine.py
  assert.ok(mainPy.includes('timeout=8500'));
  assert.ok(mainPy.includes('report_slow_proxy(proxy_str, goto_ms)'));

  // Global dead blacklist & slow-node demotion in proxy_pool.py
  assert.ok(proxyPy.includes('DEAD_NODE_BAN_SECONDS = 240.0'));
  assert.ok(proxyPy.includes('_GLOBAL_DEAD_NODES: Dict[str, float] = {}'));
  assert.ok(proxyPy.includes('_SHARED_SLOW_STRIKES: Dict[str, int] = {}'));
  assert.ok(proxyPy.includes('def _is_node_dead_blacklisted('));
  assert.ok(proxyPy.includes('def report_slow_proxy('));
  assert.ok(proxyPy.includes('"dead_blacklisted": len(cls._GLOBAL_DEAD_NODES)'));

  // Persistent daily & per-tenant billing tables, APIs, and admin modal in gui_app.py
  assert.ok(guiPy.includes('CREATE TABLE IF NOT EXISTS billing_daily_tenant'));
  assert.ok(guiPy.includes('CREATE TABLE IF NOT EXISTS billing_daily_proxy'));
  assert.ok(guiPy.includes('def _flush_billing_ledger_to_db('));
  assert.ok(guiPy.includes('def _build_billing_summary('));
  assert.ok(guiPy.includes('/api/billing/summary'));
  assert.ok(guiPy.includes('/api/billing/price'));
  assert.ok(guiPy.includes('/api/billing/export_csv'));
  assert.ok(guiPy.includes('id="billingModal"'));
  assert.ok(guiPy.includes('id="btnBillingModal"'));
  assert.ok(guiPy.includes('async def _billing_flush_watchdog('));

  // Verify buildUpgradePatchZip STILL excludes jobs_state.db and protected user assets (parse ZIP local headers)
  const patchBytes = buildUpgradePatchZip(files);
  const view = new DataView(patchBytes.buffer, patchBytes.byteOffset, patchBytes.byteLength);
  const zipEntryNames: string[] = [];
  for (let i = 0; i <= patchBytes.length - 46; i++) {
    if (view.getUint32(i, true) === 0x02014b50) {
      const nameLen = view.getUint16(i + 28, true);
      const name = Buffer.from(patchBytes.subarray(i + 46, i + 46 + nameLen)).toString('utf8');
      zipEntryNames.push(name);
    }
  }
  assert.ok(zipEntryNames.includes('gui_app.py'));
  assert.ok(zipEntryNames.includes('proxy_pool.py'));
  assert.ok(zipEntryNames.includes('main_engine.py'));
  assert.ok(!zipEntryNames.some((n) => n === 'config.json' || n === 'config.backup.json' || n === 'saas_tenants.json' || n.startsWith('jobs_state.db') || n.startsWith('tenants/') || n.includes('_accounts.csv')));

  // Inline JS syntax must remain 100% valid
  const scriptMatches = [...guiPy.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scriptMatches.length >= 2);
  for (const m of scriptMatches) {
    assert.doesNotThrow(() => new vm.Script(m[1]));
  }
});

test('v6.8 anti-false-auto-stop: decouples hourly cap auto-wait from balance exhaustion, narrows transient keywords, raises 407 threshold to 12, and reports exact stop_reason', () => {
  const files = generateRepairedPythonFiles(INITIAL_ACCOUNTS, INITIAL_TASK_CONFIG, INITIAL_ENGINE_SETTINGS);
  const cfg = JSON.parse(files['config.json']);
  assert.equal(cfg.settings.max_hourly_proxy_ips, 6000);

  const mainPy = files['main_engine.py'];
  const proxyPy = files['proxy_pool.py'];
  const guiPy = files['gui_app.py'];

  // Hourly breaker decoupled from balance exhaustion + auto-wait without killing customer jobs
  assert.ok(proxyPy.includes('def is_hourly_breaker_tripped(self):'));
  assert.ok(proxyPy.includes('DEFAULT_MAX_HOURLY_EXTRACTED_IPS = 6000'));
  assert.ok(proxyPy.includes('("余额不足", "积分不足", "欠费", "已过期", "套餐已过期", "套餐到期", "套餐已用完", "额度已用完", "套餐失效")'));
  assert.ok(!proxyPy.includes('("余额", "欠费", "过期", "套餐")'), 'Bare 套餐 keyword must not falsely trip balance exhaustion on 51daili rate-limit');

  // MainEngine auto-wait, parallel-safe 407 threshold (12), and honest stop_reason reporting
  assert.ok(mainPy.includes('self.stop_reason: str = ""'));
  assert.ok(mainPy.includes('async def _wait_if_hourly_breaker(self) -> bool:'));
  assert.ok(mainPy.includes('if self._consecutive_407 >= 12 and not self.stop_requested:'));
  assert.ok(mainPy.includes('if res_tag == "hourly_wait":'));
  assert.ok(mainPy.includes('if res_tag == "proxy_wait":'));
  assert.ok(mainPy.includes('🛑 任务已自动停止（原因：{self.stop_reason}）'));
  assert.ok(guiPy.includes('eng.stop_reason = f"月卡到期或被停用（{reason}）"'));
});







