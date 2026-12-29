// 天猫去广告（Egern 原生脚本）
// 行为规格来源：XinG9 xingjiu29/Tmall 上游脚本（作者 杏九）黑盒逆向，
// 净化逻辑为自有代码重写，读 ctx.env 细开关（9 个，true=隐藏，默认全 true）。
// 判定为结构化 type/key 匹配，不做整段序列化文本判定（淘宝删过头教训）；
// 商品卡无广告标记时完整保留。端点对照见 REPORT.md。
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
function envBool(env, key, def) {
  const v = env ? env[key] : undefined;
  if (v === undefined || v === null || v === "") return def;
  if (typeof v === "boolean") return v;
  const s = String(v).trim().toLowerCase();
  if (s.startsWith("{{")) return def; // 未替换占位符字面值回默认值
  if (["false", "0", "no", "off"].includes(s)) return false;
  if (["true", "1", "yes", "on"].includes(s)) return true;
  return def;
}
function cfgOf(env) {
  const H = (k) => envBool(env, k, true);
  return {
    cash: H("home_hide_cash_icon"), hot: H("home_hide_hot_words"),
    icon: H("home_hide_icon_bar"), promo: H("home_hide_promo_cards"),
    alihealth: H("tab_hide_alihealth"), guobu: H("tab_hide_guobu"),
    baibu: H("tab_hide_baibu"), mineCoupon: H("mine_hide_coupon_card"),
    mineIcon: H("mine_hide_icon_bar"),
  };
}
function reqHeader(ctx, name) {
  try {
    const h = ctx && ctx.request && ctx.request.headers;
    if (!h) return "";
    if (typeof h.get === "function") return String(h.get(name) || h.get(name.toLowerCase()) || "");
    const ln = name.toLowerCase();
    for (const k in h) if (String(k).toLowerCase() === ln) return String(h[k] || "");
  } catch { /* 忽略 */ }
  return "";
}
const mtopBody = (api, data) => JSON.stringify({ api, data, ret: ["SUCCESS::调用成功"], v: "1.0" });

// ---- http_request 0ms 直截 ----
const REQ_MOCKS = [
  ["mtop.tmall.fc.resource.popplayer.precheck", () => ({ code: "200", data: { moduleNotMatch: "1", poplayerShouldPop: "false" }, desc: "操作成功", retCode: "0" })],
  ["mtop.fc.resource.float.protocol.get", () => ({ code: "200", data: { protocol_pop: [], message_style_pop: [], float_point: [] }, desc: "操作成功", retCode: "0" })],
  ["mtop.fc.touch.msgbox.topcard.get", () => ({ code: 0, data: [], desc: "成功" })],
  ["mtop.tmallx.search.searchsign", () => ({})],
  ["mtop.tmallx.search.hq", () => ({ hqStyleRowNum: "0", model: { list: [] } })],
  ["mtop.tmallx.search.hotsalelist4xservice", () => ({})],
  ["mtop.tmall.recommend.trade.rec.feeds", () => ({ data: [], hasMore: "false", success: "true" })],
];
async function requestPhase(ctx, u) {
  for (const [api, make] of REQ_MOCKS) {
    if (u.includes(api)) return mtopBody(api, make());
  }
  let combined = null;
  const combinedOf = async () => {
    if (combined !== null) return combined;
    let reqBody = "";
    try {
      if (typeof ctx.request.body === "string") reqBody = ctx.request.body;
      else if (typeof ctx.request.text === "function") reqBody = await ctx.request.text();
    } catch { reqBody = ""; }
    combined = (ctx.request.url || "") + "\n" + reqBody;
    for (let i = 0; i < 2; i++) {
      try { if (combined.includes("%")) combined = decodeURIComponent(combined); } catch { break; }
    }
    return combined;
  };
  if (u.includes("mtop.tmall.infinity.gateway.execute")) {
    const c = await combinedOf();
    if (c.includes("GUSESS_WHAT_YOU_LIKE_PAGE_ULTRON") || c.includes("TM_MESSAGE_RECMD")) {
      return mtopBody("mtop.tmall.infinity.gateway.execute", {
        data: {}, global: { hasMore: "false" },
        hierarchy: { root: "infinity_root_node", structure: { infinity_root_node: [] } },
      });
    }
    return null;
  }
  if (u.includes("mtop.fc.resource.data.get")) {
    const c = await combinedOf();
    const dataMap = {};
    const re = /\\?"regionMark\\?"\s*:\s*\\?"([^"\\]+)\\?"/g;
    let m;
    while ((m = re.exec(c)) !== null) dataMap[m[1]] = { frameList: [] };
    if (Object.keys(dataMap).length > 0) {
      return mtopBody("mtop.fc.resource.data.get", { code: "200", data: dataMap, retCode: "0" });
    }
  }
  return null;
}

