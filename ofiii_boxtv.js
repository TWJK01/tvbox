// ofiii 歐飛 影視殼直播爬蟲 (type 3 live, js)
// 免伺服器:頻道表抓 cdi.ofiii.com section/4(電視頻道),
// proxy() 向 cdi.ofiii.com/ofiii_cdi/video/urls 取播放網址
// (device_id 需 UUID 格式,media_type=channel;非台灣 IP 會回 region revoked)
// live.json 區塊(加進 lives 陣列):
//   {
//     "name": "📡歐飛ofiii(js)",
//     "type": 3,
//     "api": "https://raw.githubusercontent.com/TWJK01/tvbox/master/ofiii_boxtv.js",
//     "ext": {}
//   }

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
const HEADERS = { 'User-Agent': UA, Referer: 'https://www.ofiii.com/', Accept: 'application/json, text/plain, */*' }
// section/4 抓不到時的內建備援(2026-12-25)
const FALLBACK = [
    ['setnews', '三立新聞LIVE'], ['4gtv-4gtv009', '中天新聞台'], ['4gtv-4gtv040', '中視'],
    ['4gtv-4gtv041', '華視'], ['litv-xinchuang03', '龍華電影台'], ['4gtv-4gtv074', '中視新聞'],
    ['4gtv-4gtv156', '寰宇新聞台灣台'], ['ofiii32', '東森娛樂台'], ['ofiii73', '周星馳台'],
    ['ofiii22', '哆啦Ａ夢台'], ['litv-xinchuang11', '龍華日韓台'], ['mnews', '鏡電視新聞台'],
    ['iNEWS', '三立新聞iNEWS'], ['ofiii95', 'Freeman @台灣'], ['litv-xinchuang21', '龍華經典台'],
    ['litv-xinchuang02', '龍華洋片台'], ['litv-xinchuang18', '龍華戲劇台'], ['4gtv-4gtv052', '華視新聞']
]

let siteKey = ''
let siteType = '3'
let pBase = null
let deviceId = ''

async function ensurePBase() {
    if (!pBase) {
        try {
            if (typeof js2Proxy === 'function') pBase = await js2Proxy(true, siteType, siteKey, 'ofiii/', {})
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
        console.log('[ofiii] init ok')
    } catch (e) {
        console.log('[ofiii] init error:', e)
    }
}

async function httpText(url, opt) {
    try {
        const res = await req(url, opt || { headers: HEADERS })
        return res && res.content !== undefined ? String(res.content) : ''
    } catch (e) { return '' }
}

function genUuid() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
        const r = Math.random() * 16 | 0
        const v = c === 'x' ? r : (r & 0x3 | 0x8)
        return v.toString(16)
    })
}

async function live() {
    const base = await ensurePBase()
    let chans = FALLBACK
    try {
        const txt = await httpText('https://cdi.ofiii.com/ofiii_cdi/content/section/4/pc')
        const data = JSON.parse(txt)
        const meta = (data && data.meta) || []
        const list = []
        for (const m of meta) {
            if (m && m.content_id && m.title && !m.is_vod) list.push([m.content_id, m.title])
        }
        if (list.length) chans = list
    } catch (e) { /* 用內建備援 */ }
    const lines = ['歐飛ofiii,#genre#']
    const seen = {}
    for (const c of chans) {
        let name = String(c[1]).replace(/,/g, ' ')
        if (seen[name]) name = name + ' (' + c[0] + ')'
        seen[name] = 1
        const url = base
            ? base + c[0] + '/index.m3u8'
            : 'proxy://ofiii/' + c[0] + '/index.m3u8'
        lines.push(name + ',' + url)
    }
    console.log('[ofiii] live channels =', chans.length)
    return lines.join('\n')
}

// 從回應 JSON 裡遞迴找第一個 m3u8 網址
function findM3u8(o) {
    if (!o) return ''
    if (typeof o === 'string') return o.indexOf('.m3u8') >= 0 && /^https?:\/\//.test(o) ? o : ''
    if (Array.isArray(o)) {
        for (const v of o) { const r = findM3u8(v); if (r) return r }
        return ''
    }
    if (typeof o === 'object') {
        for (const k of Object.keys(o)) { const r = findM3u8(o[k]); if (r) return r }
    }
    return ''
}

