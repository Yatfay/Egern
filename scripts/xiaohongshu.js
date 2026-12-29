// 小红书去水印（Egern 原生脚本）
// 来源：fmz200/wool_scripts Scripts/xiaohongshu/xiaohongshu.js（2026-06-05）
//       与 zirawell/R-Store Res/Scripts/AntiAd/xiaohongshu.js v2.0（2026-10-16），
//       按 Egern ctx API 重写（Loon/QX 的 $persistentStore → ctx.storage）。
// 只保留水印相关逻辑：
//   · 信息流里的 media_save_config 三开关（disable_save=false /
//     disable_watermark=true / disable_weibo_cover=true），保存与分享时去水印
//   · 实况照片 / 视频 / 评论视频的无水印地址跨请求缓存，保存时替换下载地址
// 已剔除（不属于去水印）：画质增强 imageEnhance（2160px）、下载按钮补全与
// function_switch 解锁、评论区 red_id 改写与 comment_type 修正、调试日志。
// env 真开关（模块 compat 样板参数经 scripting env 注入 ctx.env，默认 true 与原行为一致）：save_flags 保存去水印三开关 /
//   live_cache 实况缓存替换 / video_cache 视频与评论缓存替换。画质增强与下载按钮补全未补回（见下）。
// 解析或存储失败时原样透传；唯一的例外是 live_photo/save 在服务端未返回
// datas 时，用已缓存的无水印地址构造成功响应（两来源一致）。

const KEY_FEED_LIVE = 'xhs.feed.live';            // 图片流首条笔记的 images_list
const KEY_VIDEO_FEED = 'xhs.videofeed.urls';      // [{id, url}]
const KEY_COMMENTS_LIVE = 'xhs.comments.live';    // {noteId, livePhotos: [{videId, videoUrl}]}
const KEY_COMMENTS_VIDEOS = 'xhs.comments.videos'; // {noteId, videos: [{videId, videoUrl}]}

// 从流列表选最佳流：优先 H265，降级 H264；同编码内按分辨率面积再按码率（fmz200）
function selectBestStream(h265List, h264List) {
  const sortStream = (a, b) => {
    const resA = (a.width || 0) * (a.height || 0);
    const resB = (b.width || 0) * (b.height || 0);
    if (resB !== resA) return resB - resA;
    return (b.avg_bitrate || 0) - (a.avg_bitrate || 0);
  };
  const selectFromList = (list) => {
    if (!Array.isArray(list) || list.length === 0) return null;
    const sorted = list.filter((v) => !!v.master_url).sort(sortStream);
    return sorted.length > 0 ? sorted[0] : null;
  };
  return selectFromList(h265List) || selectFromList(h264List);
}

// 信息流条目的保存三开关；返回是否改动过
function setSaveFlags(item) {
  if (item && typeof item === 'object') {
    const cfg = item.media_save_config;
    if (cfg && typeof cfg === 'object') {
      cfg.disable_save = false;
      cfg.disable_watermark = true;
      cfg.disable_weibo_cover = true;
      return true;
    }
  }
  return false;
}

// 按 file_id 把无水印地址写回待保存列表（fmz200 replaceUrlContent）
function replaceUrlContent(collectionA, collectionB) {
  const videoBaseRegex = /(.*\.(mp4|mov|webm|m3u8|ts|avi|mkv|flv))/i;
  collectionA.forEach((itemA) => {
    const itemB = collectionB.find((b) => b.file_id === itemA.file_id);
    if (itemB) {
      if (itemA.url !== '') {
        const match = itemB.url.match(videoBaseRegex);
        itemA.url = match ? match[1] : itemB.url;
      } else {
        itemA.url = itemB.url;
      }
    }
  });
}

function dedupeById(list, key) {
  const seen = new Set();
  return list.filter((item) => {
    if (seen.has(item[key])) return false;
    seen.add(item[key]);
    return true;
  });
}