// ---- AMDC 清洗：MITM 域名去 HTTPDNS 直连信息，防绕过 ----
const MITM_HOSTS = new Set(["acs.m.taobao.com", "guide-acs.m.taobao.com", "trade-acs.m.taobao.com",
  "waimai-guide.ele.me", "poplayer.template.alibaba.com"]);
function b64ToText(b64) {
  const bin = atob(b64.replace(/[^A-Za-z0-9+/=]/g, ""));
  const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}
function textToB64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function purifyAmdc(body) {
  try {
    const raw = String(body).trim();
    const isB64 = !raw.startsWith("{");
    const root = JSON.parse(isB64 ? b64ToText(raw) : raw);
    if (!root || !Array.isArray(root.dns)) return "";
    let changed = false;
    for (const item of root.dns) {
      if (!isObj(item) || !MITM_HOSTS.has(String(item.host || "").toLowerCase())) continue;
      item.servers = []; item.aisles = []; item.ips = [];
      item.clear = true; item.safeAisles = "https";
      if (Array.isArray(item.strategies)) item.strategies = [];
      item.ttl = Math.max(Number(item.ttl) || 0, 3600);
      changed = true;
    }
    if (!changed) return null; // 透传
    const next = JSON.stringify(root);
    return isB64 ? textToB64(next) : next;
  } catch { return ""; }
}

// ---- infinity 网关（首页/我的/消息推荐）----
function stripKeys(node, removed) {
  if (!node || removed.size === 0) return node;
  if (Array.isArray(node)) {
    return node.filter((el) => !(typeof el === "string" && removed.has(el)))
      .map((el) => stripKeys(el, removed));
  }
  if (isObj(node)) {
    const res = {};
    for (const k in node) if (!removed.has(k)) res[k] = stripKeys(node[k], removed);
    return res;
  }
  return node;
}
function isAdItem(o) {
  if (!isObj(o)) return false;
  if (String(o.isAd || "").toLowerCase() === "true") return true;
  const cl = String(o.clickUrl || o.action || "").toLowerCase();
  return cl.includes("a.alimama.cn") || cl.includes("click.mz.simba.taobao.com");
}
const PROMO_TYPES = ["tmall_home_mix_promotion_grid4", "tmall_home_mix_promotion", "tmall_home_mix_coupon",
  "tmall_home_mix_marketing", "tmall_home_mix_live_flash_sale", "tmall_home_mix_banner",
  "tmall_home_mix_rec_coupon", "tmall_home_grids_must_buy_list", "tmall_home_ai_recommend", "float_tips"];
