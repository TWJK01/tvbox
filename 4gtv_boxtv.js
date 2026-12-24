// 4gtv 影視殼直播爬蟲 (type 3 live, js) — 由 4gtv.php 轉換修復
// 免伺服器:頻道表內建 90 台,proxy() 依時間戳公式生成 m3u8,
// 分段改寫成本地代理 URL(req buffer:2)代抓 HiNet CDN。
// 注意:HiNet CDN 有地區限制,裝置需在台灣/未被封的網路。
// live.json 區塊(加進 lives 陣列):
//   {
//     "name": "📡4GTV台灣(js)",
//     "type": 3,
//     "api": "https://raw.githubusercontent.com/TWJK01/tvbox/master/4gtv_boxtv.js",
//     "ext": {}
//   }
const UA = 'Mozilla/5.0 (Linux; Android 9) AppleWebKit/537.36'
// [頻道ID, 視頻軌, 音頻軌, 名稱] 沒聲音就換音頻軌(1-10)
const CH = [
    ['4gtv-4gtv001', 1, 6, '民视台湾台'],
    ['4gtv-4gtv002', 1, 10, '民视'],
    ['4gtv-4gtv003', 1, 6, '民视第一台'],
    ['4gtv-4gtv004', 1, 8, '民视综艺'],
    ['4gtv-4gtv006', 1, 9, '猪哥亮歌厅秀'],
    ['4gtv-4gtv009', 2, 7, '中天新闻'],
    ['4gtv-4gtv010', 1, 2, '非凡新闻'],
    ['4gtv-4gtv011', 1, 6, '影迷數位電影台'],
    ['4gtv-4gtv013', 1, 2, '視納華仁紀實頻道'],
    ['4gtv-4gtv014', 1, 5, '时尚运动X'],
    ['4gtv-4gtv016', 1, 6, 'GLOBETROTTER'],
    ['4gtv-4gtv017', 1, 6, 'amc电影台'],
    ['4gtv-4gtv018', 1, 10, '达文西频道'],
    ['4gtv-4gtv034', 1, 6, '八大精彩台'],
    ['4gtv-4gtv039', 1, 7, '八大综艺台'],
    ['4gtv-4gtv040', 1, 6, '中视'],
    ['4gtv-4gtv041', 1, 6, '华视'],
    ['4gtv-4gtv042', 1, 6, '公视戏剧'],
    ['4gtv-4gtv043', 1, 6, '客家电视台'],
    ['4gtv-4gtv044', 1, 8, '靖天卡通台'],
    ['4gtv-4gtv045', 1, 6, '靖洋戏剧台'],
    ['4gtv-4gtv046', 1, 8, '靖天综合台'],
    ['4gtv-4gtv047', 1, 8, '靖天日本台'],
    ['4gtv-4gtv048', 1, 2, '非凡商业'],
    ['4gtv-4gtv049', 1, 8, '采昌影剧'],
    ['4gtv-4gtv051', 1, 6, '台视新闻'],
    ['4gtv-4gtv052', 1, 8, '华视新闻'],
    ['4gtv-4gtv053', 1, 8, 'GinxTV'],
    ['4gtv-4gtv054', 1, 8, '靖天欢乐台'],
    ['4gtv-4gtv055', 1, 8, '靖天映画'],
    ['4gtv-4gtv056', 1, 2, '台视财经'],
    ['4gtv-4gtv057', 1, 8, '靖洋卡通台'],
    ['4gtv-4gtv058', 1, 8, '靖天戏剧台'],
    ['4gtv-4gtv059', 1, 6, '古典音乐台'],
    ['4gtv-4gtv061', 1, 7, '靖天电影台'],
    ['4gtv-4gtv062', 1, 8, '靖天育乐台'],
    ['4gtv-4gtv063', 1, 6, '靖天国际台'],
    ['4gtv-4gtv064', 1, 8, '中视菁采'],
    ['4gtv-4gtv065', 1, 8, '靖天资讯台'],
    ['4gtv-4gtv066', 1, 2, '台视'],
    ['4gtv-4gtv067', 1, 8, 'tvbs精采台'],
    ['4gtv-4gtv068', 1, 7, 'tvbs欢乐台'],
    ['4gtv-4gtv070', 1, 7, '爱尔达娱乐'],
    ['4gtv-4gtv072', 1, 2, 'tvbs新闻台'],
    ['4gtv-4gtv073', 1, 8, 'tvbs'],
    ['4gtv-4gtv074', 1, 8, '中视新闻'],
    ['4gtv-4gtv075', 1, 6, '镜新闻'],
    ['4gtv-4gtv076', 1, 2, 'CATCHPLAY电影台'],
    ['4gtv-4gtv077', 1, 7, 'TRACE SPORTS STARS'],
    ['4gtv-4gtv079', 1, 2, '阿里郎'],
    ['4gtv-4gtv080', 1, 5, '中视经典'],
    ['4gtv-4gtv082', 1, 7, 'TRACE URBAN'],
    ['4gtv-4gtv083', 1, 6, 'MEZZO LIVE'],
    ['4gtv-4gtv084', 1, 6, '国会频道1'],
    ['4gtv-4gtv085', 1, 5, '国会频道2'],
    ['4gtv-4gtv101', 1, 6, '智林体育台'],
    ['4gtv-4gtv104', 1, 7, '国际财经'],
    ['4gtv-4gtv109', 1, 7, '第1商業台'],
    ['4gtv-4gtv152', 1, 6, '东森新闻'],
    ['4gtv-4gtv153', 1, 6, '东森财经新闻'],
    ['4gtv-4gtv155', 1, 6, '民视'],
    ['4gtv-4gtv156', 1, 2, '民视台湾台'],
    ['litv-ftv03', 1, 7, '美国之音'],
    ['litv-ftv07', 1, 7, '民视旅游'],
    ['litv-ftv09', 1, 7, '民视影剧'],
    ['litv-ftv10', 1, 7, '半岛新闻'],
    ['litv-ftv13', 1, 7, '民视新闻台'],
    ['litv-ftv15', 1, 7, '爱放动漫'],
    ['litv-ftv16', 1, 2, '好消息'],
    ['litv-ftv17', 1, 2, '好消息2台'],
    ['litv-longturn01', 4, 2, '龙华卡通'],
    ['litv-longturn03', 5, 6, '龙华电影'],
    ['litv-longturn04', 5, 2, '博斯魅力'],
    ['litv-longturn05', 5, 2, '博斯高球1'],
    ['litv-longturn06', 5, 2, '博斯高球2'],
    ['litv-longturn07', 5, 2, '博斯运动1'],
    ['litv-longturn08', 5, 2, '博斯运动2'],
    ['litv-longturn09', 5, 2, '博斯网球'],
    ['litv-longturn10', 5, 2, '博斯无限'],
    ['litv-longturn11', 5, 2, '龙华日韩'],
    ['litv-longturn12', 5, 2, '龙华偶像'],
    ['litv-longturn13', 4, 2, '博斯无限2'],
    ['litv-longturn14', 1, 6, '寰宇新闻台'],
    ['litv-longturn15', 5, 2, '寰宇新闻台湾台'],
    ['litv-longturn17', 5, 2, '亚洲旅游台'],
    ['litv-longturn18', 5, 6, '龙华戏剧'],
    ['litv-longturn19', 5, 2, 'Smart知识台'],
    ['litv-longturn20', 5, 2, '生活英语台'],
    ['litv-longturn21', 5, 2, '龙华经典'],
    ['litv-longturn22', 5, 2, '台湾戏剧台']
]
const CHMAP = {}
for (const c of CH) CHMAP[c[0]] = c

