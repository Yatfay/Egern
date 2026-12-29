// 淘宝完全原生探针（定位全原生版无效卡点，非正式版）
// 每次触发记录 URL/env/Content-Encoding/响应体长度与头部/JSON.parse 成败/净化前后差异，
// 经 ctx.notify 发通知（上限 20 条）+ console.log 全量。净化逻辑即全原生版原文内嵌。
// 淘宝去广告（Egern 原生脚本）
// 行为规格来源：XinG9 xingjiu29/Taobao 上游脚本（作者 杏九）黑盒逆向，
// 净化逻辑为自有代码重写，读 ctx.env 细开关（24 个，true=隐藏）。
// 端点对照与差异见 behavior-spec.md / REPORT.md。
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
function envBool(env, key, def) {
  const v = env ? env[key] : undefined;
  if (v === undefined || v === null || v === "") return def;
  if (typeof v === "boolean") return v;
  const s = String(v).trim().toLowerCase();
  if (["false", "0", "no", "off"].includes(s)) return false;
  if (["true", "1", "yes", "on"].includes(s)) return true;
  return def;
}
const ser = (v, n) => { try { return JSON.stringify(v).slice(0, n || 1200); } catch { return ""; } };

// ---- 顶栏频道分类：返回该频道对应的隐藏开关值 ----
function tabHidden(tab, env) {
  const id = String((tab && tab.tabId) || "").toLowerCase();
  const text = String((tab && tab.text) || "").trim();
  if (id === "tuijian" || id === "subscribe" || text === "推荐" || text === "关注") return false;
  const H = (k, d) => envBool(env, k, d);
  if (id === "eleme" || text.includes("闪购")) return H("tab_hide_shangou", false);
  if (id === "1000000100073960527" || text.includes("超级立减")) return H("tab_hide_chaojilijian", true);
  if (id === "1000000100101101527" || text.includes("省钱周")) return H("tab_hide_shengqianzhou", true);
  if (id === "zhengfubutie" || text.includes("国补")) return H("tab_hide_guobu", true);
  if (id === "1000000100100614527" || text.includes("双12") || text.includes("双11") || text.includes("大促")) return H("tab_hide_double12", true);
  if (id === "fliggy" || text.includes("飞猪")) return H("tab_hide_fliggy", true);
  if (id === "pindao_0005" || text.includes("穿搭")) return H("tab_hide_chuanda", true);
  if (id === "pindao_0002" || text.includes("居家")) return H("tab_hide_jujia", true);
  if (id === "pindao_meishi" || text.includes("美食")) return H("tab_hide_meishi", true);
  if (id === "pindao_0010" || text.includes("数码")) return H("tab_hide_shuma", true);
  if (id === "newarrival" || text.includes("新品")) return H("tab_hide_xinpin", true);
  if (id === "pindao_0004" || text.includes("运动")) return H("tab_hide_yundong", true);
  if (id === "pindao_0006" || text.includes("美妆")) return H("tab_hide_meizhuang", true);
  if (id === "pindao_0003" || text.includes("户外")) return H("tab_hide_huwai", true);
  if (id === "pindao_0007" || text.includes("母婴")) return H("tab_hide_muying", true);
  if (id === "pindao_car" || text.includes("汽车")) return H("tab_hide_qiche", true);
  if (id === "pindao_yuanchandi" || text.includes("原产地")) return H("tab_hide_yuanchandi", true);
  if (id === "pindao_luxury" || text.includes("奢品")) return H("tab_hide_shepin", true);
  if (id === "pindao_chaowan" || text.includes("潮玩")) return H("tab_hide_chaowan", true);
  if (text.includes("双旦")) return H("tab_hide_shuangdan", true);
  if (id.includes("chongwu") || id.includes("pet") || text.includes("宠物")) return H("tab_hide_chongwu", true);
  return H("tab_hide_unknown", true);
}