function isHomeJunk(key, comp, cfg) {
  const lk = String(key || "").toLowerCase();
  const tp = String((comp && comp.type) || "").toLowerCase();
  if (cfg.hot && (lk === "tmall_home_search_hot_word" || tp.includes("search_hot_word"))) return true;
  if (cfg.icon && (lk === "tmall_home_mx_icon_v2_container" ||
      lk === "tmall_home_mx_slider_icon_v1_designtoken" ||
      tp.includes("mx_slider_icon") || lk.includes("mx_icon_v2"))) return true;
  if (!cfg.promo) return false;
  if (PROMO_TYPES.some((t) => tp.includes(t))) return true;
  if (["promotion_grid4", "live_flash_sale", "banner_fc_resource", "float_tips"].some((t) => lk.includes(t))) return true;
  const f = comp && comp.fields;
  if (isObj(f) && (isAdItem(f) || isAdItem(f.item) || isAdItem(f.leftItem) || isAdItem(f.rightItem))) return true;
  return false;
}
function clearSearchFields(obj, keys) {
  let changed = false;
  for (const k of keys) {
    if (typeof obj[k] === "string" && obj[k].length > 0) { obj[k] = ""; changed = true; }
  }
  return changed;
}
function purifyInfinity(root, rawBody, cfg) {
  if (!isObj(root) || !isObj(root.data)) return false;
  const d = root.data;
  const compMap = isObj(d.data) ? d.data : null;
  const isMy = (isObj(d.global) && (d.global.bizId === "tm_my_property" || d.global.scrollViewID === "mytmall")) ||
    (compMap && ("tm_my_orderinfo_new" in compMap || "mytmall_select_waterfall" in compMap || "tm_my_benefit_tip" in compMap)) ||
    (isObj(d.hierarchy) && isObj(d.hierarchy.structure) && "mytmall_select_waterfall" in d.hierarchy.structure);
  const isMsgRec = d.pageCode === "GUSESS_WHAT_YOU_LIKE_PAGE_ULTRON" ||
    rawBody.includes("GUSESS_WHAT_YOU_LIKE_PAGE_ULTRON") ||
    (compMap && Object.keys(compMap).some((k) => compMap[k] && compMap[k].type === "tmall_common_recommend_template_ultron"));
  if (isMsgRec) {
    d.data = {};
    d.hierarchy = { root: "infinity_root_node", structure: { infinity_root_node: [] } };
    if (!isObj(d.global)) d.global = {};
    d.global.hasMore = "false";
    return true;
  }
  let changed = false;
  if (isMy) {
    const removed = new Set();
    if (compMap) {
      for (const k of Object.keys(compMap)) {
        const tp = String((compMap[k] && compMap[k].type) || "").toLowerCase();
        const lk = k.toLowerCase();
        const drop =
          (cfg.mineCoupon && (tp.includes("tm_my_promotion") || tp.includes("tm_my_assets") ||
            tp === "tm_my_benefit_tip" || lk === "tm_my_benefit_tip")) ||
          (cfg.mineIcon && tp.includes("tm_my_innovation")) ||
          lk === "mytmall_select_waterfall" || lk.includes("my_tmall_water_fall") ||
          tp.includes("tm_my_recommend_item") || tp.includes("tm_my_fixed_recommend_item");
        if (drop) { delete compMap[k]; removed.add(k); changed = true; }
      }
    }
    if (removed.size > 0 && isObj(d.hierarchy) && d.hierarchy.structure) {
      d.hierarchy.structure = stripKeys(d.hierarchy.structure, removed);
    }
    if (isObj(d.global)) {
      const g = d.global;
      if (g.hasMore !== "false") { g.hasMore = "false"; changed = true; }
      if (g.inspireInsertConfig) { delete g.inspireInsertConfig; changed = true; }
      const sb = isObj(g.actionBar) && isObj(g.actionBar.searchBox) ? g.actionBar.searchBox : null;
      if (sb) {
        if (clearSearchFields(sb, ["placeHolder", "defaultQuery", "query", "showQuery", "text"])) changed = true;
        if (typeof sb.action === "string" && (sb.action.includes("placeHolder=") || sb.action.includes("defaultQuery="))) {
          sb.action = "tmall://page.tm/searchinput?fromPage=mytmall&searchType=default"; changed = true;
        }
        if (typeof sb.searchResultAction === "string" && sb.searchResultAction.includes("q=")) {
          sb.searchResultAction = "tmall://page.tm/searchinput?fromPage=mytmall&searchType=default"; changed = true;
        }
      }
      if (isObj(g.refreshCardV2)) {
        const rc = g.refreshCardV2;
        if (rc.paramsWithWaterfall) { delete rc.paramsWithWaterfall; changed = true; }
        if (cfg.mineCoupon && Array.isArray(rc.bizIds)) {
          const drop = new Set(["tm_my_fund", "tm_my_promotion", "tm_my_benefit_card"]);
          const next = rc.bizIds.filter((id) => !drop.has(id));
          if (next.length !== rc.bizIds.length) { rc.bizIds = next; changed = true; }
        }
      }
    }
    return changed;
  }
  // 首页 / 推荐 tab
  const hideTab = (t) => {
    if (!isObj(t)) return false;
    const tid = String(t.tabId || "").toLowerCase();
    const title = String(t.title || "").trim();
    if (tid === "subscribe" || tid === "recommend") return false;
    if (cfg.alihealth && (tid === "promotion_9nchannel" || title.includes("阿里健康"))) return true;
    if (cfg.guobu && (tid === "promotion_fanhongbao" || title === "国补")) return true;
    if (cfg.baibu && (tid === "promotion_baibu" || title === "百补")) return true;
    return false;
  };
  const hiddenTabIds = new Set();
  if (isObj(d.attachment)) {
    if ("floatTips" in d.attachment) { delete d.attachment.floatTips; changed = true; }
    const thf = isObj(d.attachment.tabHeader) && isObj(d.attachment.tabHeader.fields)
      ? d.attachment.tabHeader.fields : null;
    if (thf) {
      if (thf.enableAIMainTab && thf.enableAIMainTab !== "false") { thf.enableAIMainTab = "false"; changed = true; }
      if (isObj(thf.search)) {
        const sr = thf.search;
        if (clearSearchFields(sr, ["query", "showQuery", "text", "defaultQuery", "placeHolder",
          "queryBenefitText", "queryBenefitBackgroundColor", "queryBenefitTextColor", "icon",
          "queryIcon", "accessibilityText", "firstHotQueryColor"])) changed = true;
        if (sr.isBold && sr.isBold !== "false") { sr.isBold = "false"; changed = true; }
        if (sr.animationData) { delete sr.animationData; changed = true; }
        if (typeof sr.action === "string" && ["defaultQuery=", "placeHolder=", "showQuery=", "queryBenefitText="].some((w) => sr.action.includes(w))) {
          sr.action = "tmall://page.tm/searchinput?fromPage=homepage&noRegulation=true&searchType=default"; changed = true;
        }
        if (typeof sr.resultAction === "string" && (sr.resultAction.includes("q=") || sr.resultAction.includes("showQuery="))) {
          sr.resultAction = "tmall://page.tm/searchinput?fromPage=homepage&noRegulation=true&searchType=default"; changed = true;
        }
      }
      if (isObj(thf.tabHeader)) {
        const th = thf.tabHeader;
        if (cfg.cash && "ext2" in th) { delete th.ext2; changed = true; }
        if (Array.isArray(th.tabs)) {
          const kept = [];
          for (const t of th.tabs) {
            if (hideTab(t)) { if (t && t.tabId) hiddenTabIds.add(t.tabId); }
            else kept.push(t);
          }
          if (kept.length > 0 && kept.length !== th.tabs.length) {
            let recIdx = 0;
            kept.forEach((t, i) => { t.index = String(i); if (t.tabId === "recommend") recIdx = i; });
            th.tabs = kept;
            th.selectedIndex = String(recIdx);
            changed = true;
          }
        }
      }
    }
  }
  if (isObj(d.global) && isObj(d.global.extraParams)) {
    const ep = d.global.extraParams;
    for (const k of ["showAITabbar", "enableInputDynamicHint"]) {
      if (ep[k] && ep[k] !== "false") { ep[k] = "false"; changed = true; }
    }
    if (isObj(ep.aiTab2Config) && ep.aiTab2Config.showAITab2 !== "false") {
      ep.aiTab2Config.showAITab2 = "false"; changed = true;
    }
    if (hiddenTabIds.size > 0 && isObj(ep.homeImageChangeConfig) && Array.isArray(ep.homeImageChangeConfig.subTabList)) {
      const next = ep.homeImageChangeConfig.subTabList.filter((s) => s && !hiddenTabIds.has(s.tabId));
      if (next.length !== ep.homeImageChangeConfig.subTabList.length) {
        ep.homeImageChangeConfig.subTabList = next; changed = true;
      }
    }
  }
  if (hiddenTabIds.size > 0 && Array.isArray(d.pages)) {
    const kept = d.pages.filter((p) => p && !hiddenTabIds.has(p.pageId));
    if (kept.length > 0 && kept.length !== d.pages.length) { d.pages = kept; changed = true; }
  }
  if (compMap) {
    const removed = new Set(hiddenTabIds);
    for (const k of Object.keys(compMap)) {
      if (removed.has(k) || isHomeJunk(k, compMap[k], cfg)) {
        delete compMap[k]; removed.add(k); changed = true;
      }
    }
    if (removed.size > 0 && isObj(d.hierarchy) && d.hierarchy.structure) {
      d.hierarchy.structure = stripKeys(d.hierarchy.structure, removed);
    }
  }
  return changed;
}

