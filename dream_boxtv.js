// dream 影視殼直播爬蟲 (type 3 live, js) — 由 dream.php 轉換
// 免伺服器:向 Dream API 走 1-1-2/1-1-3/1-1-4 取得頻道表,
// 播放走 proxy() 代抓 m3u8,分段改寫成本地代理 URL(req buffer:2),
// 代抓時帶 userid/usertoken 標頭。token 快過期時自動重新登入。
// live.json 區塊(加進 lives 陣列):
//   {
//     "name": "📡Dream(js)",
//     "type": 3,
//     "api": "https://raw.githubusercontent.com/TWJK01/tvbox/master/dream_boxtv.js",
//     "ext": {}
//   }
// ext 可覆蓋: devid(失效時換這個)、hardware、version、api
import { Crypto } from 'assets://js/lib/cat.js'

const CFG = {
    devid: '00:fa:20:22:0d:f9d0:22:be:bd:3e:b3',
    hardware: 'Dream TV-Amlogic-8.1.73GB-11.50 GB-nw',
    version: 'DreamTV 20220516',
    api: 'http://api.2011.boxtv.win/api/wbtj5hmx'
}
const SALT = 'MZkF@270mp#cOKD0%8Y8dV&5AmH&BTzq'
const FROM = '2011'

let siteKey = ''
let siteType = '3'
let pBase = null
let auth = null
let liveCache = null
let liveCacheAt = 0

function md5(s) {
    return Crypto.MD5(s).toString()
}

async function apiCall(method, params, time) {
    const sign = md5(FROM + SALT + time + method + CFG.devid)
    const body = JSON.stringify({
        method: method,
        params: params,
        system: { from: FROM, sign: sign, time: String(time), version: 'V1' }
    })
    try {
        const res = await req(CFG.api, {
            method: 'post',
            headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'User-Agent': 'okhttp/3.12.5'
            },
            data: body
        })
        const txt = res && res.content !== undefined ? String(res.content) : ''
        return JSON.parse(txt)
    } catch (e) {
        console.log('[dream] api error:', method, e)
        return null
    }
}

function tokenExpired() {
    if (!auth || !auth.token) return true
    const exp = parseInt(String(auth.token).split('-')[1], 10)
    if (!exp) return false
    return exp - Math.floor(Date.now() / 1000) < 60
}

// 1-1-2 + 1-1-3 登入,取得 token/client_id/server
async function login() {
    let time = Math.floor(Date.now() / 1000)
    let j = await apiCall('1-1-2', {
        device_id: CFG.devid,
        hardware: CFG.hardware,
        sn: CFG.devid,
        version: CFG.version
    }, time)
    let d = j && j.data
    if (!d || !d.client || !d.client.token) {
        console.log('[dream] login fail code=', j && j.code, j && j.msg)
        return null
    }
    const server = d.server && d.server.hosts && d.server.hosts[0] ? d.server.hosts[0].url : ''
    let token = d.client.token
    const id = d.client.client_id
    const password = d.client.password
    time = d.client.time || time
    j = await apiCall('1-1-3', {
        client_id: id,
        device_id: CFG.devid,
        hardware: CFG.hardware,
        password: password,
        sn: CFG.devid,
        token: token,
        version: CFG.version
    }, time)
    d = j && j.data
    if (d && d.client && d.client.token) token = d.client.token
    auth = { token: token, id: id, password: password, server: server, time: time }
    return auth
}

async function ensureAuth() {
    if (tokenExpired()) await login()
    return auth
}

async function fetchChannels() {
    const a = await ensureAuth()
    if (!a) return null
    const j = await apiCall('1-1-4', {
        client_id: a.id,
        device_id: CFG.devid,
        hardware: CFG.hardware,
        password: a.password,
        sn: CFG.devid,
        token: a.token,
        version: CFG.version
    }, a.time)
    const d = j && j.data
    return Array.isArray(d) ? d : null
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

function segUrl(u) {
    if (!pBase || !/^https?:/i.test(u)) return u
    return pBase + 's/' + encodeURIComponent(encodeURIComponent(u))
}

function rewritePlaylist(body, baseUrl) {
    return body.split(/\r\n|\n|\r/).map(function (line) {
        const t = line.trim()
        if (t === '') return line
        if (t.charAt(0) === '#') {
            if (/^#EXT-X-KEY/i.test(t) && /METHOD=NONE/i.test(t)) return line
            return line.replace(/URI="([^"]+)"/gi, function (m0, u) {
                return 'URI="' + segUrl(absUrl(baseUrl, u)) + '"'
            })
        }
        return segUrl(absUrl(baseUrl, t))
    }).join('\n') + '\n'
}

async function ensurePBase() {
    if (!pBase) {
        try {
            if (typeof js2Proxy === 'function') pBase = await js2Proxy(true, siteType, siteKey, 'dream/', {})
        } catch (e) { pBase = null }
    }
    return pBase
}

