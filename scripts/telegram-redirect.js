// Telegram 跳转 (Egern http_request 脚本)
// 来源借鉴: IBL3ND/module Telegram.yaml + TgRedirect.js (author panda𝕏) 的 样板参数 客户端选择与 scheme 映射;
// 改进: 保留 ?start= 等查询参数透传 resolve, 特殊路径 (proxy/auth/login 等) 放行而非误跳 resolve, 新增 Reza (reza://, 源码 RegramDev/Regram-ios 注册 reza/regram/rg)。
// Loon 对照: Loon [Argument] select 单选 + $argument 读取; Egern 对应样板参数「Telegram客户端」填写框，经 scripting env 注入 ctx.env.CLIENT。

const SCHEME = {
  Telegram: "tg",
  Swiftgram: "sg",
  Turrit: "turrit",
  Reza: "reza",
  Regram: "regram",
  Nagram: "na",
  iMe: "ime",
  Nicegram: "ng",
  Lingogram: "lingo",
};

// 放行不跳转的特殊首段路径 (邀请/贴纸/分享单独处理, 其余原样打开);
// pass_invite 开关(默认 false)开启时这些路径也跳转: 通用 scheme://首段/余段?查询 转换, 客户端是否接住因客户端而异
const PASS = new Set([
  "addemoji", "addlist", "addstyle", "addtheme", "auction", "auth",
  "boost", "call", "confirmphone", "contact", "giftcode", "invoice",
  "login", "proxy", "setlanguage", "socks", "c",
]);

function qval(qs, key) {
  if (!qs) return "";
  const re = new RegExp("(?:^|&)" + key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "=([^&]*)");
  const m = qs.match(re);
  if (!m) return "";
  try { return decodeURIComponent(m[1].replace(/\+/g, "%20")); } catch (e) { return m[1]; }
}

function deeplink(s, path, qs, passInvite) {
  const p = path.split("/").filter(Boolean);
  if (!p[0]) return "";
  const head = p[0].toLowerCase();

  if (p[0][0] === "+") return `${s}://join?invite=${encodeURIComponent(p[0].slice(1))}`;
  if (head === "joinchat" && p[1]) return `${s}://join?invite=${encodeURIComponent(p[1])}`;
  if (head === "addstickers" && p[1]) return `${s}://addstickers?set=${encodeURIComponent(p[1])}`;
  if (head === "share" && p[1] === "url") {
    return `${s}://msg_url?url=${encodeURIComponent(qval(qs, "url"))}&text=${encodeURIComponent(qval(qs, "text"))}`;
  }
  if (PASS.has(head)) {
    if (!passInvite) return "";
    return `${s}://${head}` + (p.length > 1 ? "/" + p.slice(1).map(encodeURIComponent).join("/") : "") + (qs ? `?${qs}` : "");
  }
  if (head === "share" || head === "joinchat" || head === "addstickers") return "";

  // 公开用户名校验 (与单客户端模块正则一致)
  if (!/^[A-Za-z][A-Za-z0-9_]{2,30}[A-Za-z0-9]$/.test(p[0])) return "";

  if (p[1] && /^\d+$/.test(p[1])) {
    return `${s}://resolve?domain=${encodeURIComponent(p[0])}&post=${encodeURIComponent(p[1])}` + (qs ? `&${qs}` : "");
  }
  if (p[1]) return ""; // 未知子路径放行
  return `${s}://resolve?domain=${encodeURIComponent(p[0])}` + (qs ? `&${qs}` : "");
}

export default async function (ctx) {
  const url = ctx.request.url;
  const m = url.match(/^https?:\/\/(?:t\.me|telegram\.me)\/(.+)$/i);
  if (!m) return;

  const client = ((ctx.env && ctx.env.CLIENT) || "Telegram").trim();
  if (client === "Telegram") return; // 官方客户端原样打开 (同上游)
  const scheme = SCHEME[client];
  if (!scheme) return;

  let tail = m[1];
  if (tail.startsWith("s/")) tail = tail.slice(2);
  const qi = tail.indexOf("?");
  const path = qi < 0 ? tail : tail.slice(0, qi);
  const qs = qi < 0 ? "" : tail.slice(qi + 1);

  const passInvite = ctx.env && (ctx.env.pass_invite === true || String(ctx.env.pass_invite) === "true");
  const loc = deeplink(scheme, path, qs, passInvite);
  if (!loc) return;

  return ctx.respond({
    status: 302,
    headers: { Location: loc, "Cache-Control": "no-store, no-cache" },
    body: "",
  });
}
