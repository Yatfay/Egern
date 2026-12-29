// 探针：验证 Egern 原生运行时读主接口 body 是否超时（临时）
export default async function (ctx) {
  const body = await ctx.response.text();
  console.log("[waimai-probe] len=" + body.length + " env=" + JSON.stringify(ctx.env || {}));
  return undefined;
}
