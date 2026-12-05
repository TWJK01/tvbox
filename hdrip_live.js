// ============================================================
// hd.rip 影視殼直播爬蟲 (hdrip_live.js v1) — type 3 live
// ------------------------------------------------------------
// 特色:
//   1. 免伺服器、免 PHP、免 Tunnel:頻道表內建 222 台,
//      播放清單由 proxy() 現場抓、現改寫,手機/電視盒直接用
//   2. 自動處理 hd.rip 的兩道關卡:
//      a) API 需要 hdrip_s session cookie(先訪首頁取得)
//      b) playlist.m3u8 會擋播放器 UA → 由 js proxy 用瀏覽器 UA 代抓;
//         .ts 分段不擋 UA → 播放器直連上游,不經任何伺服器
//   3. 串流位址記憶體快取(依 sig_ttl-60 秒),換台/重新整理不重複打 API
//   4. WiFi / 4G 通用(播放清單只有幾百 bytes,走 js proxy 毫無負擔)
//
// live.json 區塊(加進 lives 陣列):
//   {
//     "name": "🛰hd.rip(js)",
//     "type": 3,
//     "api": "./js/hdrip_live.js",
//     "ext": {},
//     "epg": "https://epg.112114.xyz/?ch={name}&date={date}"
//   }
//
// ext 可覆蓋:
//   ua    → 抓 API/清單用的瀏覽器 UA(預設 Chrome 120)
//   list  → 自訂 txt 清單 URL(格式: 分組,#genre# / 名稱,網址)
//   group → 內建清單的分組名(預設 🛰hd.rip)
//   ttl   → 串流位址快取上限秒數(預設 3540)
//
// 播放網址格式: proxy://hdrip/<頻道id>/index.m3u8
//   (js2Proxy 可用時改用殼的 js2 位址;proxy() 兩種都吃)
// ============================================================

const CFG = {
    base: 'https://hd.rip',
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    list: '',
    group: '🌍hd.rip',
    ttl: 3540
}

let siteKey = ''
let siteType = '3'
let cookie = ''
let cookieAt = 0
let cookieFetching = null
const urlCache = {}                       // id -> { url, exp }