async function fetchStreamUrl(assetId) {
    if (!deviceId) {
        // 官方 /api/deviceId 給 UUID;拿不到就自己生一個同格式的
        const txt = await httpText('https://www.ofiii.com/api/deviceId')
        const m = txt.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)
        deviceId = m ? m[0] : genUuid()
    }
    // 官方請求帶 X-Forwarded-For: 自己的 IP(/api/ip),沒帶 CDN 會回 451 ILLEGAL
    let clientIp = ''
    try {
        const ipTxt = await httpText('https://www.ofiii.com/api/ip')
        const im = ipTxt.match(/\d+\.\d+\.\d+\.\d+/)
        if (im) clientIp = im[0]
    } catch (e) { /* 沒有就先不帶 */ }
    const headers = Object.assign({}, HEADERS)
    if (clientIp) headers['X-Forwarded-For'] = clientIp
    for (const dt of ['pc', 'msite']) {
        const url = 'https://cdi.ofiii.com/ofiii_cdi/video/urls?device_type=' + dt + '&device_id=' + deviceId +
            '&media_type=channel&asset_id=' + encodeURIComponent(assetId)
        const txt = await httpText(url, { headers })
        console.log('[ofiii] urls resp', dt, assetId, txt.slice(0, 200))
        try {
            const found = findM3u8(JSON.parse(txt))
            if (found) return found
        } catch (e) { /* 試下一個 device_type */ }
    }
    return ''
}

function absUrl(base, uri) {
    if (/^https?:\/\//i.test(uri)) return uri
    const m = base.match(/^([a-z][a-z0-9+.\-]*):\/\/([^/?#]+)([^?#]*)/i)
    if (!m) return uri
    if (uri.indexOf('//') === 0) return m[1] + ':' + uri
    if (uri.charAt(0) === '/') return m[1] + '://' + m[2] + uri
    const dir = m[3] ? m[3].replace(/\/[^/]*$/, '/') : '/'
    return m[1] + '://' + m[2] + dir + uri
}

async function proxyPlaylist(assetId) {
    const base = await ensurePBase()
    const pfx = base || 'proxy://ofiii/'
    const streamUrl = await fetchStreamUrl(assetId)
    if (!streamUrl) return null
    let body = await httpText(streamUrl)
    if (!body || body.indexOf('#EXTM3U') < 0) return null
    // master playlist:挑最高畫質 variant 再抓一次
    if (body.indexOf('#EXT-X-STREAM-INF') >= 0) {
        const lines = body.split(/\r\n|\n|\r/)
        let best = '', bestBw = -1
        for (let i = 0; i < lines.length; i++) {
            const bw = lines[i].match(/BANDWIDTH=(\d+)/)
            if (bw && lines[i + 1] && lines[i + 1].trim().charAt(0) !== '#') {
                if (parseInt(bw[1]) > bestBw) { bestBw = parseInt(bw[1]); best = lines[i + 1].trim() }
            }
        }
        if (best) {
            const variantUrl = absUrl(streamUrl, best)
            const vb = await httpText(variantUrl)
            if (vb && vb.indexOf('#EXTM3U') >= 0) { body = vb; return rewrite(body, variantUrl, pfx) }
        }
    }
    return rewrite(body, streamUrl, pfx)
}

function rewrite(body, playlistUrl, pfx) {
    return body.split(/\r\n|\n|\r/).map(function (line) {
        const t = line.trim()
        if (!t) return line
        if (t.charAt(0) === '#') {
            // KEY/MAP 的 URI 也走代理
            return line.replace(/URI="([^"]+)"/g, function (_, u) {
                return 'URI="' + pfx + 's/' + encodeURIComponent(encodeURIComponent(absUrl(playlistUrl, u))) + '"'
            })
        }
        return pfx + 's/' + encodeURIComponent(encodeURIComponent(absUrl(playlistUrl, t)))
    }).join('\n')
}

async function proxySeg(u) {
    try {
        const res = await req(u, { headers: HEADERS, buffer: 2 })
        const txt = res && res.content !== undefined ? String(res.content) : ''
        if (!txt) return JSON.stringify({ code: 404, content: 'seg fail' })
        const ct = /\.m3u8/i.test(u) ? 'application/vnd.apple.mpegurl' : 'video/mp2t'
        return JSON.stringify({ code: 200, buffer: 2, content: txt, headers: { 'Content-Type': ct } })
    } catch (e) {
        return JSON.stringify({ code: 500, content: String(e) })
    }
}

async function proxy(segments, headers) {
    try {
        const segs = (segments || []).filter(function (s) { return s !== '' && s !== undefined && s !== null })
        console.log('[ofiii] proxy', JSON.stringify(segs))
        if (segs[0] === 's' && segs[1]) {
            let u = segs.slice(1).join('/')
            try { u = decodeURIComponent(u) } catch (e) { /* 已解碼 */ }
            return await proxySeg(u)
        }
        const assetId = segs[0] || ''
        if (assetId) {
            const pl = await proxyPlaylist(assetId)
            if (pl) {
                return JSON.stringify({
                    code: 200,
                    content: pl,
                    headers: { 'Content-Type': 'application/vnd.apple.mpegurl' }
                })
            }
        }
        return JSON.stringify({ code: 404, content: 'not found' })
    } catch (e) {
        console.log('[ofiii] proxy error:', e)
        return JSON.stringify({ code: 500, content: String(e) })
    }
}

export function __jsEvalReturn() {
    return { init, live, proxy }
}
