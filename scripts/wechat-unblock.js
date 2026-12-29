// 解除微信链接限制（Egern 原生脚本）
// 行为规格来源：zZPiglet/Task 上游 UnblockURLinWeChat.js（作者 zZPiglet），
// 逻辑为自有代码重写，读 ctx.env 开关。上游 $argument 解析 forceRedirect 的
// "ture" 拼写 bug 不继承，env 值 "true" 即开启。
const CACHE_PREFIX = "https://web.archive.org/web/20991231999999/";
const ALIPAY_SCHEME = "alipays://platformapi/startapp?appId=20000067&url=";

function envBool(env, key) {
  const v = env ? env[key] : undefined;
  return v === true || String(v).trim().toLowerCase() === "true";
}

// 自写 HTML 实体解码（替代上游 he.decode）：命名实体取链接场景常见集 + 数字实体
const NAMED = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  copy: "©", reg: "®", trade: "™", hellip: "…", mdash: "—", ndash: "–",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", laquo: "«", raquo: "»",
  middot: "·", deg: "°", plusmn: "±", times: "×", divide: "÷", cent: "¢",
  pound: "£", yen: "¥", euro: "€", sect: "§", para: "¶", bull: "•",
  dagger: "†", permil: "‰", prime: "′", Prime: "″", larr: "←", uarr: "↑",
  rarr: "→", darr: "↓", harr: "↔", minus: "−", lowbar: "_", sol: "/",
  bsol: "\\", colon: ":", semi: ";", comma: ",", period: ".", quest: "?",
  excl: "!", num: "#", dollar: "$", percnt: "%", lpar: "(", rpar: ")",
  ast: "*", plus: "+", equals: "=", at: "@", lsqb: "[", rsqb: "]",
  lcub: "{", rcub: "}", verbar: "|", Hat: "^", grave: "`", tilde: "~",
};
function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]+);?/g, (m, e) => {
    if (e[0] === "#") {
      const cp = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    return Object.prototype.hasOwnProperty.call(NAMED, e) ? NAMED[e] : m;
  });
}

function b64decodeUtf8(s) {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder("utf-8").decode(bytes);
}

function notify(ctx, subtitle, content, openUrl) {
  ctx.notify({
    title: "解除微信链接限制",
    subtitle,
    body: content,
    action: { type: "openUrl", url: openUrl },
  });
}

export default async function (ctx) {
  const useCache = envBool(ctx.env, "useCache");
  const forceRedirect = envBool(ctx.env, "forceRedirect");
  const wechatExportKey = (ctx.env && ctx.env.wechatExportKey) || "";

  let body;
  try {
    body = await ctx.response.text();
  } catch {
    return;
  }
  let cgiData;
  try {
    const m = /var cgiData = ([\s\S]*);\s*<\/script>/.exec(body);
    cgiData = JSON.parse(m[1].replace(/\\/g, ""));
  } catch {
    return; // 解析失败透传（上游此处直接抛错，行为等价于不改响应）
  }

  if (cgiData.type === "gray" || cgiData.type === "newgray" || cgiData.type === "empty") {
    let trueURL = decodeEntities(
      `${Object.prototype.hasOwnProperty.call(cgiData, "url") ? cgiData.url : /http(.*)/.exec(cgiData.desc)[0]}`
    );
    trueURL = trueURL.indexOf("http") == 0 ? trueURL : "http://" + trueURL;
    if (/qr\.alipay/.test(trueURL)) {
      notify(ctx, "点击跳转到支付宝打开", trueURL, ALIPAY_SCHEME + encodeURIComponent(trueURL));
      return;
    }
    if (trueURL.includes("https://spotify.link")) {
      const pattern = /\$full_url=([^&]+)/;
      trueURL = decodeURIComponent(trueURL).match(pattern)[1];
    }
    notify(ctx, "点击跳转到浏览器打开", trueURL, trueURL);
    if (forceRedirect) {
      return { status: 302, headers: { Location: trueURL }, body: "" };
    }
    return;
  }

  if (cgiData.type === "block") {
    let url = cgiData.btns[0].url.replace("newreadtemplate", "redirecthelpcgi");
    if (!/exportkey=(.+)/.test(url)) {
      if (wechatExportKey) {
        url += wechatExportKey;
      } else {
        return;
      }
    }
    let obj;
    try {
      const resp = await ctx.http.get(url);
      obj = await resp.json();
    } catch {
      return;
    }
    if (!Object.prototype.hasOwnProperty.call(obj, "btns")) return;
    let trueURL = decodeURIComponent(/url=(.*)/.exec(obj.btns[0].url)[1]).replace(/&block_?type(.*)/, "");
    trueURL = trueURL.includes(".") ? trueURL : b64decodeUtf8(trueURL);
    trueURL = trueURL.indexOf("http") == 0 ? trueURL : "http://" + trueURL;
    if (trueURL.includes("web.archive.org/web")) return;
    notify(ctx, "点击跳转到浏览器打开", trueURL, trueURL);
    if (useCache) {
      return { status: 302, headers: { Location: CACHE_PREFIX + trueURL }, body: "" };
    }
    return;
  }

  return; // 其他 type 透传
}