// 搜索框滚动词清空（递归，深度上限防环）
const SEARCH_KEYS = new Set(["displaytext", "defaultword", "placeholder", "showtext", "hint", "shadeword", "tagtext"]);
function clearSearchWords(node, depth) {
  if (!node || depth > 7 || typeof node !== "object") return false;
  let changed = false;
  if (Array.isArray(node)) { for (const x of node) if (clearSearchWords(x, depth + 1)) changed = true; return changed; }
  for (const k of Object.keys(node)) {
    const lk = k.toLowerCase();
    if (SEARCH_KEYS.has(lk) && typeof node[k] === "string" && node[k].length > 0) { node[k] = ""; changed = true; }
    else if (node[k] && typeof node[k] === "object" && clearSearchWords(node[k], depth + 1)) changed = true;
  }
  return changed;
}
// regera 搜索框：searchText/searchTextConfig/displayText
function clearSearchBox(node, depth) {
  if (!node || depth > 14 || typeof node !== "object") return false;
  let changed = false;
  if (Array.isArray(node)) { for (const x of node) if (clearSearchBox(x, depth + 1)) changed = true; return changed; }
  for (const k of Object.keys(node)) {
    const lk = k.toLowerCase(), v = node[k];
    if (lk === "searchtext" && typeof v === "string" && v.length > 0) { node[k] = ""; changed = true; }
    else if (lk === "searchtextconfig" && typeof v === "string" && v.length > 2) { node[k] = "{}"; changed = true; }
    else if (lk === "displaytext" && typeof v === "string" && v.length > 0) { node[k] = ""; changed = true; }
    else if (v && typeof v === "object" && clearSearchBox(v, depth + 1)) changed = true;
  }
  return changed;
}
// newdetail 商详链接改写为 item 链接
function rewriteDetailUrl(node, depth) {
  if (!node || depth > 10 || typeof node !== "object") return false;
  let changed = false;
  if (Array.isArray(node)) { for (const x of node) if (rewriteDetailUrl(x, depth + 1)) changed = true; return changed; }
  for (const k of Object.keys(node)) {
    const v = node[k];
    if ((k === "targetUrl" || k === "url") && typeof v === "string" && v.includes("newdetail.taobao.com")) {
      const m = v.match(/[?&]id=(\d+)/);
      if (m) { node[k] = "https://item.taobao.com/item.htm?id=" + m[1]; changed = true; }
    } else if (v && typeof v === "object" && rewriteDetailUrl(v, depth + 1)) changed = true;
  }
  return changed;
}

const AD_CODE_WORDS = ["tx_feed_ad", "feed_ad", "brand_ad", "marketing_ip_card", "rank_card", "billboard",
  "brand_banner", "quanzhantui_ad", "ad_bidid", "coupon", "bottomfloat", "poplayer", "floatbar",
  "gongge", "zhuhuichang", "huichang", "recommend_zhengshi"];
const ICON_CODE_WORDS = ["icon_and_miniapp", "kingkong", "icon_slider"];
const AD_TPL_WORDS = ["tx_feed_ad", "feed_ad", "brand_ad", "marketing_ip_card", "wind_vane", "rank_card", "billboard"];
function isAdSection(sec, env) {
  if (!isObj(sec)) return false;
  const code = String(sec.sectionBizCode || "").toLowerCase();
  if (code === "categorytab" || code.includes("searchbar")) return false;
  if (code.startsWith("ad_") || code.includes("_ad") || code === "wind_vane") return true;
  if (AD_CODE_WORDS.some((w) => code.includes(w))) return true;
  if (envBool(env, "hide_home_icon_bar", true) && ICON_CODE_WORDS.some((w) => code.includes(w))) return true;
  const tpl = String((sec.template && sec.template.name) || "").toLowerCase();
  if (AD_TPL_WORDS.some((w) => tpl.includes(w))) return true;
  const args = isObj(sec.args) ? sec.args : null;
  if (args) {
    const ft = String((args.utLogMapEdge && args.utLogMapEdge.feedsType) || "").toUpperCase();
    if (ft === "MARKET_ACTIVITY" || ft.startsWith("AD_")) return true;
    if (typeof args.pid === "string" && args.pid.startsWith("mm_")) return true;
    if (typeof args.utLogMap === "string" && (args.utLogMap.includes("x_ad") || args.utLogMap.includes("ad_bidid") || args.utLogMap.includes("k2brand"))) return true;
  }
  const s = ser(sec, 1200);
  if (s.includes("热销榜") && s.includes("好评榜")) return true;
  if (s.includes("你可能喜欢：") || s.includes("你可能喜欢:")) return true;
  if (s.includes("天猫超级新品") || s.includes("超级品牌日") || s.includes("频道专享红包")) return true;
  if (s.includes("消费券") && (s.includes("去使用") || s.includes("立即使用"))) return true;
  if (s.includes("叠加") && s.includes("外卖红包")) return true;
  return false;
}