function playHeaders() {
    return {
        'User-Agent': 'Lavf/58.12.100',
        Accept: '*/*',
        'Icy-MetaData': '1',
        userid: String(auth ? auth.id : ''),
        usertoken: auth ? auth.token : '',
        'Cache-Control': 'no-cache',
        Pragma: 'no-cache'
    }
}

async function init(cfg) {
    try {
        let ext = cfg
        if (cfg && cfg.ext !== undefined && cfg.ext !== null) ext = cfg.ext
        if (typeof ext === 'string' && ext) {
            try { ext = JSON.parse(ext) } catch (e) { ext = null }
        }
        if (ext && typeof ext === 'object') {
            for (const k in CFG) if (ext[k] !== undefined && ext[k] !== null) CFG[k] = ext[k]
        }
        if (cfg && typeof cfg === 'object') {
            siteKey = cfg.skey || cfg.siteKey || ''
            siteType = cfg.stype || cfg.siteType || '3'
        }
        pBase = null
        console.log('[dream] init ok')
    } catch (e) {
        console.log('[dream] init error:', e)
    }
}

async function live() {
    if (liveCache && Date.now() - liveCacheAt < 3600000) return liveCache
    const channels = await fetchChannels()
    const base = await ensurePBase()
    if (!channels || !channels.length) {
        return '🔧診斷,#genre#\nDream登入失敗(devid被封鎖或失效,請在ext換devid),' +
            (base ? base + 'diag/index.m3u8' : 'proxy://dream/diag/index.m3u8')
    }
    const server = auth.server || ''
    const byGroup = {}
    const order = []
    const seen = {}
    for (const ch of channels) {
        if (!ch.url || String(ch.url).indexOf('http') === 0) continue
        const g = ch.category || '其他'
        if (!byGroup[g]) { byGroup[g] = []; order.push(g) }
        let name = String(ch.name).replace(/,/g, ' ').trim()
        const key = g + '|' + name
        if (seen[key]) name = name + ' (' + byGroup[g].length + ')'
        seen[key] = 1
        const m3u8 = server + ch.url
        const url = base
            ? base + 'm/' + encodeURIComponent(encodeURIComponent(m3u8)) + '/index.m3u8'
            : 'proxy://dream/m/' + encodeURIComponent(encodeURIComponent(m3u8)) + '/index.m3u8'
        byGroup[g].push(name + ',' + url)
    }
    const lines = []
    for (const g of order) {
        if (!byGroup[g].length) continue
        lines.push(g + ',#genre#')
        for (const l of byGroup[g]) lines.push(l)
    }
    liveCache = lines.join('\n')
    liveCacheAt = Date.now()
    console.log('[dream] live ok, channels =', channels.length)
    return liveCache
}

async function proxySeg(u) {
    try {
        await ensureAuth()
        const res = await req(u, { headers: playHeaders(), buffer: 2 })
        const code = res && res.code
        const txt = res && res.content !== undefined ? String(res.content) : ''
        if (code === 200 && txt) {
            const ct = /\.ts(\?|$)/i.test(u) ? 'video/mp2t' : 'application/octet-stream'
            return JSON.stringify({ code: 200, buffer: 2, content: txt, headers: { 'Content-Type': ct } })
        }
        console.log('[dream] seg fail code=', code, String(u).slice(0, 80))
        return JSON.stringify({ code: 502, content: 'seg fail ' + code })
    } catch (e) {
        console.log('[dream] seg err:', String(e && e.message || e))
        return JSON.stringify({ code: 502, content: 'seg error' })
    }
}

async function proxy(segments, headers) {
    if (!segments || !segments.length) return JSON.stringify({ code: 400, content: 'invalid' })
    const segs = []
    for (let i = 0; i < segments.length; i++) segs.push(String(segments[i] === null || segments[i] === undefined ? '' : segments[i]))
    const joined = segs.join('/')
    if (!/dream/i.test(joined)) return JSON.stringify({ code: 404, content: 'unknown' })
    if (segs[1] === 's' || segs[1] === 'm') {
        let u = segs.slice(2).join('/')
        u = u.replace(/\/index\.m3u8$/, '')
        try { u = decodeURIComponent(u) } catch (e) {}
        if (!/^https?:\/\//i.test(u)) return JSON.stringify({ code: 400, content: 'bad url' })
        if (segs[1] === 's') return await proxySeg(u)
        try {
            await ensurePBase()
            await ensureAuth()
            const res = await req(u, { headers: playHeaders() })
            const body = res && res.content !== undefined ? String(res.content) : ''
            if (body.indexOf('#EXTM3U') !== 0) {
                return JSON.stringify({ code: 502, content: 'playlist fail' })
            }
            return JSON.stringify({
                code: 200,
                content: rewritePlaylist(body, u),
                headers: { 'Content-Type': 'application/vnd.apple.mpegurl' }
            })
        } catch (e) {
            console.log('[dream] proxy error:', String(e && e.message || e))
            return JSON.stringify({ code: 500, content: 'err:' + e })
        }
    }
    return JSON.stringify({ code: 400, content: 'bad segments' })
}

export function __jsEvalReturn() {
    return { init: init, live: live, proxy: proxy }
}