let siteKey = ''
let siteType = '3'
let pBase = null

async function ensurePBase() {
    if (!pBase) {
        try {
            if (typeof js2Proxy === 'function') pBase = await js2Proxy(true, siteType, siteKey, '4gtv/', {})
        } catch (e) { pBase = null }
    }
    return pBase
}

async function init(cfg) {
    try {
        if (cfg && typeof cfg === 'object') {
            siteKey = cfg.skey || cfg.siteKey || ''
            siteType = cfg.stype || cfg.siteType || '3'
        }
        pBase = null
        console.log('[4gtv] init ok, channels =', CH.length)
    } catch (e) {
        console.log('[4gtv] init error:', e)
    }
}

async function live() {
    const base = await ensurePBase()
    const lines = ['4GTV台灣,#genre#']
    const seen = {}
    for (const c of CH) {
        let name = c[3]
        if (seen[name]) name = name + ' (' + c[0] + ')'
        seen[name] = 1
        const url = base
            ? base + c[0] + '/index.m3u8'
            : 'proxy://4gtv/' + c[0] + '/index.m3u8'
        lines.push(name + ',' + url)
    }
    return lines.join('\n')
}

function segUrl(u) {
    if (!pBase) return u
    return pBase + 's/' + encodeURIComponent(encodeURIComponent(u))
}

