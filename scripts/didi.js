// 滴滴精简原生脚本（行为对齐 yisaings/surge didi-ad.js，自有重写读 ctx.env）
// 开关：home_simplify / mine_simplify / splash_blank，默认 true
export default async (ctx) => {
  const on = (k) => { const v = ctx.env && ctx.env[k]; return v === undefined || v === '' || String(v).includes('{{') ? true : String(v) === 'true'; };
  const url = ctx.request.url;
  let obj;
  try { obj = JSON.parse(await ctx.response.text()); } catch { return; }
  if (!obj || !obj.data) return;
  const data = obj.data;
  if (url.includes('/homepage/v1/core')) {
    if (!on('home_simplify')) return;
    const nav = data.disorder_cards && data.disorder_cards.top_nav_list;
    if (nav && nav.data && Array.isArray(nav.data.top_nav_info))
      nav.data.top_nav_info = nav.data.top_nav_info.filter(n => n.nav_id === 'chu_xing');
    if (Array.isArray(data.order_cards_list))
      data.order_cards_list = data.order_cards_list.filter(k => ['inprogress_order_card','call_car_card_80','nav_list_card'].includes(k));
    const navList = data.order_cards && data.order_cards.nav_list_card;
    if (navList && Array.isArray(navList.data)) {
      const keep = ['dache_anycar','carmate','driverservice','yuancheng','pincheche'];
      navList.data = navList.data.filter(n => keep.includes(n.nav_id));
    }
  } else if (url.includes('/homepage/v1/other/fast')) {
    if (!on('home_simplify')) return;
    const dc = data.disorder_cards || {}, oc = data.order_cards || {};
    ['communicate_card','riding_code_card','scan_card'].forEach(k => delete dc[k]);
    ['marketing_card','super_banner_card','car_owner_widget_card','guess_card','welfare_card','rent_car_card','coupon_card','activity_card','banner_card']
      .forEach(k => { delete oc[k]; delete dc[k]; });
  } else if (url.includes('/homepage/v1/other/slow')) {
    if (!on('home_simplify')) return;
    delete (data.order_cards || {})['new_loss_banner_card'];
  } else if (url.includes('/common/v5/usercenter/layout')) {
    if (!on('mine_simplify')) return;
    const inst = data.instances || {};
    delete inst['center_marketing_card'];
    delete inst['center_member_card'];
    if (data.layout && Array.isArray(data.layout.order)) {
      const drop = ['center_member_card','center_marketing_card','enterprise-service-card_center'];
      data.layout.order = data.layout.order.filter(x => !drop.includes(x));
    }
    const tool = inst['center_tool_card'];
    if (tool && Array.isArray(tool.data)) {
      const keep = ['shoucangjia','didizhifu','ditufankui'];
      tool.data.forEach(g => { if (Array.isArray(g.data)) g.data = g.data.filter(it => keep.includes((it.content_data || {}).nav_id)); });
    }
    const wallet = inst['center_wallet_finance_card'];
    if (wallet && wallet.data && Array.isArray(wallet.data.view_info))
      wallet.data.view_info = wallet.data.view_info.filter(v => v.title === '优惠卡券' || v.title === '账单月结');
    const widgets = inst['center_widget_list'];
    if (widgets && Array.isArray(widgets.data))
      widgets.data.forEach(g => { if (Array.isArray(g.data)) g.data = g.data.filter(it => ((it.content_data || {}).link || '').includes('safety_shield')); });
  } else if (url.includes('/resapi/activity/mget')) {
    if (!on('splash_blank')) return;
    if (data.pas_start_page) data.pas_start_page = [];
    if (data.pas_notice_webview) data.pas_notice_webview = [];
  } else return;
  return { body: JSON.stringify(obj) };
};
