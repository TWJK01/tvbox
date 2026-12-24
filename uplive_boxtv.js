// uplive 影視殼直播爬蟲 (type 3 live, js)
// 免伺服器:頻道表向主伺服器 API 即時取得,播放走 proxy() 代抓 m3u8,
// 並把 .ts 分段改寫成本地代理 URL(req buffer:2 base64 取二進位),
// 代抓時帶 fftoken/playtoken 標頭。
// live.json 區塊(加進 lives 陣列):
//   {
//     "name": "📡直播頻道(js)",
//     "type": 3,
//     "api": "https://raw.githubusercontent.com/TWJK01/tvbox/master/uplive_boxtv.js",
//     "ext": {}
//   }
const MAIN_SERVER = 'https://skycn.dpdns.org/api.php'
const API_KEY = '123'
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'

let siteKey = ''
let siteType = '3'
let pBase = null
let chList = null
let chListAt = 0
const playCache = {}

async function httpGet(url, headers) {
    try {
        const res = await req(url, { headers: headers || {} })
        return res && res.content !== undefined ? String(res.content) : ''
    } catch (e) {
        console.log('[uplive] get error:', String(url).slice(0, 60), e)
        return ''
    }
}

async function ensureChList() {
    if (chList && Date.now() - chListAt < 300000) return chList
    const txt = await httpGet(MAIN_SERVER + '?action=get_channels&api_key=' + API_KEY, { 'user-agent': UA })
    try {
        const data = JSON.parse(txt)
        if (data.success && data.data && data.data.channels) {
            chList = data.data.channels
            chListAt = Date.now()
            return chList
        }
    } catch (e) {}
    return chList || []
}

async function getPlayInfo(id) {
    const hit = playCache[id]
    if (hit && Date.now() - hit.at < 240000) return hit.info
    const txt = await httpGet(
        MAIN_SERVER + '?action=get_play_info&id=' + encodeURIComponent(id) + '&api_key=' + API_KEY,
        { 'user-agent': UA }
    )
    try {
        const data = JSON.parse(txt)
        if (data.success && data.data && data.data.m3u8_url) {
            playCache[id] = { info: data.data, at: Date.now() }
            return data.data
        }
    } catch (e) {}
    return null
}

function tokenHeaders(info) {
    return {
        'user-agent': UA,
        fftoken: info.fftoken || '',
        playtoken: info.playtoken || ''
    }
}

