// uplive.php 的 JS 版（Cloudflare Workers / Node 18+ fetch handler）
// 路由與 PHP 版相同：?id=頻道ID、?action=list、?m3u8=...、?ts=...
const MAIN_SERVER = "http://skycn.dpdns.org/api.php";
const API_KEY = "123";
const CACHE_TIME = 300 * 1000;

// 記憶體快取（取代 PHP 版的 cache/ 檔案）
const cache = new Map();
function cacheGet(key) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.time < CACHE_TIME) return hit.value;
  cache.delete(key);
  return null;
}
function cacheSet(key, value) {
  cache.set(key, { value, time: Date.now() });
}

async function httpGet(url, headers = {}) {
  try {
    const res = await fetch(url, {
      headers,
      redirect: "follow",
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    return res;
  } catch {
    return null;
  }
}

async function getChannelList() {
  const cached = cacheGet("channels");
  if (cached) return cached;
  const res = await httpGet(`${MAIN_SERVER}?action=get_channels&api_key=${API_KEY}`);
  if (!res) return [];
  const data = await res.json().catch(() => null);
  if (!data?.success || !data?.data?.channels) return [];
  cacheSet("channels", data.data.channels);
  return data.data.channels;
}

async function getPlayInfo(id) {
  const cached = cacheGet("play_" + id);
  if (cached) return cached;
  const res = await httpGet(
    `${MAIN_SERVER}?action=get_play_info&id=${encodeURIComponent(id)}&api_key=${API_KEY}`
  );
  if (!res) return null;
  const data = await res.json().catch(() => null);
  if (!data?.success || !data?.data) return null;
  cacheSet("play_" + id, data.data);
  return data.data;
}

function tokenHeaders(url, tokenInfo, encoding) {
  return {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    fftoken: tokenInfo.fftoken,
    playtoken: tokenInfo.playtoken,
    Accept: "*/*",
    "Accept-Encoding": encoding,
  };
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const self = url.origin + url.pathname;
    const id = url.searchParams.get("id") || "";
    const m3u8 = url.searchParams.get("m3u8") || "";
    const ts = url.searchParams.get("ts") || "";
    const action = url.searchParams.get("action") || "";

    // TS 分段代理
    if (ts && !id && !m3u8 && !action) {
      const m3u8Url = cacheGet("ts_m3u8_" + ts) ||
        new URL("index.m3u8", ts).href;
      const tokenInfo = cacheGet("token_" + m3u8Url);
      if (!tokenInfo?.fftoken || !tokenInfo?.playtoken)
        return new Response("Token not found for TS", { status: 404 });
      const res = await httpGet(ts, tokenHeaders(ts, tokenInfo, "identity"));
      if (!res) return new Response("TS content not found", { status: 404 });
      return new Response(res.body, {
        headers: {
          "Content-Type": "video/mp2t",
          "Cache-Control": "max-age=60",
        },
      });
    }

    // M3U8 代理：改寫分段連結指向自己
    if (m3u8 && !id && !ts && !action) {
      const tokenInfo = cacheGet("token_" + m3u8);
      if (!tokenInfo?.fftoken || !tokenInfo?.playtoken)
        return new Response("Token not found", { status: 404 });
      const res = await httpGet(m3u8, tokenHeaders(m3u8, tokenInfo, "gzip"));
      if (!res) return new Response("Failed to load M3U8", { status: 500 });
      const text = await res.text();
      const base = new URL(".", m3u8).href;
      const lines = text.split("\n").map((line) => {
        const t = line.trim();
        if (!t || t.startsWith("#")) return line;
        const tsUrl = t.startsWith("http")
          ? t
          : t.startsWith("/")
            ? new URL(m3u8).origin + t
            : base + t.replace(/^\//, "");
        cacheSet("ts_m3u8_" + tsUrl, m3u8);
        return `${self}?ts=${encodeURIComponent(tsUrl)}`;
      });
      return new Response(lines.join("\n"), {
        headers: {
          "Content-Type": "application/vnd.apple.mpegurl",
          "Cache-Control": "no-cache, no-store, must-revalidate",
        },
      });
    }

    // 播放頻道：取播放資訊後轉址到 m3u8 代理
    if (id && !action) {
      const playInfo = await getPlayInfo(id);
      if (playInfo?.m3u8_url) {
        cacheSet("token_" + playInfo.m3u8_url, {
          fftoken: playInfo.fftoken || "",
          playtoken: playInfo.playtoken || "",
          channel_id: id,
        });
        return Response.redirect(
          `${self}?m3u8=${encodeURIComponent(playInfo.m3u8_url)}`,
          302
        );
      }
      return new Response(`无法获取播放信息，频道ID: ${id}`, { status: 404 });
    }

    // 頻道列表
    if (action === "list") {
      const channels = await getChannelList();
      if (!channels.length)
        return new Response("#EXTM3U\n# 错误：无法获取频道列表\n", {
          headers: { "Content-Type": "text/plain; charset=utf-8" },
        });
      if (url.searchParams.get("format") === "json" ||
          (request.headers.get("accept") || "").includes("application/json"))
        return Response.json({ success: true, data: channels });
      let out = "#EXTM3U\n";
      for (const ch of channels) {
        out += `#EXTINF:-1 tvg-id="${ch.id}" tvg-name="${ch.title}"`;
        if (ch.logo) out += ` tvg-logo="${ch.logo}"`;
        if (ch.group) out += ` group-title="${ch.group}"`;
        if (ch.desc) out += ` tvg-desc="${ch.desc}"`;
        out += `,${ch.title}\n${self}?id=${ch.id}\n`;
      }
      return new Response(out, {
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }

    // 首頁
    const channels = await getChannelList();
    let body = `直播代理服务器\n========================\n\n使用方式:\n1. 播放频道: ${self}?id=频道ID\n2. 频道列表: ${self}?action=list\n3. JSON格式: ${self}?action=list&format=json\n\n`;
    body += channels.length
      ? `可用频道 (${channels.length}个):\n` +
        channels.map((c) => `  - ${c.title} (ID: ${c.id})`).join("\n")
      : "警告: 无法加载频道列表，请检查A服务器连接。";
    return new Response(body, {
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  },
};
