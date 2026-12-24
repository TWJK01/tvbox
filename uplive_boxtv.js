// uplive 影視/TVBox JS 蜘蛛版：不需伺服器，直接在 App 內跑
// 原理：頻道列表與播放資訊向主伺服器 API 取得，
// 播放時把 m3u8 直連 + fftoken/playtoken 標頭交給播放器，
// 不再需要 PHP/JS 伺服器轉發 TS 分段。
const MAIN_SERVER = "https://skycn.dpdns.org/api.php";
const API_KEY = "123";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36";

let channelsCache = null;
let cacheTime = 0;

async function httpGet(url) {
  try {
    const res = await req(url, { headers: { "User-Agent": UA } });
    if (!res) return "";
    if (typeof res === "string") return res;
    return res.content || res.body || res.data || "";
  } catch (e) {
    return "";
  }
}

async function getChannels() {
  if (channelsCache && Date.now() - cacheTime < 300000) return channelsCache;
  const text = await httpGet(
    `${MAIN_SERVER}?action=get_channels&api_key=${API_KEY}`
  );
  try {
    const data = JSON.parse(text);
    if (data.success && data.data && data.data.channels) {
      channelsCache = data.data.channels;
      cacheTime = Date.now();
      return channelsCache;
    }
  } catch (e) {}
  return channelsCache || [];
}

function toVod(ch) {
  return {
    vod_id: String(ch.id),
    vod_name: ch.title,
    vod_pic: ch.logo || "",
    vod_remarks: ch.group || "",
  };
}

async function init(cfg) {}

async function home(filter) {
  const channels = await getChannels();
  const groups = [];
  for (const ch of channels) {
    const g = ch.group || "其他";
    if (!groups.includes(g)) groups.push(g);
  }
  // 台灣頻道排前面
  groups.sort((a, b) =>
    a === "台灣頻道" ? -1 : b === "台灣頻道" ? 1 : 0
  );
  return JSON.stringify({
    class: groups.map((g) => ({ type_id: g, type_name: g })),
    filters: {},
  });
}

async function homeVod() {
  const channels = await getChannels();
  const tw = channels.filter((c) => c.group === "台灣頻道");
  return JSON.stringify({ list: (tw.length ? tw : channels).slice(0, 60).map(toVod) });
}

async function category(tid, pg, filter, extend) {
  const channels = await getChannels();
  const list = channels.filter((c) => (c.group || "其他") === tid);
  return JSON.stringify({
    page: 1,
    pagecount: 1,
    limit: list.length,
    total: list.length,
    list: list.map(toVod),
  });
}

async function detail(id) {
  const channels = await getChannels();
  const ch = channels.find((c) => String(c.id) === String(id));
  return JSON.stringify({
    list: [
      {
        vod_id: String(id),
        vod_name: ch ? ch.title : String(id),
        vod_pic: ch ? ch.logo || "" : "",
        vod_remarks: ch ? ch.group || "" : "",
        vod_content: ch ? ch.desc || "" : "",
        vod_play_from: "直播",
        vod_play_url: `直播$${id}`,
      },
    ],
  });
}

async function play(flag, id, flags) {
  const text = await httpGet(
    `${MAIN_SERVER}?action=get_play_info&id=${encodeURIComponent(id)}&api_key=${API_KEY}`
  );
  try {
    const data = JSON.parse(text);
    if (data.success && data.data && data.data.m3u8_url) {
      const info = data.data;
      return JSON.stringify({
        parse: 0,
        url: info.m3u8_url,
        header: {
          "User-Agent": UA,
          fftoken: info.fftoken || "",
          playtoken: info.playtoken || "",
        },
      });
    }
  } catch (e) {}
  return JSON.stringify({ parse: 0, url: "" });
}

async function search(wd, quick, pg) {
  const channels = await getChannels();
  const kw = String(wd || "").toLowerCase();
  const list = channels.filter((c) =>
    String(c.title).toLowerCase().includes(kw)
  );
  return JSON.stringify({ list: list.slice(0, 100).map(toVod) });
}

function __jsEvalReturn() {
  return { init, home, homeVod, category, detail, play, search };
}