function buildPlaylist(id) {
    const c = CHMAP[id] || [id, 1, 7, id]
    let timestamp = Math.floor(Date.now() / 1000 / 4 - 355017625)
    let t = timestamp * 4
    let out = '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:4\n'
    out += '#EXT-X-MEDIA-SEQUENCE:' + timestamp + '\n'
    for (let i = 0; i < 10; i++) {
        const seg = 'https://litvpc-hichannel.cdn.hinet.net/live/pool/' + id + '/litv-pc/'
            + id + '-avc1_6000000=' + c[1] + '-mp4a_134000_zho=' + c[2]
            + '-begin=' + t + '0000000-dur=40000000-seq=' + timestamp + '.ts'
        out += '#EXTINF:4,\n' + segUrl(seg) + '\n'
        timestamp++
        t += 4
    }
    return out
}

async function proxySeg(u) {
    try {
        const res = await req(u, { headers: { 'User-Agent': UA, Accept: '*/*' }, buffer: 2 })
        const code = res && res.code
        const txt = res && res.content !== undefined ? String(res.content) : ''
        if (code === 200 && txt) {
            return JSON.stringify({ code: 200, buffer: 2, content: txt, headers: { 'Content-Type': 'video/mp2t' } })
        }
        console.log('[4gtv] seg fail code=', code, String(u).slice(0, 80))
        return JSON.stringify({ code: 502, content: 'seg fail ' + code })
    } catch (e) {
        console.log('[4gtv] seg err:', String(e && e.message || e))
        return JSON.stringify({ code: 502, content: 'seg error' })
    }
}

async function proxy(segments, headers) {
    if (!segments || !segments.length) return JSON.stringify({ code: 400, content: 'invalid' })
    const segs = []
    for (let i = 0; i < segments.length; i++) segs.push(String(segments[i] === null || segments[i] === undefined ? '' : segments[i]))
    if (segs[1] === 's') {
        let u = segs.slice(2).join('/')
        try { u = decodeURIComponent(u) } catch (e) {}
        if (!/^https:\/\/litvpc-hichannel\.cdn\.hinet\.net\/live\/pool\//.test(u)) {
            return JSON.stringify({ code: 403, content: 'not allowed' })
        }
        return await proxySeg(u)
    }
    const id = segs[1] || ''
    if (!id) return JSON.stringify({ code: 400, content: 'bad id' })
    await ensurePBase()
    return JSON.stringify({
        code: 200,
        content: buildPlaylist(id),
        headers: { 'Content-Type': 'application/vnd.apple.mpegurl' }
    })
}

export function __jsEvalReturn() {
    return { init: init, live: live, proxy: proxy }
}
