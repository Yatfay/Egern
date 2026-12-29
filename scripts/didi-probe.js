// 滴滴探针：同修复版逻辑 + notify 记录（上限20，模块变量计数）
let n = 0;
export default async (ctx) => {
  const on = (k) => { const v = ctx.env && ctx.env[k]; return v === undefined || v === '' || String(v).includes('{{') ? true : String(v) === 'true'; };
  const url = ctx.request.url;
  const ep = (url.match(/\/(homepage\/v1\/(?:core|other\/(?:fast|slow))|common\/v5\/usercenter\/layout|resapi\/activity\/mget)/) || [,'?'])[1];
  let raw = '';
  try { raw = await ctx.response.text(); } catch (e) { raw = ''; }
  let obj = null, parse = 'ok';
  try { obj = JSON.parse(raw); } catch { parse = 'FAIL'; }
  const before = raw.length;
  let result = '透传';
  if (obj && obj.data) {
    const data = obj.data;
    if (url.includes('/homepage/v1/core') && on('home_simplify')) {
      const nav = data.disorder_cards && data.disorder_cards.top_nav_list;
      if (nav && nav.data && Array.isArray(nav.data.top_nav_info)) nav.data.top_nav_info = nav.data.top_nav_info.filter(x => x.nav_id === 'chu_xing');
      if (Array.isArray(data.order_cards_list)) data.order_cards_list = data.order_cards_list.filter(k => ['inprogress_order_card','call_car_card_80','nav_list_card'].includes(k));
      const nl = data.order_cards && data.order_cards.nav_list_card;
      if (nl && Array.isArray(nl.data)) nl.data = nl.data.filter(x => ['dache_anycar','carmate','driverservice','yuancheng','pincheche'].includes(x.nav_id));
      result = '净化';
    } else if (url.includes('/homepage/v1/other/fast') && on('home_simplify')) {
      const dc = data.disorder_cards || {}, oc = data.order_cards || {};
      ['communicate_card','riding_code_card','scan_card'].forEach(k => delete dc[k]);
      ['marketing_card','super_banner_card','car_owner_widget_card','guess_card','welfare_card','rent_car_card','coupon_card','activity_card','banner_card'].forEach(k => { delete oc[k]; delete dc[k]; });
      result = '净化';
    } else if (url.includes('/homepage/v1/other/slow') && on('home_simplify')) {
      delete (data.order_cards || {})['new_loss_banner_card']; result = '净化';
    } else if (url.includes('/common/v5/usercenter/layout') && on('mine_simplify')) {
      const inst = data.instances || {};
      delete inst['center_marketing_card']; delete inst['center_member_card'];
      if (data.layout && Array.isArray(data.layout.order)) data.layout.order = data.layout.order.filter(x => !['center_member_card','center_marketing_card','enterprise-service-card_center'].includes(x));
      result = '净化(简)';
    } else if (url.includes('/resapi/activity/mget') && on('splash_blank')) {
      if (data.pas_start_page) data.pas_start_page = [];
      if (data.pas_notice_webview) data.pas_notice_webview = [];
      result = '净化';
    }
  }
  const out = result.startsWith('净化') ? JSON.stringify(obj) : null;
  if (n < 20 && ctx.notify) { n++; try { ctx.notify({ title: '滴滴探针 #' + n + ' ' + ep, body: 'env=' + JSON.stringify(ctx.env || {}) + ' 体长=' + before + ' 解析=' + parse + ' ' + result + (out ? ' ' + before + '->' + out.length : '') }); } catch {} }
  if (out) return { body: out };
};