// ---- 其余端点 ----
function purifyPlaceholder(root) {
  if (!isObj(root) || !isObj(root.data) || !Array.isArray(root.data.result)) return false;
  let changed = false;
  for (const item of root.data.result) {
    if (!isObj(item)) continue;
    if (clearSearchFields(item, ["text", "showQuery", "query", "defaultQuery", "placeHolder",
      "queryBenefitText", "queryBenefitBackgroundColor", "queryBenefitTextColor", "queryIcon",
      "mmbCount", "extendparam", "firstHotQueryColor"])) changed = true;
    for (const k of ["mmb", "isBold"]) {
      if (item[k] && item[k] !== "false") { item[k] = "false"; changed = true; }
    }
  }
  return changed;
}
function purifyTacData(root) {
  if (!isObj(root) || !isObj(root.data)) return false;
  let changed = false;
  const fudian = root.data["2019121901"];
  if (isObj(fudian) && isObj(fudian.data) && Object.keys(fudian.data).length > 0) {
    fudian.data = {}; changed = true;
  }
  const cfgBlock = root.data["2020041300"];
  if (isObj(cfgBlock) && Array.isArray(cfgBlock.data)) {
    const DROP = new Set(["myTmallPullRefresh", "homePullRefresh", "tmall-tabbar-ai"]);
    for (const entry of cfgBlock.data) {
      if (!isObj(entry)) continue;
      const inner = entry.data;
      if (isObj(inner) && isObj(inner.contactors)) {
        for (const ck of DROP) if (ck in inner.contactors) { delete inner.contactors[ck]; changed = true; }
      }
      if (Array.isArray(entry.activities)) {
        const before = entry.activities.length;
        entry.activities = entry.activities.filter((act) =>
          !isObj(act) || !Array.isArray(act.executeRule) ||
          !act.executeRule.some((r) => r && DROP.has(r.contactorId)));
        if (entry.activities.length !== before) changed = true;
      }
    }
  }
  return changed;
}
function purifyResourceData(root) {
  if (!isObj(root) || !isObj(root.data) || !isObj(root.data.data)) return false;
  let changed = false;
  for (const k of Object.keys(root.data.data)) {
    const entry = root.data.data[k];
    if (isObj(entry) && Array.isArray(entry.frameList) && entry.frameList.length > 0) {
      entry.frameList = []; changed = true;
    }
  }
  return changed;
}
function purifyMsgModules(root) {
  if (!isObj(root) || !isObj(root.data) || !Array.isArray(root.data.data)) return false;
  let changed = false;
  for (const item of root.data.data) {
    if (!isObj(item)) continue;
    for (const k of ["TopCard", "Feeds"]) {
      if (k in item && item[k] !== false) { item[k] = false; changed = true; }
    }
  }
  return changed;
}
const RESP_HANDLERS = [
  ["mtop.tmall.infinity.gateway.execute", (root, raw, cfg) => purifyInfinity(root, raw, cfg)],
  ["mtop.tmallx.search.placeholder", (root) => purifyPlaceholder(root)],
  ["mtop.fc.resource.tacdata.get", (root) => purifyTacData(root)],
  ["mtop.fc.resource.data.get", (root) => purifyResourceData(root)],
  ["mtop.fc.resource.float.protocol.get", (root) => {
    if (!isObj(root) || !isObj(root.data) || !isObj(root.data.data)) return false;
    root.data.data.protocol_pop = [];
    root.data.data.message_style_pop = [];
    root.data.data.float_point = [];
    return true;
  }],
  ["mtop.fc.touch.msgboxfrontfacade.querymodulesconfig", (root) => purifyMsgModules(root)],
  ["mtop.fc.touch.msgbox.topcard.get", (root) => {
    if (!isObj(root) || !isObj(root.data) || !Array.isArray(root.data.data) || root.data.data.length === 0) return false;
    root.data.data = []; return true;
  }],
  ["mtop.tmall.recommend.trade.rec.feeds", (root) => {
    if (!isObj(root) || !isObj(root.data) || !Array.isArray(root.data.data) || root.data.data.length === 0) return false;
    root.data.data = []; root.data.hasMore = "false"; return true;
  }],
  ["mtop.tmallx.search.searchsign", (root) => {
    if (!isObj(root) || !isObj(root.data) || Object.keys(root.data).length === 0) return false;
    root.data = {}; return true;
  }],
  ["mtop.tmallx.search.hq", (root) => {
    if (!isObj(root) || !isObj(root.data) || !isObj(root.data.model)) return false;
    root.data.model.list = []; return true;
  }],
  ["mtop.tmallx.search.hotsalelist4xservice", (root) => {
    if (!isObj(root) || !isObj(root.data) || Object.keys(root.data).length === 0) return false;
    root.data = {}; return true;
  }],
];