function purifyHome(root, env) {
  const data = root && root.data;
  if (!isObj(data)) return false;
  let changed = false;
  for (const k of ["popData", "floatBar", "bottomBar", "couponFloat", "poplayer", "overlays"]) {
    if (k in data) { delete data[k]; changed = true; }
  }
  if (!isObj(data.containers)) return changed;
  for (const cname of Object.keys(data.containers)) {
    const cont = data.containers[cname];
    if (!isObj(cont)) continue;
    for (const part of ["base", "delta"]) {
      const holder = cont[part];
      if (!isObj(holder) || !Array.isArray(holder.sections)) continue;
      const kept = [];
      for (const sec of holder.sections) {
        if (!isObj(sec)) { kept.push(sec); continue; }
        const code = String(sec.sectionBizCode || "").toLowerCase();
        if (code === "categorytab" && isObj(sec.content) && sec.content.tabs && typeof sec.content.tabs === "object") {
          const tabs = sec.content.tabs;
          const entries = Array.isArray(tabs) ? tabs.map((t, i) => [String(i), t]) : Object.keys(tabs).sort((a, b) => (Number(a) - Number(b)) || (a < b ? -1 : 1)).map((k) => [k, tabs[k]]);
          const alive = entries.filter(([, t]) => !tabHidden(t, env)).map(([, t]) => t);
          if (alive.length !== entries.length) {
            const obj = {}; alive.forEach((t, i) => { obj[String(i)] = t; });
            sec.content.tabs = obj; changed = true;
          }
          kept.push(sec); continue;
        }
        if (code.includes("searchbar")) {
          if (clearSearchWords(sec, 0)) changed = true;
          kept.push(sec); continue;
        }
        if (isAdSection(sec, env)) { changed = true; continue; }
        if (rewriteDetailUrl(sec, 0)) changed = true;
        kept.push(sec);
      }
      if (kept.length !== holder.sections.length) changed = true;
      holder.sections = kept;
    }
  }
  return changed;
}

function clearSceneContainers(root) {
  const containers = root && root.data && root.data.containers;
  if (!isObj(containers)) return false;
  let changed = false;
  for (const name of Object.keys(containers)) {
    const ln = name.toLowerCase();
    if (!["orderlist", "orderdetail", "pay_success", "collection", "cart", "my_taobao", "waitpay", "order"].some((w) => ln.includes(w))) continue;
    const cont = containers[name];
    if (!isObj(cont)) continue;
    if (isObj(cont.base)) {
      cont.base.sections = [];
      if (isObj(cont.base.pageParams)) cont.base.pageParams.isLastPage = "y";
      changed = true;
    }
    if (isObj(cont.delta)) { cont.delta.sections = []; changed = true; }
  }
  return changed;
}

const MINE_WORDS = ["recommend", "gameepoch", "gamemodule", "basementtip", "guessyoulike", "community"];
const MINE_TITLES = ["游戏中心", "试用领取", "天天领现金", "芭芭农场", "成就中心", "店铺优惠券", "百亿补贴红包", "去领取", "猜你喜欢", "社区广场"];
function purifyMine(root, env) {
  const data = root && root.data;
  if (!isObj(data)) return false;
  const hideCoupon = envBool(env, "mine_hide_coupon_card", true);
  let changed = false;
  const badName = (name) => MINE_WORDS.some((w) => name.includes(w)) || (hideCoupon && name.includes("couponcard"));
  const filterHier = (arr) => {
    const kept = [];
    for (const item of arr) {
      if (Array.isArray(item)) { const sub = filterHier(item); if (sub.length !== item.length) changed = true; kept.push(sub); continue; }
      const name = String((item && (item.moduleName || item.name)) || "").toLowerCase();
      if (name && badName(name)) { changed = true; continue; }
      kept.push(item);
    }
    return kept;
  };
  if (Array.isArray(data.hierarchy)) data.hierarchy = filterHier(data.hierarchy);
  if (isObj(data.hierarchyData)) {
    for (const k of Object.keys(data.hierarchyData)) {
      const lk = k.toLowerCase();
      const s = ser(data.hierarchyData[k], 1200);
      if (badName(lk) || MINE_TITLES.some((t) => s.includes(t)) || (hideCoupon && s.includes("领券中心"))) {
        delete data.hierarchyData[k]; changed = true;
      }
    }
  }
  if (isObj(data.data)) {
    for (const k of Object.keys(data.data)) {
      const lk = k.toLowerCase();
      if (["order", "header", "user", "tool"].some((w) => lk.includes(w))) continue;
      if (badName(lk)) { delete data.data[k]; changed = true; }
    }
  }
  if (isObj(data.global)) {
    for (const k of Object.keys(data.global)) {
      if (["secscreen", "secondfloor", "basement", "basementconfig"].includes(k.toLowerCase()) || k.toLowerCase().includes("recommend")) {
        delete data.global[k]; changed = true;
      }
    }
  }
  return changed;
}