function absUrl(base, uri) {
    if (/^https?:\/\//i.test(uri)) return uri
    const m = base.match(/^([a-z][a-z0-9+.\-]*):\/\/([^\/?#]+)([^?#]*)/i)
    if (!m) return uri
    if (uri.indexOf('//') === 0) return m[1] + ':' + uri
    if (uri.charAt(0) === '/') return m[1] + '://' + m[2] + uri
    const dir = m[3] ? m[3].replace(/\/[^\/]*$/, '/') : '/'
    return m[1] + '://' + m[2] + dir + uri
}

function segUrl(u, id) {
    if (!pBase || !/^https?:/i.test(u)) return u
    return pBase + 's/' + id + '/' + encodeURIComponent(encodeURIComponent(u))
}

function rewritePlaylist(body, baseUrl, id) {
    return body.split(/\r\n|\n|\r/).map(function (line) {
        const t = line.trim()
        if (t === '') return line
        if (t.charAt(0) === '#') {
            if (/^#EXT-X-KEY/i.test(t) && /METHOD=NONE/i.test(t)) return line
            return line.replace(/URI="([^"]+)"/gi, function (m0, u) {
                return 'URI="' + segUrl(absUrl(baseUrl, u), id) + '"'
            })
        }
        return segUrl(absUrl(baseUrl, t), id)
    }).join('\n') + '\n'
}

async function ensurePBase() {
    if (!pBase) {
        try {
            if (typeof js2Proxy === 'function') pBase = await js2Proxy(true, siteType, siteKey, 'uplive/', {})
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
        console.log('[uplive] init ok')
    } catch (e) {
        console.log('[uplive] init error:', e)
    }
}

async function live() {
    const channels = await ensureChList()
    const base = await ensurePBase()
    const mkUrl = base
        ? function (id) { return base + id }
        : function (id) { return 'proxy://uplive/' + id + '/index.m3u8' }
    const byGroup = {}
    const order = []
    const seen = {}
    for (const ch of channels) {
        const g = ch.group || '其他'
        if (!byGroup[g]) { byGroup[g] = []; order.push(g) }
        let name = String(ch.title).replace(/,/g, ' ').trim()
        const key = g + '|' + name
        if (seen[key]) name = name + ' (' + ch.id + ')'
        seen[key] = 1
        byGroup[g].push(name + ',' + mkUrl(ch.id))
    }
    order.sort(function (a, b) {
        if (a === '台灣頻道') return -1
        if (b === '台灣頻道') return 1
        return 0
    })
    const lines = []
    for (const g of order) {
        lines.push(g + ',#genre#')
        for (const l of byGroup[g]) lines.push(l)
    }
    console.log('[uplive] live ok, channels =', channels.length)
    return lines.join('\n')
}

async function proxySeg(u, id) {
    try {
        const info = await getPlayInfo(id)
        if (!info) return JSON.stringify({ code: 502, content: 'no play info' })
        const res = await req(u, { headers: tokenHeaders(info), buffer: 2 })
        const code = res && res.code
        const txt = res && res.content !== undefined ? String(res.content) : ''
        if (code === 200 && txt) {
            const ct = /\.ts(\?|$)/i.test(u) ? 'video/mp2t' : 'application/octet-stream'
            return JSON.stringify({ code: 200, buffer: 2, content: txt, headers: { 'Content-Type': ct } })
        }
        console.log('[uplive] seg fail code=', code, String(u).slice(0, 80))
        return JSON.stringify({ code: 502, content: 'seg fail ' + code })
    } catch (e) {
        console.log('[uplive] seg err:', String(e && e.message || e))
        return JSON.stringify({ code: 502, content: 'seg error' })
    }
}

async function proxy(segments, headers) {
    if (!segments || !segments.length) return JSON.stringify({ code: 400, content: 'invalid' })
    const segs = []
    for (let i = 0; i < segments.length; i++) segs.push(String(segments[i] === null || segments[i] === undefined ? '' : segments[i]))
    const joined = segs.join('/')
    if (!/uplive/i.test(joined)) return JSON.stringify({ code: 404, content: 'unknown' })
    if (segs[1] === 's') {
        const id = segs[2]
        if (!id || !segs[3]) return JSON.stringify({ code: 400, content: 'bad seg' })
        let u = segs.slice(3).join('/')
        try { u = decodeURIComponent(u) } catch (e) {}
        if (!/^https?:\/\//i.test(u)) return JSON.stringify({ code: 400, content: 'bad seg url' })
        return await proxySeg(u, id)
    }
    let id = ''
    const m = /uplive[^0-9]*([0-9]{1,7})/i.exec(joined)
    if (m) id = m[1]
    if (!id) return JSON.stringify({ code: 400, content: 'bad id' })
    try {
        await ensurePBase()
        const info = await getPlayInfo(id)
        if (!info) return JSON.stringify({ code: 502, content: 'no play info id=' + id })
        let body = await httpGet(info.m3u8_url, tokenHeaders(info))
        if (body.indexOf('#EXTM3U') !== 0) {
            delete playCache[id]
            const info2 = await getPlayInfo(id)
            if (info2) body = await httpGet(info2.m3u8_url, tokenHeaders(info2))
            if (body.indexOf('#EXTM3U') === 0) {
                return JSON.stringify({
                    code: 200,
                    content: rewritePlaylist(body, info2.m3u8_url, id),
                    headers: { 'Content-Type': 'application/vnd.apple.mpegurl' }
                })
            }
            return JSON.stringify({ code: 502, content: 'playlist fail id=' + id })
        }
        return JSON.stringify({
            code: 200,
            content: rewritePlaylist(body, info.m3u8_url, id),
            headers: { 'Content-Type': 'application/vnd.apple.mpegurl' }
        })
    } catch (e) {
        console.log('[uplive] proxy error:', String(e && e.message || e))
        return JSON.stringify({ code: 500, content: 'err:' + e })
    }
}

export function __jsEvalReturn() {
    return { init: init, live: live, proxy: proxy }
}
