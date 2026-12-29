// 美团外卖净化（Egern 原生脚本）
// 行为规格来源：XinG9 xingjiu29/Meituan-Waimai 上游脚本（作者 杏九）黑盒逆向，
// 净化逻辑为自有代码重写，读 ctx.env 细开关。端点对照见 behavior-spec.md。
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
function parseStr(s) { try { const v = JSON.parse(s); return isObj(v) || Array.isArray(v) ? v : null; } catch { return null; } }
function envBool(env, key, def) {
  const v = env ? env[key] : undefined;
  if (v === undefined || v === null || v === "") return def;
  if (typeof v === "boolean") return v;
  const s = String(v).trim().toLowerCase();
  if (["false", "0", "no", "off"].includes(s)) return false;
  if (["true", "1", "yes", "on"].includes(s)) return true;
  return def;
}
// 广告判定 c
function isAd(o) {
  if (!isObj(o)) return false;
  if (Number(o.ad_type) > 0 || Number(o.adType) > 0) return true;
  if (o.ad_mark === true || o.adMark === true) return true;
  if (typeof o.ad_attr === "string" && o.ad_attr !== "" && o.ad_attr !== "0") return true;
  if (typeof o.string_data === "string") { const p = parseStr(o.string_data); if (p && isAd(p)) return true; }
  return false;
}
const MOD_ID_EXACT = new Set(["marketing_banner_module","operation_topic_module","home_little_fast_bar_component","channel_page_dessert_drink_area","offsite_new_paradigm_window_component","pickup_home_field_coupon_component","pickup_home_field_mix_slot_component","pickup_home_field_list_banner"]);
const TPL_EXACT = new Set(["waimai_mach_usercenter_homepage_future_operation_list","waimai_mach_usercenter_homepage_promotion_bar","waimai_kingkong_platinum_native","waimai_mach_usercenter_kingkong_special_drink_card_style","wm_home_list_platinum_rocks_mach","wm_pouch_common_element","waimai_mach_pro_homepage_self_pick_field_coupon","waimai_mach_pro_homepage_self_pick_field_slot","waimai_mach_pro_homepage_self_pick_field_list_banner"]);
function isAdModule(m) {
  if (!isObj(m)) return false;
  const id = typeof m.module_id === "string" ? m.module_id : "";
  const tpl = typeof m.template_id === "string" ? m.template_id : "";
  if (MOD_ID_EXACT.has(id)) return true;
  if (id.startsWith("creative_ad_card") || id.startsWith("home_page_side_insert_card") || id.startsWith("offsite_")) return true;
  if (id.includes("platinum-ad") || id.includes("platinum_ad") || id.includes("promotion_bar")) return true;
  if (TPL_EXACT.has(tpl)) return true;
  if (tpl.startsWith("waimai_mach_usercenter_homepage_theme_") || tpl.startsWith("waimai_mach_homepage_offsite_")) return true;
  if (tpl.includes("homepage_insert_card")) return true;
  if (typeof m.string_data === "string") { const p = parseStr(m.string_data); if (p && isAd(p)) return true; }
  if (isObj(m.json_data) && isAd(m.json_data)) return true;
  return false;
}
// positions 清 resources，返回是否真清过
function clearPositions(positions, excludeCode) {
  if (!Array.isArray(positions)) return false;
  let changed = false;
  for (const p of positions) {
    if (!isObj(p)) continue;
    if (excludeCode && (p.positionCode === excludeCode || p.position_code === excludeCode)) continue;
    if (Array.isArray(p.resources) && p.resources.length) { p.resources = []; changed = true; }
  }
  return changed;
}
function clearArr(o, key) { if (Array.isArray(o[key])) { const had = o[key].length > 0; o[key] = []; return had; } return false; }