function deleteDataKeys(root, protect, shouldDelete) {
  const inner = root && root.data && root.data.data;
  if (!isObj(inner)) return false;
  let changed = false;
  for (const k of Object.keys(inner)) {
    const lk = k.toLowerCase();
    if (protect.some((p) => lk.startsWith(p))) continue;
    if (shouldDelete(lk, inner[k])) { delete inner[k]; changed = true; }
  }
  return changed;
}

function purifyFlash(root) {
  const inner = root && root.data && root.data.data;
  if (!isObj(inner)) return false;
  let changed = false;
  const titles = ["天天抽15元", "免单红包", "超低价精选", "今日免单", "换季感冒", "流感发烧", "领流感守护券"];
  for (const k of Object.keys(inner)) {
    const lk = k.toLowerCase();
    if (["search", "header", "kingkong", "filter", "tab", "shop"].some((p) => lk.startsWith(p))) continue;
    const s = ser(inner[k], 700);
    const shopCard = s.includes("起送") && s.includes("月售");
    if (["banner", "popup", "float_template", "super_subsidy", "lowprice", "low_price"].some((w) => lk.includes(w)) ||
        (!shopCard && titles.some((t) => s.includes(t)))) {
      delete inner[k]; changed = true;
    }
  }
  return changed;
}