export default async function (ctx) {
  const url = (ctx && ctx.request && ctx.request.url) || "";
  if (!url) return undefined;
  const u = url.toLowerCase();
  const appKey = reqHeader(ctx, "x-appkey").trim();
  if (appKey && appKey !== "12615387") return undefined;
  const cfg = cfgOf((ctx && ctx.env) || {});
  if (!ctx.response) {
    let payload = null;
    try { payload = await requestPhase(ctx, u); } catch { payload = null; }
    if (payload === null) return undefined;
    const resp = { status: 200, headers: { "Content-Type": "application/json;charset=UTF-8" }, body: payload };
    if (typeof ctx.respond === "function") return ctx.respond(resp);
    return { response: resp };
  }
  let body = "";
  try { body = await ctx.response.text(); } catch { return undefined; }
  if (!body || typeof body !== "string") return undefined;
  try {
    if (u.includes("/amdc/mobiledispatch")) {
      const out = purifyAmdc(body);
      return out === null ? undefined : { body: out };
    }
    for (const [api, handler] of RESP_HANDLERS) {
      if (!u.includes(api)) continue;
      let root;
      try { root = JSON.parse(body); } catch { return undefined; }
      if (!isObj(root)) return undefined;
      return handler(root, body, cfg) ? { body: JSON.stringify(root) } : undefined;
    }
  } catch { return undefined; }
  return undefined;
}