// ---- 內建頻道表 [id, 名稱](2026-11-21 取自 hd.rip 官網,222 台)----
const CH = [
    [2, "ABC News"],
    [3, "Love Nature"],
    [4, "动物星球 AnimalPlanet"],
    [6, "亚洲旅游台"],
    [7, "Astro Awani"],
    [8, "AXN台湾"],
    [9, "探索频道 DMAX"],
    [10, "Indonesia Vision+"],
    [12, "八大戏剧"],
    [14, "八大第一"],
    [18, "BBC Earth"],
    [20, "BBC News"],
    [23, "Bloomberg"],
    [24, "博斯高球1"],
    [26, "博斯运动1"],
    [27, "博斯运动2"],
    [31, "中视新闻"],
    [32, "龙祥时代电影台"],
    [36, "天映频道"],
    [37, "天映经典"],
    [38, "Singapore Channel 5"],
    [39, "Singapore Channel 8"],
    [40, "Singapore Channel U"],
    [42, "罪案侦辑 Crime Investigation"],
    [43, "CINEMAX 电影台"],
    [44, "CNA"],
    [45, "CNBC"],
    [46, "CNN"],
    [48, "中天娱乐"],
    [49, "中天新闻"],
    [50, "中天綜合台"],
    [52, "公视"],
    [53, "大爱1"],
    [54, "Discovery频道"],
    [55, "探索频道 DMAX"],
    [56, "Discovery科学"],
    [58, "探索频道亚洲"],
    [60, "爱尔达综合"],
    [61, "爱尔达体育2台"],
    [62, "爱尔达体育1台"],
    [64, "东森财经"],
    [65, "东森戏剧"],
    [66, "东森电影"],
    [67, "东森新闻"],
    [69, "东森洋片"],
    [71, "EYETV旅游"],
    [72, "EYETV戲劇"],
    [73, "时尚台FTV"],
    [74, "非凡新闻"],
    [78, "民视"],
    [79, "民视新闻"],
    [81, "HBO 家庭"],
    [82, "DAZN 1"],
    [84, "HBO"],
    [85, "HBO 强档巨献"],
    [86, "HBO 原创"],
    [87, "凤凰卫视香港台"],
    [89, "Astro 欢喜台"],
    [90, "无线新闻台"],
    [91, "无线 TVB Plus"],
    [92, "无线翡翠台 (台湾)"],
    [94, "靖天卡通台"],
    [96, "TVBS精采台"],
    [98, "龙华偶像"],
    [103, "龙祥时代电影台"],
    [104, "美亚电影台"],
    [105, "CN卡通频道"],
    [106, "Indonesia Music TV"],
    [108, "爱尔达体育4台"],
    [109, "年代新闻台"],
    [110, "无线明珠台"],
    [111, "凤凰卫视资讯台"],
    [112, "凤凰卫视中文台"],
    [113, "Astro QJ"],
    [114, "RTHK31"],
    [115, "RTHK32"],
    [116, "三立都会台"],
    [117, "三立台湾台"],
    [119, "三立综合"],
    [122, "SkySports Cricket"],
    [123, "TLC"],
    [124, "TLC"],
    [125, "台视"],
    [126, "台视新闻"],
    [127, "Malaysia TV8"],
    [129, "TVBS"],
    [131, "TVBS欢乐台"],
    [133, "Singapore Vasantham"],
    [134, "纬来日本"],
    [135, "纬来电影"],
    [136, "纬来体育"],
    [137, "Viu TV"],
    [139, "Viu 6"],
    [141, "无线翡翠台 (香港)"],
    [147, "东森幼幼台"],
    [148, "中视"],
    [149, "中视"],
    [150, "中视新闻"],
    [155, "阿里郎 Arirang"],
    [158, "八大综合"],
    [161, "BBC Lifestyle"],
    [164, "博斯高球2"],
    [165, "博斯网球"],
    [169, "CBS News"],
    [172, "中天亚洲"],
    [173, "华视CTS"],
    [178, "东森综合"],
    [181, "France 24"],
    [182, "民视台湾台"],
    [183, "GOODTVCH02真理台"],
    [184, "好莱坞电影台"],
    [189, "台视综合"],
    [191, "龙华戏剧"],
    [197, "TVBS新闻台"],
    [200, "华艺中文台"],
    [209, "Malaysia TV Alhijrah"],
    [210, "Astro Arena"],
    [211, "Astro QJ"],
    [212, "Astro SuperSport"],
    [213, "Malaysia TV3"],
    [214, "Bernama TV"],
    [215, "Astro Boo"],
    [216, "Astro Ceria"],
    [217, "Astro Citra"],
    [218, "HGTV HD"],
    [219, "HBO Malaysia"],
    [220, "Love Nature"],
    [221, "Astro Oasis"],
    [223, "Astro Ria"],
    [225, "Malaysia Sport Plus"],
    [226, "Malaysia TV2"],
    [227, "Malaysia TV3"],
    [228, "Malaysia TV9"],
    [229, "tvN"],
    [230, "无线星河频道"],
    [236, "ZooMoo"],
    [237, "Cartoon Network"],
    [240, "Drama Sangat"],
    [242, "KBS WORLD"],
    [243, "Indonesia Kids TV"],
    [245, "Nickelodeon"],
    [246, "Nick Jr"],
    [248, "Astro Prima"],
    [249, "Astro Daebak"],
    [250, "Singapore Suria"],
    [251, "Malaysia TV1"],
    [299, "CATCHPLAY 电影台"],
    [308, "HBO 强档巨献"],
    [326, "Astro AEC"],
    [327, "Animax"],
    [329, "Astro Stadium"],
    [331, "AXN"],
    [334, "HISTORY"],
    [336, "Global Trekker"],
    [337, "tvN Movies"],
    [339, "Studio Universal"],
    [340, "Fight Sports"],
    [346, "FoxNews"],
    [349, "SkySports Arena"],
    [350, "SkySports F1"],
    [351, "CGTN"],
    [352, "天映频道"],
    [353, "Indonesia iNews"],
    [354, "Thrill 惊悚台"],
    [360, "CBC Kids"],
    [365, "爱尔达体育3台"],
    [371, "ZooMoo"],
    [372, "Indonesia Muslim TV"],
    [373, "Indonesia MDTV"],
    [374, "Indonesia RCTI"],
    [376, "India Star Vijay"],
    [379, "Indonesia tvMu"],
    [380, "TVRI National"],
    [381, "Indonesia DMI TV"],
    [382, "Indonesia Trans 7"],
    [383, "Indonesia TransTV"],
    [384, "tvN"],
    [386, "Indonesia Galaxy Premium"],
    [387, "Zee TV HD"],
    [388, "Asianet"],
    [389, "Thailand Channel 3"],
    [390, "DiscoveryKidsTamil"],
    [392, "Indonesia Metro TV"],
    [394, "NatGeo Tamil"],
    [395, "国家地理野生动物"],
    [396, "Nation"],
    [398, "News 18 Tamil"],
    [401, "PPTV Thailand1"],
    [402, "KSA Quran"],
    [406, "KSA Sunnah"],
    [407, "Tnn24"],
    [408, "Thailand TPTV"],
    [413, "Indonesia MNC TV"],
    [414, "寰宇新闻台"],
    [424, "纬来综合"],
    [426, "Malaysia TV9"],
    [427, "中国CCTV2"],
    [428, "中国CCTV3"],
    [429, "中国CCTV4"],
    [430, "中国CCTV5+"],
    [431, "中国CCTV6"],
    [432, "中国CCTV7"],
    [433, "中国CCTV8"],
    [434, "中国CCTV9"],
    [435, "中国CCTV10"],
    [436, "中国CCTV11"],
    [437, "中国CCTV12"],
    [438, "中国CCTV13"],
    [439, "中国CCTV15"],
    [440, "中国CCTV16"],
    [441, "中国CCTV17"],
    [442, "中国北京卫视"],
    [443, "中国东南卫视"],
    [444, "中国广西卫视"],
    [445, "中国湖北卫视"],
    [446, "中国湖南卫视"],
    [447, "中国江苏卫视"],
    [448, "中国大湾区卫视"],
    [449, "中国深圳卫视"],
    [450, "中国四川卫视"],
    [451, "中国浙江卫视"],
    [452, "中国广东珠江频道"]
]