function dispatch(url, body, root, env) {
  const u = url.toLowerCase();
  if (u.includes("mtop.taobao.wireless.home.awesome.recommend")) return clearSceneContainers(root);
  if (u.includes("mtop.taobao.wireless.home.") || u.includes("newface.awesome") || u.includes("newface.stream")) return purifyHome(root, env);
  if (u.includes("mtop.taobao.reborn.mclaren") || u.includes("mtop.taobao.mclaren.menue") || u.includes("mtop.taobao.volvo.mytaobao")) return purifyMine(root, env);
  if (u.includes("mtop.guge.guangguang.redpoint")) {
    const d = root && root.data;
    if (!d || typeof d !== "object") return false;
    d.picUrl = ""; d.iconStreams = "[]"; d.topRight = {}; d.recReason = ""; d.recReasonPic = "";
    d.displayVideoIcon = "false"; d.liveAnimation = "false"; d.live = "false"; d.admissibleTriggers = [];
    return true;
  }
  if (u.includes("mtop.taobao.upp.service.gateway") || u.includes("mtop.taobao.mp.ucp.forward.gateway")) {
    const d = root && root.data;
    if (!isObj(d)) return false;
    let changed = false;
    if (d.schemeMapCache && typeof d.schemeMapCache === "object" && Object.keys(d.schemeMapCache).length > 0) { d.schemeMapCache = {}; changed = true; }
    if (Array.isArray(d.globalPriority) && d.globalPriority.length > 0) { d.globalPriority = []; changed = true; }
    if (d.policies && typeof d.policies === "object" && Object.keys(d.policies).length > 0) { d.policies = {}; changed = true; }
    return changed;
  }
  if (u.includes("mtop.taobao.regera.searchbar.get")) {
    return !!(root && root.data && root.data.searchBox) && clearSearchBox(root.data.searchBox, 0);
  }
  if (u.includes("mtop.trade.query.bag") || u.includes("mtop.trade.update.bag")) {
    return deleteDataKeys(root, ["item_", "shop_", "submit", "header", "tab", "footer", "bundle", "group"],
      (lk) => ["recommend", "banner", "coupon", "guess", "notice", "tip"].some((w) => lk.includes(w)));
  }
  if (u.includes("mtop.relationrecommend.newfacerecommend.recommend")) {
    if (!/recommend_(orderlist|orderdetail|pay_success|collection|cart|my_taobao|waitpay|order)/.test(body)) return false;
    return clearSceneContainers(root);
  }
  if (u.includes("mtop.relationrecommend.wirelessrecommend.recommend/2.0/")) {
    const r = root && root.data && root.data.result && root.data.result.result;
    if (r && Array.isArray(r.hintq_rolling) && r.hintq_rolling.length > 0) { r.hintq_rolling = []; return true; }
    return false;
  }
  if (u.includes("mtop.relationrecommend.wirelessrecommend.recommend/1.0/")) {
    if (body.includes("searchdoor")) {
      if (!root || !root.data || !Array.isArray(root.data.result)) return false;
      let changed = false;
      for (const item of root.data.result) {
        if (item && Array.isArray(item.searchdoor)) {
          const kept = item.searchdoor.filter((x) => String((x && x.tItemType) || "").toLowerCase().includes("history"));
          if (kept.length !== item.searchdoor.length) { item.searchdoor = kept; changed = true; }
        }
      }
      return changed;
    }
    if (body.includes("看了又看")) {
      if (!root || !isObj(root.data)) return false;
      root.data.result = []; root.data.data = {};
      return true;
    }
    return false;
  }
  if (u.includes("mtop.taobao.detail.data.get")) {
    const gate = body.includes("detail3FloatView") || body.includes('"bizChannel":"DetailSP"') ||
      body.includes('"type":"itemAddCartPopulation"') || body.includes("skuNewUsp") ||
      body.includes("carousel_overlay") || body.includes("close_retention_bubble");
    if (!gate) return false;
    return deleteDataKeys(root, ["item_", "shop_"], (lk) => lk === "detail3floatview" || lk === "skunewusp");
  }
  if (u.includes("mtop.taobao.newbuy.data.adjust") || u.includes("mtop.taobao.newbuy.data.build") || u.includes("mtop.trade.order.build")) {
    const exact = new Set(["usp", "uspcard", "retrievebubble", "conditionsalecard", "buyoneitemswindow", "buyonebusiness", "tiesale", "shunshoumai"]);
    return deleteDataKeys(root, ["item_", "shop_", "submit", "payment", "address", "delivery", "sku"], (lk) => exact.has(lk));
  }
  if (u.includes("waimai-guide.ele.me/gw/mtop.alsc.")) return purifyFlash(root);
  if (u.includes("mtop.taobao.bentley.plugin.account.batch") || u.includes("mtop.taobao.wireless.amp.imba.sync.rebase") || u.includes("mtop.taobao.alimp.bentley.msg.deliver")) {
    const model = root && root.data && root.data.model;
    if (!Array.isArray(model)) return false;
    const kept = model.filter((m) => {
      if (!isObj(m)) return true;
      if (m.name === "AI购物助手" || m.name === "AI助手") return false;
      if (String(m.oriId) === "1770349410617" || String(m.bizType) === "20441") return false;
      return true;
    });
    if (kept.length === model.length) return false;
    root.data.model = kept;
    return true;
  }
  if (u.includes("mtop.taobao.shot.resources.load")) {
    if (!body.includes("newAdvertisingSlot") && !body.includes("购物清单") && !body.includes("赢666元红包")) return false;
    const value = root && root.data && root.data.value;
    if (!isObj(value)) return false;
    let changed = false;
    for (const k of Object.keys(value)) {
      const entry = value[k];
      if (!isObj(entry) || !Array.isArray(entry.subContainerList)) continue;
      for (const sub of entry.subContainerList) {
        if (!isObj(sub) || !Array.isArray(sub.resourceList)) continue;
        const kept = sub.resourceList.filter((f) => {
          if (!isObj(f)) return true;
          if (f.componentCode === "newAdvertisingSlot") return false;
          const s = ser(f, 400);
          return !s.includes("购物清单") && !s.includes("赢666元红包");
        });
        if (kept.length !== sub.resourceList.length) { sub.resourceList = kept; changed = true; }
      }
    }
    return changed;
  }
  if (u.includes("mtop.trade.receipt.rendersimplepaysuccess")) {
    const rec = root && root.data && root.data.recommend;
    if (!isObj(rec)) return false;
    let changed = false;
    const shield = typeof rec.shield === "string" ? "true" : true;
    if (rec.shield !== shield) { rec.shield = shield; changed = true; }
    if (isObj(rec.params) && Object.keys(rec.params).length > 0) { rec.params = {}; changed = true; }
    return changed;
  }
  return false;
}