// 评论缓存按 noteId 合并：同笔记增量去重，换笔记直接替换（fmz200）
function storeMerged(ctx, key, noteId, items, listField) {
  let cached = null;
  try { cached = ctx.storage.getJSON(key); } catch (e) { /* 读不到就当没有 */ }
  let next;
  if (cached && cached.noteId === noteId && Array.isArray(cached[listField])) {
    next = { noteId, [listField]: dedupeById(cached[listField].concat(items), 'videId') };
  } else {
    next = { noteId, [listField]: items };
  }
  try { ctx.storage.setJSON(key, next); } catch (e) { /* 写失败不影响正文 */ }
}

export default async function (ctx) {
  const url = ctx.request.url || '';
  const envOn = (k) => { const v = ctx.env && ctx.env[k]; return v !== false && v !== 'false'; };
  const SAVE_FLAGS = envOn('save_flags');
  const LIVE_CACHE = envOn('live_cache');
  const VIDEO_CACHE = envOn('video_cache');
  let obj;
  try { obj = await ctx.response.json(); } catch (e) { return; }
  if (!obj || typeof obj !== 'object') return;

  // ---- 图片流：设保存三开关，存首条笔记 images_list（供 live_photo/save 替换）----
  if (url.includes('/note/imagefeed') || url.includes('/note/feed')) {
    const list = obj?.data?.[0]?.note_list;
    if (Array.isArray(list)) {
      let changed = false;
      if (SAVE_FLAGS) for (const item of list) if (setSaveFlags(item)) changed = true;
      const first = list[0];
      if (LIVE_CACHE && Array.isArray(first?.images_list)) {
        try { ctx.storage.set(KEY_FEED_LIVE, JSON.stringify(first.images_list)); } catch (e) { /* 写失败不影响正文 */ }
      }
      if (changed) return { body: JSON.stringify(obj) };
    }
    return;
  }

  // ---- 视频流：设保存三开关；v4 另存最佳流地址（供 video/save 替换）----
  if (url.includes('/note/videofeed')) {
    const list = obj?.data;
    if (Array.isArray(list)) {
      let changed = false;
      if (SAVE_FLAGS) for (const item of list) if (setSaveFlags(item)) changed = true;
      if (VIDEO_CACHE && url.includes('/v4/')) {
        const videoData = [];
        for (const item of list) {
          const stream = selectBestStream(
            item?.video_info_v2?.media?.stream?.h265,
            item?.video_info_v2?.media?.stream?.h264,
          );
          if (item?.id && stream?.master_url) {
            videoData.push({ id: item.id, url: stream.master_url });
          }
        }
        if (videoData.length > 0) {
          try { ctx.storage.set(KEY_VIDEO_FEED, JSON.stringify(videoData)); } catch (e) { /* 写失败不影响正文 */ }
        }
      }
      if (changed) return { body: JSON.stringify(obj) };
    }
    return;
  }

  // ---- 实况照片保存：按 file_id 换无水印地址 ----
  if (url.includes('/note/live_photo/save')) {
    if (!LIVE_CACHE) return;
    let stored = null;
    try { stored = JSON.parse(ctx.storage.get(KEY_FEED_LIVE) || 'null'); } catch (e) { /* 读不到就透传 */ }
    if (!Array.isArray(stored)) return;
    const newDatas = [];
    for (const images of stored) {
      if (images.live_photo_file_id && images.live_photo?.media) {
        const stream = selectBestStream(
          images.live_photo.media.stream?.h265,
          images.live_photo.media.stream?.h264,
        );
        if (stream?.master_url) {
          newDatas.push({
            file_id: images.live_photo_file_id,
            video_id: images.live_photo.media.video_id,
            url: stream.master_url,
          });
        }
      }
    }
    if (newDatas.length === 0) return;
    if (Array.isArray(obj.data?.datas) && obj.data.datas.length > 0) {
      replaceUrlContent(obj.data.datas, newDatas);
      return { body: JSON.stringify(obj) };
    }
    // 服务端未返回 datas：用已缓存的无水印地址构造成功响应（两来源一致）
    return { body: JSON.stringify({ code: 0, success: true, msg: '', data: { datas: newDatas } }) };
  }

  // ---- 视频保存：按 note_id 换无水印下载地址，并解除下载限制 ----
  if (url.includes('/note/video/save')) {
    if (!VIDEO_CACHE) return;
    let videoFeed = null;
    try { videoFeed = JSON.parse(ctx.storage.get(KEY_VIDEO_FEED) || 'null'); } catch (e) { /* 读不到就只处理 disable */ }
    let changed = false;
    if (Array.isArray(videoFeed) && obj.data?.note_id) {
      for (const item of videoFeed) {
        if (item.id === obj.data.note_id && item.url) {
          obj.data.download_url = item.url;
          changed = true;
          break;
        }
      }
    }
    if (obj.data?.disable) {
      delete obj.data.disable;
      delete obj.data.msg;
      obj.data.status = 2;
      changed = true;
    }
    if (changed) return { body: JSON.stringify(obj) };
    return;
  }

  // ---- 评论区：只提取实况照片与评论视频的无水印地址并缓存，不改动正文 ----
  // （red_id 改写与 comment_type 修正已剔除，不属于去水印）
  if (url.includes('/note/comment/list') || url.includes('/note/comment/sub_comments')) {
    const comments = obj?.data?.comments;
    if (Array.isArray(comments) && comments.length > 0) {
      const noteId = comments[0].note_id || '';
      const livePhotos = [];
      const commentVideos = [];
      const collect = (comment) => {
        if (Array.isArray(comment?.pictures)) {
          for (const picture of comment.pictures) {
            if (picture?.video_id && picture.video_info) {
              try {
                const info = JSON.parse(picture.video_info);
                const best = selectBestStream(info?.stream?.h265, info?.stream?.h264);
                if (best?.master_url) livePhotos.push({ videId: picture.video_id, videoUrl: best.master_url });
              } catch (e) { /* 单条解析失败跳过 */ }
            }
          }
        }
        if (Array.isArray(comment?.videos)) {
          for (const video of comment.videos) {
            if (video?.video_id && video.video_info) {
              try {
                const info = JSON.parse(video.video_info);
                const best = selectBestStream(info?.stream?.h265, info?.stream?.h264);
                if (best?.master_url) commentVideos.push({ videId: video.video_id, videoUrl: best.master_url });
              } catch (e) { /* 单条解析失败跳过 */ }
            }
          }
        }
      };
      for (const comment of comments) {
        collect(comment);
        if (Array.isArray(comment?.sub_comments)) {
          for (const sub of comment.sub_comments) collect(sub);
        }
      }
      if (LIVE_CACHE && livePhotos.length > 0) storeMerged(ctx, KEY_COMMENTS_LIVE, noteId, livePhotos, 'livePhotos');
      if (VIDEO_CACHE && commentVideos.length > 0) storeMerged(ctx, KEY_COMMENTS_VIDEOS, noteId, commentVideos, 'videos');
    }
    return;
  }

  // ---- 评论视频下载：按 video_id 换无水印地址（先查实况缓存，再查评论视频缓存）----
  if (url.includes('/interaction/comment/video/download')) {
    const videoId = obj?.data?.video?.video_id;
    if (!videoId) return;
    const cacheKeys = [];
    if (LIVE_CACHE) cacheKeys.push(KEY_COMMENTS_LIVE);
    if (VIDEO_CACHE) cacheKeys.push(KEY_COMMENTS_VIDEOS);
    for (const key of cacheKeys) {
      let cached = null;
      try { cached = ctx.storage.getJSON(key); } catch (e) { /* 读不到就查下一个 */ }
      const list = cached?.livePhotos || cached?.videos;
      if (Array.isArray(list)) {
        const hit = list.find((item) => item.videId === videoId);
        if (hit?.videoUrl) {
          obj.data.video.video_url = hit.videoUrl;
          return { body: JSON.stringify(obj) };
        }
      }
    }
    return;
  }
}