const H = [
  [/\/horn_ios\/mergeRequest/i, (t) => {
    const cfg = t?.waimai?.data?.customer?.shark_config;
    if (!isObj(cfg)) return false;
    let changed = false;
    if (cfg.shark_switch !== 0) { cfg.shark_switch = 0; changed = true; }
    if ("shark_push_switch" in cfg && cfg.shark_push_switch !== 0) { cfg.shark_push_switch = 0; changed = true; }
    return changed;
  }],
  [/\/api\/v7\/openscreen/i, (t, d) => {
    if ("start_picture" in d) d.start_picture = "";
    if ("start_picture_new" in d) d.start_picture_new = "";
    if (Array.isArray(d.ad)) d.ad = [];
    return true;
  }],
  [/\/api\/v7\/startpicture/i, (t, d) => {
    d.start_picture = '{"ad":[],"birthdaymk":[],"mk":[]}';
    if ("start_picture_new" in d) d.start_picture_new = "";
    return true;
  }],
  [/\/api\/v6\/home\/bottom\/tabs/i, (t, d, env) => {
    let changed = false;
    if (Array.isArray(d.bubble_list) && d.bubble_list.length) { d.bubble_list = []; changed = true; }
    if (envBool(env, "hide_tab_shenquan", true) && Array.isArray(d.dynamic_tab_list)) {
      const kept = d.dynamic_tab_list.filter((x) => x && x.id !== 11 && x.name !== "神券");
      if (kept.length !== d.dynamic_tab_list.length) {
        kept.forEach((x, i) => { x.index = i + 1; });
        d.dynamic_tab_list = kept; changed = true;
      }
    }
    return changed;
  }],
  [/\/api\/v6\/home\/bottom\/resources/i, (t, d) => {
    d.control_data = {};
    clearArr(d, "resources"); clearArr(d, "banner_list");
    return true;
  }],
  [/\/api\/dsp\/getwindows/i, (t, d) => {
    let changed = false;
    if (typeof d.gaoyou_guide_window === "string") {
      const p = parseStr(d.gaoyou_guide_window);
      if (p && Array.isArray(p.positions)) { clearPositions(p.positions); d.gaoyou_guide_window = JSON.stringify(p); changed = true; }
    }
    if (clearPositions(d.positions)) changed = true;
    if ("high_guide_experiment" in d && d.high_guide_experiment !== 0) { d.high_guide_experiment = 0; changed = true; }
    return changed;
  }],
  [/\/api\/v6\/home\/topbuoy/i, (t, d) => clearPositions(d.positions)],
  [/\/api\/v6\/home\/sidebar/i, (t, d) => clearPositions(d.positions, "homepage_sidebar_qualification_rule_position")],
  [/\/api\/v6\/home\/second\/floor/i, (t, d) => {
    if ("home_second_floor_data" in d) d.home_second_floor_data = null;
    if ("extend_json_data" in d) d.extend_json_data = "";
    clearArr(d, "second_floor_list"); clearArr(d, "resource_list"); clearArr(d, "module_list");
    return true;
  }],
  [/\/api\/home\/message\/entrance/i, (t, d) => {
    if (isObj(d.baseInfo)) { d.baseInfo.hitShowEntrance = false; d.baseInfo.showTips = false; }
    clearArr(d, "bizMessageList");
    return true;
  }],
  [/\/api\/chat\/v1\/chatbot/i, (t, d) => {
    d.need_show = false; d.intelligent_guide_text = ""; d.entrance_guide_lottie = ""; d.intelligent_guide_lottie = "";
    return true;
  }],
  [/\/api\/v7\/loadInfo/i, (t, d) => {
    let changed = false;
    if (isObj(d.activity_bubble_info) && d.activity_bubble_info.is_show !== false) { d.activity_bubble_info.is_show = false; changed = true; }
    if (isObj(d.product_list_guide) && d.product_list_guide.enable_guide !== false) { d.product_list_guide.enable_guide = false; changed = true; }
    if (d.search_pic_mode_bubble_guide) { d.search_pic_mode_bubble_guide = false; changed = true; }
    if (isObj(d.intelligent_floating_layer) && d.intelligent_floating_layer.need_show !== false) { d.intelligent_floating_layer.need_show = false; changed = true; }
    return changed;
  }],
  [/\/api\/v6\/task\/mvpcoupon\/valid/i, (t, d) => { d.show_icon = 0; d.icon_url = ""; d.scheme = ""; return true; }],
  [/\/api\/v6\/home\/feeds\/rcmdboard/i, (t, d) => {
    let changed = false;
    if (d.home_biz_pop_ups_window) { d.home_biz_pop_ups_window = null; changed = true; }
    const sp = d.home_style_info?.selfPickUpInfo;
    if (typeof sp === "string") {
      const p = parseStr(sp);
      if (p && typeof p.bubbleDetail === "string") {
        const bd = parseStr(p.bubbleDetail);
        if (bd && clearPositions(bd.positions)) { p.bubbleDetail = JSON.stringify(bd); d.home_style_info.selfPickUpInfo = JSON.stringify(p); changed = true; }
      }
    }
    if (Array.isArray(d.module_list)) {
      const kept = [];
      for (const m of d.module_list) {
        if (!isObj(m) || isAdModule(m)) { changed = true; continue; }
        if (m.module_id === "wm_home_head_hot_search" && typeof m.string_data === "string") {
          const p = parseStr(m.string_data);
          if (p && isObj(p.roll_search_keyword) && Array.isArray(p.roll_search_keyword.roll_keywords) && p.roll_search_keyword.roll_keywords.length) {
            p.roll_search_keyword.roll_keywords = []; m.string_data = JSON.stringify(p); changed = true;
          }
        }
        if (m.module_id === "wm_home_head_poi_category" && typeof m.string_data === "string") {
          const p = parseStr(m.string_data);
          if (p) {
            p.bubble_max_num = 0;
            if (Array.isArray(p.primary_filter)) for (const f of p.primary_filter) if (isObj(f)) { delete f.bubble; delete f.bubble_info; }
            m.string_data = JSON.stringify(p); changed = true;
          }
        }
        kept.push(m);
      }
      d.module_list = kept;
    }
    return changed;
  }],
  [/\/api\/v6\/(?:home|channel)\/feeds\/(?:tabs|mainlist|list)/i, feedsS],
  [/\/api\/v6\/home\/pickup\/header/i, (t, d) => {
    let changed = false;
    const cleanHead = (o) => {
      let c = false;
      if (isObj(o.headerStyleInfo)) {
        if (o.headerStyleInfo.slogan !== "") { o.headerStyleInfo.slogan = ""; c = true; }
        if (o.headerStyleInfo.title !== "") { o.headerStyleInfo.title = ""; c = true; }
      }
      if (isObj(o.extra_data) && "repeatPurchasePopInfo" in o.extra_data) { delete o.extra_data.repeatPurchasePopInfo; c = true; }
      return c;
    };
    if (cleanHead(d)) changed = true;
    if (Array.isArray(d.module_list)) {
      const kept = [];
      for (const m of d.module_list) {
        if (!isObj(m) || isAdModule(m)) { changed = true; continue; }
        if (m.module_id === "pickup_home_head_common_component" && typeof m.string_data === "string") {
          const p = parseStr(m.string_data);
          if (p && cleanHead(p)) { m.string_data = JSON.stringify(p); changed = true; }
        }
        kept.push(m);
      }
      d.module_list = kept;
    }
    return changed;
  }],
  [/\/api\/v6\/home\/pickup\/list/i, feedsS],
  [/\/api\/v8\/act\/getinfo/i, (t) => { t.data = null; return true; }],
  [/\/api\/v6\/channel\/feeds\/rcmd/i, (t, d) => {
    let changed = false;
    if (Array.isArray(d.module_list)) {
      const kept = d.module_list.filter((m) => m === null || (isObj(m) && !isAdModule(m)));
      if (kept.length !== d.module_list.length) changed = true;
      d.module_list = kept;
    }
    const sd = d.module_float_footer?.string_data;
    if (typeof sd === "string") {
      const p = parseStr(sd);
      if (p && typeof p.subCategoryVoList === "string") {
        const list = parseStr(p.subCategoryVoList);
        if (Array.isArray(list)) {
          let c = false;
          for (const it of list) if (isObj(it) && it.labelText) { it.labelText = ""; c = true; }
          if (c) { p.subCategoryVoList = JSON.stringify(list); d.module_float_footer.string_data = JSON.stringify(p); changed = true; }
        }
      }
    }
    return changed;
  }],
  [/\/i\/must-try\/poi_list/i, (t) => {
    let d = t.data, wasStr = false;
    if (typeof d === "string") { d = parseStr(d); wasStr = true; }
    if (!isObj(d)) return false;
    const sd = d.poi_list_data?.module_header?.string_data;
    if (typeof sd !== "string") return false;
    const p = parseStr(sd);
    if (!p) return false;
    let changed = false;
    if (Array.isArray(p.top_banner) && p.top_banner.length) { p.top_banner = []; changed = true; }
    if (Array.isArray(p.side_banner) && p.side_banner.length) { p.side_banner = []; changed = true; }
    if (!changed) return false;
    d.poi_list_data.module_header.string_data = JSON.stringify(p);
    if (wasStr) t.data = JSON.stringify(d);
    return true;
  }],
  [/\/i\/must-try\/common_info/i, (t, d) => {
    const rp = d.cate_info?.extra_info?.red_packet;
    if (typeof rp !== "string") return false;
    const p = parseStr(rp);
    if (!p || !clearPositions(p.positions)) return false;
    d.cate_info.extra_info.red_packet = JSON.stringify(p);
    return true;
  }],
  [/\/api\/v7\/poi\/search\/home\/hotlabelandhistory/i, (t, d) => {
    clearArr(d, "labels"); clearArr(d, "recommend_poi"); clearArr(d, "hot_label_list"); clearArr(d, "search_guide_keywords");
    return true;
  }],
  [/\/api\/search\/guide\/ranks/i, (t, d) => { clearArr(d, "rankList"); clearArr(d, "newRankList"); return true; }],
  [/\/api\/v13\/search\/promotionwords/i, (t, d) => {
    if ("json_string" in d) d.json_string = "[]";
    clearArr(d, "words"); clearArr(d, "promotion_words");
    return true;
  }],
  [/\/api\/v1\/vision\/(?:page|modules)\/sc-native-home2/i, (t, d) => {
    let changed = false;
    const blocks = d.blocks;
    if (isObj(blocks)) {
      if (Array.isArray(blocks.second_floor) && blocks.second_floor.length) { blocks.second_floor = []; changed = true; }
      if (Array.isArray(blocks.banner)) {
        const kept = blocks.banner.filter((x) => !(isObj(x) && x.s_type === "sm_type_brand_acrossbanner"));
        if (kept.length !== blocks.banner.length) changed = true;
        blocks.banner = kept;
      }
      if (Array.isArray(blocks.float)) {
        const kept = [];
        for (const x of blocks.float) {
          if (!isObj(x)) { changed = true; continue; }
          if (x.s_type === "sm_type_brand_float_guide") { changed = true; continue; }
          if (x.s_type === "sm_type_home_float") {
            if (!isObj(x.props_data)) x.props_data = {};
            if (x.props_data.hide_activity_float !== 1) { x.props_data.hide_activity_float = 1; changed = true; }
          }
          kept.push(x);
        }
        blocks.float = kept;
      }
      const sc = blocks.navigation?.data?.search_carousel_text_info;
      if (isObj(sc) && Array.isArray(sc.search_carousel_text_list) && sc.search_carousel_text_list.length) { sc.search_carousel_text_list = []; changed = true; }
    }
    const promo = d.page_config?.data?.promotion;
    if (isObj(promo)) {
      if (Array.isArray(promo.brandAcrossBackgroundList) && promo.brandAcrossBackgroundList.length) { promo.brandAcrossBackgroundList = []; changed = true; }
      if (promo.bgPicUrl !== null && "bgPicUrl" in promo) { promo.bgPicUrl = null; changed = true; }
      if (promo.promotionType !== 0 && "promotionType" in promo) { promo.promotionType = 0; changed = true; }
    }
    return changed;
  }],
  [/\/api\/v1\/activity\/(?:banner|dialog)/i, (t) => { t.data = {}; return true; }],
  [/\/api\/v12\/poi\/supermarket\/channelpage/i, (t, d) => {
    if (!Array.isArray(d.card_info_list)) return false;
    const kept = d.card_info_list.filter((card) => {
      if (!isObj(card) || isAd(card)) return false;
      const mi = card.module_info;
      if (isObj(mi) && (isAd(mi) || (isObj(mi.json_data) && isAd(mi.json_data)))) return false;
      return true;
    });
    if (kept.length === d.card_info_list.length) return false;
    d.card_info_list = kept;
    return true;
  }],
  [/\/storm\/bridge\/drug-home-page\/vision-v2/i, (t, d) => {
    let changed = false;
    for (const k of ["drug_second_floor", "dialog_scheme_v2", "revisit_dialog_scheme", "revisit_guide"]) {
      if (d[k]) { d[k] = null; changed = true; }
    }
    const sc = d.search_carousel_text_info;
    if (isObj(sc) && Array.isArray(sc.search_carousel_text_list) && sc.search_carousel_text_list.length) { sc.search_carousel_text_list = []; changed = true; }
    if (Array.isArray(d.tab_list)) {
      const kept = d.tab_list.filter((x) => x && x.tabType !== 6 && x.tabName !== "小团健康管家");
      if (kept.length !== d.tab_list.length) changed = true;
      d.tab_list = kept;
    }
    if (Array.isArray(d.module_list)) {
      for (const m of d.module_list) {
        if (isObj(m) && m.module_id === "drug-homepage-new-market-zone" && isObj(m.json_data)
            && Array.isArray(m.json_data.banner_list) && m.json_data.banner_list.length) {
          m.json_data.banner_list = []; changed = true;
        }
      }
    }
    return changed;
  }],
  [/\/storm\/bridge\/drug-home-page\/feeds/i, (t, d) => {
    if (!Array.isArray(d.card_list)) return false;
    const drop = new Set(["drug-homepage-new-live-broadcast", "drug-homepage-new-service-center", "drug-homepage-new-resource-position"]);
    const kept = d.card_list.filter((c) => isObj(c) && !drop.has(c.template_id) && !isAd(c));
    if (kept.length === d.card_list.length) return false;
    d.card_list = kept;
    return true;
  }],
  [/\/storm\/bridge\/drug-home-page\/poi-list-v2/i, (t, d) => {
    if (!Array.isArray(d.poi_list)) return false;
    const kept = d.poi_list.filter((x) => x && !isAd(x));
    if (kept.length === d.poi_list.length) return false;
    d.poi_list = kept;
    return true;
  }],
  [/\/(?:s\/gateway\/mweb\/api\/(?:marketingPopup\/takeout|marketingResource\/show)|booking\/api\/marketing\/rewardBanner)/i, (t, d, env, url) => {
    if (/marketingPopup\/takeout/i.test(url)) { if (isObj(t.data)) t.data.popups = null; }
    else if (/marketing\/rewardBanner/i.test(url)) t.data = [];
    else t.data = null;
    return true;
  }],
  [/\/api\/v12\/order\/status/i, (t, d) => {
    if (!Array.isArray(d.module_list)) return false;
    const exact = new Set(["wm_order_status_after_buy_benefit_up","wm_order_status_recommend_info","wm_order_status_feed_flow","wm_order_status_redpacket_side_entrance","wm_order_status_redpacket_entrance"]);
    const kept = d.module_list.filter((m) => isObj(m) && !exact.has(m.module_id)
      && !/cross_shop|qywx|wecom|health_habit|banner_ad|promo_card/i.test(String(m.module_id ?? "")));
    if (kept.length === d.module_list.length) return false;
    d.module_list = kept;
    return true;
  }],
  [/\/api\/(?:v1\/wmorder\/wmOrderDetailFeed|shop\/common\/feed)/i, (t, d) => {
    d.module_list = [];
    if ("module_header" in d) d.module_header = null;
    if (isObj(d.page)) { d.page.has_next_page = false; d.page.show = false; }
    return true;
  }],
  [/\/api\/crossShopPurchase\/detailPage/i, (t) => {
    t.data = null;
    clearArr(t, "adItemList"); clearArr(t, "adPositionList");
    return true;
  }],
  [/\/api\/v7\/poi\/order\/recommedproduct/i, (t) => { t.data = {}; return true; }],
  [/\/api\/v8\/order\/getuserorders/i, (t, d) => {
    let changed = false;
    if (Array.isArray(d.banners) && d.banners.length) { d.banners = []; changed = true; }
    if (isObj(d.market_toufang_data) && Object.keys(d.market_toufang_data).length) { d.market_toufang_data = {}; changed = true; }
    if (typeof d.ugc_pop_ups_info === "string") {
      const p = parseStr(d.ugc_pop_ups_info);
      if (p && p.is_pop_up) { p.is_pop_up = 0; d.ugc_pop_ups_info = JSON.stringify(p); changed = true; }
    }
    return changed;
  }],
  [/\/api\/v10\/user\/functions\/list/i, (t, d, env) => {
    if (isObj(d.wm_card)) { d.wm_card.show = false; d.wm_card.string_data = ""; }
    if ("food_safety_banner" in d) d.food_safety_banner = null;
    if (envBool(env, "hide_mine_favorite", false) && "my_favorite" in d) d.my_favorite = null;
    if (isObj(d.dsp_info)) clearPositions(d.dsp_info.positions);
    const hide = [
      [envBool(env, "hide_mine_assets", true), 1, "我的资产"],
      [envBool(env, "hide_mine_functions", false), 2, "我的功能"],
      [envBool(env, "hide_mine_services", false), 3, "我的服务"],
      [envBool(env, "hide_mine_recommend", true), 4, "更多推荐"],
      [envBool(env, "hide_mine_wallet", true), 5, "我的钱包"],
    ];
    if (Array.isArray(d.category_list)) {
      const kept = [];
      for (const cat of d.category_list) {
        if (!isObj(cat)) continue;
        if (hide.some(([on, code, title]) => on && (cat.code === code || cat.cat_title === title))) continue;
        if ("bubble" in cat) cat.bubble = null;
        if (Array.isArray(cat.fun_list)) {
          for (const f of cat.fun_list) {
            if (!isObj(f)) continue;
            delete f.func_tips;
            if (isObj(f.bubble)) { f.bubble.type = 0; f.bubble.description = ""; }
          }
        }
        kept.push(cat);
      }
      d.category_list = kept;
    }
    return true;
  }],
];
function feedsS(t, d) {
  let changed = false;
  if (isObj(d.json_data) && Array.isArray(d.json_data.marketing_window) && d.json_data.marketing_window.length) { d.json_data.marketing_window = []; changed = true; }
  if (Array.isArray(d.marketing_window) && d.marketing_window.length) { d.marketing_window = []; changed = true; }
  const sd = d.module_tabs?.string_data;
  if (typeof sd === "string") {
    const p = parseStr(sd);
    if (p && typeof p.blist_tab === "string") {
      const bt = parseStr(p.blist_tab);
      if (bt && isObj(bt.extend_info)) {
        for (const k of ["entrance_button_sub_text", "eta_entrance_sub_text", "sub_title", "regular_button_sub_title"]) bt.extend_info[k] = "";
        p.blist_tab = JSON.stringify(bt);
        d.module_tabs.string_data = JSON.stringify(p);
        changed = true;
      }
    }
  }
  if (Array.isArray(d.module_list)) {
    const kept = d.module_list.filter((m) => m === null || (isObj(m) && !isAdModule(m)));
    if (kept.length !== d.module_list.length) changed = true;
    d.module_list = kept;
  }
  return changed;
}
export default async function (ctx) {
  const url = ctx?.request?.url || "";
  if (!url) return undefined;
  let body = "";
  try { body = ctx.response ? await ctx.response.text() : ""; } catch { return undefined; }
  if (!body) return undefined;
  for (let i = 0; i < H.length; i++) {
    const [re, fn] = H[i];
    if (!re.test(url)) continue;
    if (i === 0 && !body.includes("shark_config")) return undefined;
    let t;
    try { t = JSON.parse(body); } catch { return undefined; }
    if (!isObj(t)) return undefined;
    const d = t.data;
    const needsData = ![0, 17, 25, 30, 33, 34].includes(i) && i !== 19;
    if (needsData && !isObj(d)) return undefined;
    let changed = false;
    try { changed = fn(t, d, ctx.env || {}, url); } catch { return undefined; }
    return changed ? { body: JSON.stringify(t) } : undefined;
  }
  return undefined;
}