// SSE 流式响应：逐个 data: JSON 块净化，trailer 的 x-bin-length 按字节重算
function purifySse(url, body, env) {
  const sep = body.includes("\r\n") ? "\r\n" : "\n";
  const blockSep = sep + sep;
  const blocks = body.split(blockSep);
  let changed = false, trailerIdx = -1;
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (!block) continue;
    if (block.includes("event: trailer") || block.includes("event:trailer")) { trailerIdx = i; continue; }
    const lines = block.split(sep);
    for (let j = 0; j < lines.length; j++) {
      if (!lines[j].startsWith("data:")) continue;
      const text = lines[j].slice(5).trim();
      if (!text.startsWith("{")) continue;
      let obj;
      try { obj = JSON.parse(text); } catch { continue; }
      if (dispatch(url, text, obj, env)) { lines[j] = "data: " + JSON.stringify(obj); changed = true; }
    }
    blocks[i] = lines.join(sep);
  }
  if (!changed) return null;
  if (trailerIdx >= 0) {
    const prefix = blocks.slice(0, trailerIdx).join(blockSep) + blockSep;
    const byteLen = new TextEncoder().encode(prefix).length;
    const lines = blocks[trailerIdx].split(sep);
    for (let j = 0; j < lines.length; j++) {
      if (!lines[j].startsWith("data:")) continue;
      try {
        const obj = JSON.parse(lines[j].slice(5).trim());
        if (obj && typeof obj["x-bin-length"] !== "undefined") {
          obj["x-bin-length"] = String(byteLen);
          lines[j] = "data: " + JSON.stringify(obj);
        }
      } catch { /* 透传 */ }
    }
    blocks[trailerIdx] = lines.join(sep);
  }
  return blocks.join(blockSep);
}

const BLOCK_URL_WORDS = ["poplayer.template.alibaba.com", "mtop.taobao.wireless.home.splash.awesome.get",
  "mtop.taobao.homepage.miniapp.secondfloor.getconfig", "mtop.taobao.auge.delivery.private.popup.control",
  "mtop.taobao.social.pop.get", "mtop.taobao.detail.assistant.float.get",
  "mtop.taobao.wireless.home.pop.fatigue.record", "mtop.alsc.upp.tbet.", "mtop.cainiao.pickup.",
  "mtop.cnmd.", "mtop.cnt.reply.taouser.expose.mreply", "mtop.cainiao.nbnetflow.reply.taouser.expose.mreply",
  "mtop.com.cainiao.pickup.user.queryusergrowthadvertise"];

async function purify(ctx) {
  const url = (ctx && ctx.request && ctx.request.url) || "";
  if (!url) return undefined;
  const env = (ctx && ctx.env) || {};
  // http_request：非首页推荐流 0ms 拦截 / 开屏弹窗类空响应
  if (!ctx.response) {
    const u = url.toLowerCase();
    let payload = null;
    if (u.includes("mtop.relationrecommend.newfacerecommend.recommend")) {
      let reqBody = "";
      try {
        if (typeof ctx.request.body === "string") reqBody = ctx.request.body;
        else if (typeof ctx.request.text === "function") reqBody = await ctx.request.text();
      } catch { reqBody = ""; }
      let decoded = reqBody || "";
      try { if (decoded.includes("%")) decoded = decodeURIComponent(decoded); } catch { /* 原样 */ }
      const scenes = decoded.match(/recommend_(?:orderlist|orderdetail|pay_success|collection|cart|my_taobao|waitpay)[a-z0-9_]*/gi);
      if (scenes && scenes.length > 0) {
        const containers = {};
        for (const s of scenes) if (!(s in containers)) containers[s] = { base: { sections: [], pageParams: { isLastPage: "y" } } };
        payload = { api: "mtop.relationrecommend.newfacerecommend.recommend", data: { containers }, ret: ["SUCCESS::调用成功"], v: "1.0" };
      }
    } else if (BLOCK_URL_WORDS.some((w) => u.includes(w))) {
      payload = {};
    }
    if (payload === null) return undefined;
    const resp = { status: 200, headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify(payload) };
    if (typeof ctx.respond === "function") return ctx.respond(resp);
    return { response: resp };
  }
  let body = "";
  try { body = await ctx.response.text(); } catch { return undefined; }
  if (!body || typeof body !== "string") return undefined;
  try {
    if (body.startsWith("id:") || body.includes("\nevent:") || body.includes("\r\nevent:")) {
      const out = purifySse(url, body, env);
      return out !== null ? { body: out } : undefined;
    }
    let root;
    try { root = JSON.parse(body); } catch { return undefined; }
    if (!root || typeof root !== "object") return undefined;
    return dispatch(url, body, root, env) ? { body: JSON.stringify(root) } : undefined;
  } catch { return undefined; }
}