// ============ req 包裝 ============
async function httpGet(url, headers) {
    try {
        const res = await req(url, { headers: headers || {} })
        return res && res.content !== undefined ? String(res.content) : ''
    } catch (e) {
        console.log('[hdrip] get error:', String(url).slice(0, 60), e)
        return ''
    }
}

// ============ session cookie(hdrip_s)============
async function ensureCookie(force) {
    if (!force && cookie && Date.now() - cookieAt < 25 * 60 * 1000) return
    if (cookieFetching) { await cookieFetching; return }
    cookieFetching = (async () => {
        try {
            const res = await req(CFG.base + '/', {
                headers: { 'user-agent': CFG.ua, accept: 'text/html,application/xhtml+xml,*/*' }
            })
            const hs = res && res.headers ? res.headers : {}
            let raw = ''
            for (const k in hs) {
                if (String(k).toLowerCase() === 'set-cookie') {
                    const v = hs[k]
                    raw += (Array.isArray(v) ? v.join('\n') : String(v)) + '\n'
                }
            }
            const parts = []
            raw.split(/[\n,]/).forEach(function (seg) {
                const i = seg.indexOf('=')
                if (i < 1) return
                const name = seg.slice(0, i).trim()
                if (!/^[\w\-]+$/.test(name)) return       // 跳過 Expires=Wed 等屬性
                const val = seg.slice(i + 1).split(';')[0].trim()
                if (val === '') return
                parts.push(name + '=' + val)
            })
            if (parts.length) {
                cookie = parts.join('; ')
                cookieAt = Date.now()
                console.log('[hdrip] cookie ok len=', cookie.length)
            } else {
                console.log('[hdrip] no set-cookie')
            }
        } catch (e) {
            console.log('[hdrip] cookie error:', e)
        } finally {
            cookieFetching = null
        }
    })()
    await cookieFetching
}

// ============ API(含快取)============
async function apiPlay(id) {
    const headers = { 'user-agent': CFG.ua, referer: CFG.base + '/', accept: 'application/json,*/*' }
    if (cookie) headers.cookie = cookie
    const txt = await httpGet(CFG.base + '/api/play.php?id=' + id, headers)
    try { return JSON.parse(txt) } catch (e) { return null }
}

async function fetchStreamUrl(id) {
    const key = 'i' + id
    const c = urlCache[key]
    if (c && Date.now() < c.exp) return c
    if (!cookie) await ensureCookie()
    let j = await apiPlay(id)
    if (j && j.error && j.error !== 'stream_denied') {
        throw new Error('api:' + j.error)               // not found 等明確錯誤 → 不重試
    }
    if (!j || !j.url || j.error === 'stream_denied') {
        await ensureCookie(true)                        // session 過期 → 重取再試
        j = await apiPlay(id)
    }
    if (!j || !j.url) throw new Error('api fail')
    const ttl = Math.min(CFG.ttl, (j.sig_ttl ? parseInt(j.sig_ttl, 10) : 3600) - 60)
    const entry = { url: j.url, exp: Date.now() + Math.max(60, ttl) * 1000 }
    urlCache[key] = entry
    return entry
}