// ---- 探针包裹层 ----
function headerGet(headers, name) {
  try {
    if (!headers) return "(无headers)";
    if (typeof headers.get === "function") return headers.get(name) || headers.get(name.toLowerCase()) || "(缺失)";
    if (Array.isArray(headers)) { const h = headers.find((x) => String(x[0] || x.name || "").toLowerCase() === name); return h ? String(h[1] || h.value) : "(缺失)"; }
    for (const k of Object.keys(headers)) if (k.toLowerCase() === name) return String(headers[k]);
    return "(缺失) keys=" + Object.keys(headers).slice(0, 8).join(",");
  } catch (e) { return "(读取异常)" + e.message; }
}
export default async function (ctx) {
  const url = (ctx && ctx.request && ctx.request.url) || "";
  const api = (url.match(/mtop\.[a-z0-9_.]+/i) || ["(非mtop)"])[0];
  const env = (ctx && ctx.env) || {};
  const envKeys = Object.keys(env);
  const envSummary = "env键" + envKeys.length + "个 true=" + envKeys.filter((k) => String(env[k]) === "true").length +
    " false=" + envKeys.filter((k) => String(env[k]) === "false").length +
    " 闪购=" + env.tab_hide_shangou + " 金刚区=" + env.hide_home_icon_bar;
  let body = "", parseInfo = "无响应(http_request)", enc = "-", reqEnc = "-";
  try { reqEnc = headerGet(ctx.request.headers, "accept-encoding"); } catch {}
  let cachedCtx = ctx;
  if (ctx.response) {
    enc = headerGet(ctx.response.headers, "content-encoding");
    try { body = await ctx.response.text(); } catch (e) { body = ""; parseInfo = "读体异常:" + e.message; }
    if (body) {
      try { JSON.parse(body); parseInfo = "JSON.parse成功"; }
      catch (e) { parseInfo = "JSON.parse失败:" + e.message.slice(0, 80); }
    } else if (parseInfo === "无响应(http_request)") parseInfo = "响应体为空";
    // 缓存响应体喂净化逻辑，避免 body 二次读取
    cachedCtx = Object.assign({}, ctx, { response: Object.assign({}, ctx.response, { text: async () => body }) });
  }
  let result, err = "";
  try { result = await purify(cachedCtx); } catch (e) { err = "净化异常:" + e.message; }
  const outBody = result && typeof result.body === "string" ? result.body : null;
  const diff = outBody === null ? "净化未返回body(透传)" :
    "净化后长度" + outBody.length + " 差" + (outBody.length - body.length) + (outBody === body ? " 无变化" : " 有变化");
  const lines = [
    "API: " + api,
    envSummary,
    "Content-Encoding: " + enc + " | 请求Accept-Encoding: " + reqEnc,
    "响应体长度: " + body.length + " | " + parseInfo,
    diff + (err ? " | " + err : ""),
    "体前200: " + body.slice(0, 200).replace(/\s+/g, " "),
  ];
  const msg = lines.join("\n");
  try { console.log("[淘宝探针] " + msg); } catch {}
  try {
    let n = 0;
    if (ctx.storage) { n = Number(await ctx.storage.get("tb_probe_count")) || 0; await ctx.storage.set("tb_probe_count", String(n + 1)); }
    if (n < 20 && typeof ctx.notify === "function")
      ctx.notify({ title: "淘宝探针 #" + (n + 1), subtitle: api, body: msg });
  } catch {}
  return result;
}