// ============ 播放清單抓取 + 相對網址改絕對 ============
function absUrl(base, uri) {
    if (/^https?:\/\//i.test(uri)) return uri
    const m = base.match(/^([a-z][a-z0-9+.\-]*):\/\/([^\/?#]+)([^?#]*)/i)
    if (!m) return uri
    if (uri.indexOf('//') === 0) return m[1] + ':' + uri
    if (uri.charAt(0) === '/') return m[1] + '://' + m[2] + uri
    const dir = m[3] ? m[3].replace(/\/[^\/]*$/, '/') : '/'
    return m[1] + '://' + m[2] + dir + uri
}

function rewritePlaylist(body, baseUrl) {
    return body.split(/\r\n|\n|\r/).map(function (line) {
        const t = line.trim()
        if (t === '') return line
        if (t.charAt(0) === '#') {
            return line.replace(/URI="([^"]+)"/gi, function (m0, u) {
                return 'URI="' + absUrl(baseUrl, u) + '"'
            })
        }
        return absUrl(baseUrl, t)
    }).join('\n') + '\n'
}

async function getPlaylist(id) {
    let s = await fetchStreamUrl(id)
    const h = { 'user-agent': CFG.ua, referer: CFG.base + '/', accept: 'application/vnd.apple.mpegurl,*/*' }
    let body = await httpGet(s.url, h)
    if (body.indexOf('#EXTM3U') !== 0) {                // 簽章可能過期 → 清快取重抓一次
        delete urlCache['i' + id]
        s = await fetchStreamUrl(id)
        body = await httpGet(s.url, h)
    }
    return body.indexOf('#EXTM3U') === 0 ? rewritePlaylist(body, s.url) : null
}

// ============ 殼介面 ============
async function init(cfg) {
    try {
        let ext = cfg
        if (cfg && cfg.ext && typeof cfg.ext === 'object') ext = cfg.ext
        if (ext && typeof ext === 'object') {
            for (const k in CFG) {
                if (ext[k] !== undefined && ext[k] !== null) CFG[k] = ext[k]
            }
        }
        if (cfg && typeof cfg === 'object') {
            siteKey = cfg.skey || cfg.siteKey || ''
            siteType = cfg.stype || cfg.siteType || '3'
        }
        console.log('[hdrip] init ok. list=', CFG.list || '(built-in 222)')
    } catch (e) {
        console.log('[hdrip] init error:', e)
    }
}

async function live() {
    if (CFG.list) {
        const txt = await httpGet(CFG.list, { 'user-agent': CFG.ua })
        if (txt && /#genre#/.test(txt)) return txt
    }
    ensureCookie().catch(function (e) {})               // 背景預熱 session,不等它
    let js2Base = null
    try {
        js2Base = await js2Proxy(true, siteType, siteKey, 'hdrip/', {})
    } catch (e) {
        console.log('[hdrip] js2Proxy unavailable, fallback to plain proxy://')
    }
    const mkUrl = js2Base
        ? function (id) { return js2Base + id }
        : function (id) { return 'proxy://hdrip/' + id + '/index.m3u8' }
    const lines = [CFG.group + ',#genre#']
    const seen = {}
    for (const ch of CH) {
        let name = String(ch[1]).replace(/,/g, ' ').trim()
        if (seen[name]) name = name + ' (' + ch[0] + ')'   // 13 個同名頻道 → 加 id 區分
        seen[name] = 1
        lines.push(name + ',' + mkUrl(ch[0]))
    }
    console.log('[hdrip] live() ok, channels =', CH.length)
    return lines.join('\n')
}

// proxy://hdrip/<id>/...  → 回改寫後的播放清單
async function proxy(segments, headers) {
    if (!segments || segments.length < 2) {
        return JSON.stringify({ code: 400, content: 'invalid' })
    }
    if (segments[0] === 'hdrip') {
        const id = parseInt(segments[1], 10)
        if (!id || id < 1) {
            return JSON.stringify({ code: 400, content: 'bad id' })
        }
        try {
            const body = await getPlaylist(id)
            if (body === null) {
                return JSON.stringify({ code: 502, content: 'playlist fail' })
            }
            return JSON.stringify({
                code: 200,
                content: body,
                headers: { 'Content-Type': 'application/vnd.apple.mpegurl' }
            })
        } catch (e) {
            console.log('[hdrip] proxy error:', e)
            return JSON.stringify({ code: 500, content: 'err:' + e })
        }
    }
    return JSON.stringify({ code: 404, content: 'unknown' })
}

export function __jsEvalReturn() {
    return {
        init: init,
        live: live,
        proxy: proxy
    }
}
