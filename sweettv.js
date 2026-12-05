// ============================================================
// sweet-tv.net 影視殼直播爬蟲 (sweettv.js v2) — type 3 live
// ------------------------------------------------------------
// v2 修正(實機 FM 5.6.4 反編譯對照):
//   ★ js2Proxy 的 siteType 參數是 Java Integer → 必須傳數字,傳字串會拋錯
//     (v1 因此退回 proxy:// 格式,FM 的 proxy 只認 from=catvod 路由 → 播放全掛)
//   ★ js2Proxy 三層備援:js2Proxy(數字) → getProxy(true) 手組 from=catvod URL
//     → 127.0.0.1:9978/proxy 手組 → 最後才 proxy://
//   ★ 內建 playid(=ch id 或第三方清單網址),播放少打 2 個請求(原 5 個 → 3 個)
//   ★ req 確認支援 redirect:0(noRedirect client)、回傳 code/headers/content
//   ★ 302 Location 拿不到時(舊殼)→ 回 {code:302, headers:{Location}} 交棒給播放器
//
// 解析鏈(播放當下):
//   playerjs.php?ch=<id> → generatedFile(token,約15分鐘)
//   → req(redirect:0) 讀 302 Location → /<簽章>/<id>/<到期秒>/index.m3u8(約4~5小時)
//   → 代抓清單、相對 ts 改絕對(以簽章目錄為基準)→ 播放器直連 ts
//
// live.json 區塊(加進 lives 陣列):
//   { "name": "🍯Sweet TV(js)", "type": 3, "api": "./js/sweettv.js", "ext": {} }
//
// ext 可覆蓋:ua / ttl / list(自訂txt: 分組,#genre#)/ group
// 播放網址格式: <js2>?from=catvod&...&url=sweettv/<slug>(js2Proxy 產生)
// ============================================================

const CFG = {
    site: 'http://sweet-tv.net',
    cdn: 'https://cdniptvpotok.com',
    player: 'https://cdniptvpotok.com/players/playerjs.php?ch={ch}&sp=2',
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    ttl: 3600,
    list: '',
    group: '🍯Sweet TV',
    diag: 0
}

let siteKey = ''
let siteType = 3                                        // ★ 數字!js2Proxy 要 Java Integer
let js2Base = null                                      // 開機後快取的 proxy 前綴

const pubCache = {}                                     // slug -> {kind:'ch'|'file', v}
const sigCache = {}                                     // slug -> {url:簽章清單, exp:到期epoch秒}
const sigFetching = {}                                  // slug -> Promise 防併發

// ---- 內建頻道表 [slug, 名稱, 分組, playid](2026-12-05 官網實測可播 87 台)----
// playid:純數字 = tvcdnpotok ch id;"F|網址" = 第三方直連清單
const CH = [
    ["domashnij", "Домашний", "公共頻道", "561"],
    ["krasnaya-liniya", "Красная линия", "公共頻道", "239"],
    ["mir", "Мир", "公共頻道", "F|https://stream8.cinerama.uz/1218/tracks-v1a1/mono.m3u8"],
    ["ntv", "НТВ", "公共頻道", "537"],
    ["pervyj-kanal", "Первый канал", "公共頻道", "540"],
    ["pervyj-krymskij", "Первый Крымский", "公共頻道", "533"],
    ["pyatyj-kanal", "Пятый канал", "公共頻道", "524"],
    ["ren-tv", "Рен ТВ", "公共頻道", "543"],
    ["rossia-1", "Россия 1", "公共頻道", "544"],
    ["tv-3", "ТВ-3", "公共頻道", "240"],
    ["tv-tsentr", "ТВ Центр", "公共頻道", "548"],
    ["zvezda", "Звезда", "公共頻道", "125"],
    ["360-gradusov", "360 градусов", "新聞頻道", "523"],
    ["rbk", "РБК", "新聞頻道", "F|https://online-video.rbc.ru/online2/rbctv.m3u8"],
    ["solovjov-live", "Соловьёв LIVE", "新聞頻道", "F|https://stream.smotrim.ru/hls/solovievlive/playlist_1.m3u8"],
    ["tass", "ТАСС", "新聞頻道", "F|https://tass-hls.servicecdn.ru/httpstreamer/tass-loop-main.stream_480p/chunklist.m3u8"],
    ["discovery-channel", "Discovery", "知識頻道", "520"],
    ["galaxy-tv", "Galaxy TV", "知識頻道", "205"],
    ["history-channel", "History Channel", "知識頻道", "114"],
    ["istoriya", "телеканал История", "知識頻道", "212"],
    ["nat-geo-wild", "Nat Geo Wild", "知識頻道", "564"],
    ["national-geographic", "National Geographic", "知識頻道", "601"],
    ["nauka-2", "Наука 2.0", "知識頻道", "115"],
    ["sovershenno-sekretno", "Совершенно секретно", "知識頻道", "546"],
    ["tlc", "TLC", "知識頻道", "229"],
    ["bridge-tv", "Bridge TV", "音樂頻道", "160"],
    ["muz-tv", "Муз ТВ", "音樂頻道", "163"],
    ["ru-tv", "RU TV", "音樂頻道", "596"],
    ["tnt-music", "ТНТ-Music", "音樂頻道", "159"],
    ["black", "Black", "電影頻道", "577"],
    ["dom-kino", "Дом Кино", "電影頻道", "186"],
    ["dom-kino-premium", "Дом кино Премиум", "電影頻道", "187"],
    ["evrokino", "Еврокино", "電影頻道", "126"],
    ["hollywood", "Hollywood", "電影頻道", "507"],
    ["illyuzion-plus", "Иллюзион+", "電影頻道", "130"],
    ["kino-tv", "Кино ТВ", "電影頻道", "504"],
    ["mir-seriala", "Мир сериала", "電影頻道", "589"],
    ["nst", "НСТ", "電影頻道", "127"],
    ["ostrosyuzhetnoe-hd", "Остросюжетное HD", "電影頻道", "578"],
    ["red", "Red", "電影頻道", "576"],
    ["russkaya-komediya", "Русская комедия", "電影頻道", "510"],
    ["russkij-illyuzion", "Русский иллюзион", "電影頻道", "131"],
    ["sci-fi", "Sci-Fi", "電影頻道", "145"],
    ["playboy-tv", "Playboy", "娛樂頻道", "6"],
    ["pyatnitsa", "Пятница", "娛樂頻道", "106"],
    ["sts", "СТС", "娛樂頻道", "591"],
    ["sts-love", "СТС Love", "娛樂頻道", "123"],
    ["tnt", "ТНТ", "娛樂頻道", "547"],
    ["tnt4", "ТНТ4", "娛樂頻道", "105"],
    ["u-tv", "Ю ТВ", "娛樂頻道", "107"],
    ["adulttv-hardcore", "AdultTV Hardcore", "成人頻道18+", "F|https://cdn.adultiptv.net/hardcore.m3u8"],
    ["babes-tv", "Babes TV", "成人頻道18+", "14"],
    ["barely-legal-tv", "Barely Legal TV", "成人頻道18+", "42"],
    ["brazzers-tv-europe", "Brazzers TV Europe", "成人頻道18+", "46"],
    ["dorcel-tv", "Dorcel TV", "成人頻道18+", "21"],
    ["erox-hd", "Erox HD", "成人頻道18+", "9"],
    ["extasy-hd", "Extasy HD", "成人頻道18+", "17"],
    ["exxxotica", "EXXXotica", "成人頻道18+", "F|https://cdn.adultiptv.net/teen.m3u8"],
    ["fap-tv-2", "FAP TV 2", "成人頻道18+", "26"],
    ["fap-tv-3", "FAP TV 3", "成人頻道18+", "27"],
    ["fap-tv-4", "FAP TV 4", "成人頻道18+", "28"],
    ["fap-tv-anal", "FAP TV Anal", "成人頻道18+", "35"],
    ["fap-tv-bbw", "FAP TV BBW", "成人頻道18+", "38"],
    ["fap-tv-compilation", "FAP TV Compilation", "成人頻道18+", "34"],
    ["fap-tv-lesbian", "FAP TV Lesbian", "成人頻道18+", "37"],
    ["fap-tv-parody", "FAP TV Parody", "成人頻道18+", "32"],
    ["fap-tv-teens", "FAP TV Teens", "成人頻道18+", "36"],
    ["french-lover-tv", "French Lover TV", "成人頻道18+", "45"],
    ["hustler-hd", "Hustler HD", "成人頻道18+", "10"],
    ["kinoxxx", "KinoXXX", "成人頻道18+", "49"],
    ["nuart-tv", "Nuart TV", "成人頻道18+", "F|https://cdn.adultiptv.net/bigdick.m3u8"],
    ["o-la-la", "O-la-la", "成人頻道18+", "17"],
    ["oh-ah-hd", "ОХ-АХ HD", "成人頻道18+", "1"],
    ["penthouse-2", "Penthouse Reality TV", "成人頻道18+", "16"],
    ["penthouse-gold", "Penthouse Gold", "成人頻道18+", "39"],
    ["private-tv", "Private TV", "成人頻道18+", "11"],
    ["red-lips", "Red Lips", "成人頻道18+", "3"],
    ["redlight-hd", "Redlight HD", "成人頻道18+", "12"],
    ["shalun-tv", "Шалун ТВ", "成人頻道18+", "20"],
    ["vivid-red", "Vivid Red", "成人頻道18+", "7"],
    ["xxl", "XXL", "成人頻道18+", "30"],
    ["xy-max", "XY Max", "成人頻道18+", "43"],
    ["xy-mix", "XY Mix", "成人頻道18+", "55"],
    ["xy-plus", "XY Plus", "成人頻道18+", "50"],
    ["belarus-5", "Беларусь 5", "體育頻道", "F|https://ngtrk.dc.beltelecom.by/ngtrk/smil:belarus5/playlist.m3u8"],
    ["drajv-tv", "Драйв ТВ", "體育頻道", "F|https://stream8.cinerama.uz/1421/tracks-v1a1/mono.m3u8"],
    ["super-tennis", "Super Tennis", "體育頻道", "F|https://cdn-ue1-prod.tsv2.amagi.tv/linear/amg01444-tennischannelth-tennischannelnl-samsungnl/playlist.m3u8"],
]

// ============ req 包裝 ============
async function httpGet(url, referer) {
    try {
        const res = await req(url, {
            headers: {
                'user-agent': CFG.ua,
                'accept': 'text/html,application/xhtml+xml,*/*',
                'accept-language': 'ru-RU,ru;q=0.9'
            }
        })
        return res && res.content !== undefined ? String(res.content) : ''
    } catch (e) {
        console.log('[sweettv] get error:', String(url).slice(0, 70), e)
        return ''
    }
}

// cdniptvpotok 必須帶 iframe 族群標頭,否則 403;noRedirect=true 時不跟隨 302
async function cdnGet(url, referer, noRedirect) {
    const headers = {
        'user-agent': CFG.ua,
        'referer': referer || CFG.site + '/',
        'origin': CFG.site,
        'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'accept-language': 'ru-RU,ru;q=0.9',
        'sec-fetch-dest': 'iframe'
    }
    const opt = { headers: headers }
    if (noRedirect) opt.redirect = 0                       // ★ FM 支援:noRedirect client
    try {
        return await req(url, opt)
    } catch (e) {
        console.log('[sweettv] cdn error:', String(url).slice(0, 70), e)
        return null
    }
}

// ============ 相對網址改絕對 ============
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

function pickHeader(headers, name) {
    if (!headers) return null
    for (const k in headers) {
        if (String(k).toLowerCase() === name) {
            const v = headers[k]
            return Array.isArray(v) ? v[0] : String(v)
        }
    }
    return null
}

// ============ playid → token URL(ch 型)或直連 URL(file 型)============
function parsePlayid(pid) {
    if (pid.indexOf('F|') === 0) return { kind: 'file', v: pid.slice(2) }
    return { kind: 'ch', v: pid }
}

async function getTokenUrl(slug, playid) {
    const p = parsePlayid(playid)
    if (p.kind === 'file') return p.v
    // ★ playerjs.php 的 referer 必須是 cdniptvpotok 本站(實測 sweet-tv 頁面 referer → 403)
    const res = await cdnGet(CFG.player.replace('{ch}', p.v), CFG.cdn + '/')
    if (!res || !res.content) return null
    const g = String(res.content).match(/generatedFile\s*=\s*"([^"]+)"/)
    if (!g) return null
    return g[1].replace(/\\\//g, '/')
}

// 內建 playid 失效時的備援:重新從頻道頁解析(官網可能已換 id)
async function getTokenUrlSlow(slug) {
    const html = await httpGet(CFG.site + '/' + slug + '.html', CFG.site + '/')
    const m = html.match(/<iframe[^>]*?src="([^"]+)"/i)
    if (!m) return null
    let ifr = m[1].replace(/&amp;/g, '&')
    if (ifr.indexOf('//') === 0) ifr = 'https:' + ifr
    else if (ifr.charAt(0) === '/') ifr = CFG.site + ifr
    if (ifr.indexOf('cdniptvpotok.com') < 0 || ifr.indexOf('er.php') >= 0) return null
    const res = await cdnGet(ifr, CFG.site + '/' + slug + '.html')
    if (!res || !res.content) return null
    const body = String(res.content)
    let mm = body.match(/players\/playerjs\.php\?ch=(\d+)/)
    if (mm) {
        const res2 = await cdnGet(CFG.player.replace('{ch}', mm[1]), CFG.cdn + '/')
        if (!res2 || !res2.content) return null
        const g = String(res2.content).match(/generatedFile\s*=\s*"([^"]+)"/)
        return g ? g[1].replace(/\\\//g, '/') : null
    }
    mm = body.match(/players\/playerjs\.php\?file=([^&"]+)/)
    if (mm) return mm[1].replace(/\\/g, '')
    return null
}

// ============ 302 Location → 簽章清單 ============
// 回 { redirect: tokenUrl }=交棒給播放器;{ url, base }=簽章清單待抓
async function resolveSig(slug, tokenUrl) {
    const res = await cdnGet(tokenUrl, CFG.site + '/' + slug + '.html', true)
    if (res) {
        const loc = pickHeader(res.headers, 'location')
        if (loc) {
            const signed = absUrl(tokenUrl, loc)
            let exp = 0
            const parts = signed.split('/')
            for (let i = 2; i < parts.length; i++) {
                if (parts[i].length === 10 && /^\d+$/.test(parts[i])) exp = parseInt(parts[i], 10)
            }
            sigCache[slug] = { url: signed, exp: exp }
            console.log('[sweettv] signed ok, exp =', exp ? new Date(exp * 1000).toISOString() : '?')
            return { url: signed, base: signed }
        }
        if (String(res.content || '').indexOf('#EXTM3U') === 0) {
            // 殼忽略 redirect:0 已跟隨 302 → 清單到手但簽章目錄未知 → 交棒
            console.log('[sweettv] redirect:0 ignored, handoff 302')
            return { redirect: tokenUrl }
        }
    }
    // req 連 headers/redirect 都不支援 → 交棒
    return { redirect: tokenUrl }
}

async function fetchPlaylist(slug, playid) {
    const nowS = Date.now() / 1000
    const c = sigCache[slug]
    if (c && c.exp > 0 && nowS < c.exp - 600) {
        const res = await cdnGet(c.url, CFG.site + '/' + slug + '.html')
        if (res && res.content && String(res.content).indexOf('#EXTM3U') === 0) {
            return { body: rewritePlaylist(String(res.content), c.url) }
        }
        delete sigCache[slug]
    }
    if (sigFetching[slug]) { await sigFetching[slug]; return fetchPlaylist(slug, playid) }
    sigFetching[slug] = (async () => {
        try {
            let tokenUrl = await getTokenUrl(slug, playid)
            if (!tokenUrl) tokenUrl = await getTokenUrlSlow(slug)       // 內建 id 失效 → 官網重抓
            if (!tokenUrl) throw new Error('no token url')
            const p = parsePlayid(playid)
            if (p.kind === 'file' && tokenUrl === p.v) {
                // 第三方直連:redirect:0 拿 Location(有的話),否則原網址為基準
                const res = await cdnGet(tokenUrl, CFG.site + '/' + slug + '.html', true)
                if (res) {
                    const loc = pickHeader(res.headers, 'location')
                    if (loc) {
                        const base = absUrl(tokenUrl, loc)
                        const r2 = await cdnGet(base, CFG.site + '/' + slug + '.html')
                        if (r2 && r2.content && String(r2.content).indexOf('#EXTM3U') === 0) {
                            return { body: rewritePlaylist(String(r2.content), base) }
                        }
                    }
                    if (res.content && String(res.content).indexOf('#EXTM3U') === 0) {
                        return { body: rewritePlaylist(String(res.content), tokenUrl) }
                    }
                }
                throw new Error('file playlist fail')
            }
            return await resolveSig(slug, tokenUrl)
        } finally {
            sigFetching[slug] = null
        }
    })()
    const r = await sigFetching[slug]
    if (r && r.redirect) return { redirect: r.redirect }
    if (r && r.body) return r
    const res = await cdnGet(r.url, CFG.site + '/' + slug + '.html')
    if (res && res.content && String(res.content).indexOf('#EXTM3U') === 0) {
        return { body: rewritePlaylist(String(res.content), r.base || r.url) }
    }
    return null
}

// ============ js2Proxy 前綴(三層備援)============
async function buildJs2Base() {
    if (js2Base) return js2Base
    const st = (typeof siteType === 'number' && !isNaN(siteType)) ? siteType : (parseInt(siteType, 10) || 3)
    // 1) 官方 js2Proxy(★ siteType 必須是數字)
    try {
        const u = await js2Proxy(true, st, siteKey, 'sweettv/', {})
        if (u && u.indexOf('http') === 0) { js2Base = u; console.log('[sweettv] js2Proxy ok'); return js2Base }
    } catch (e) { console.log('[sweettv] js2Proxy fail:', e) }
    // 2) getProxy(true) 手組 from=catvod URL(FM 的 proxy 只認這個路由)
    try {
        if (typeof getProxy === 'function') {
            const base = await getProxy(true)
            if (base && base.indexOf('http') === 0) {
                js2Base = base + '?from=catvod&siteType=' + st + '&siteKey=' + encodeURIComponent(siteKey) +
                          '&header=' + encodeURIComponent('{}') + '&url=sweettv%2F'
                console.log('[sweettv] getProxy manual ok')
                return js2Base
            }
        }
    } catch (e) { console.log('[sweettv] getProxy fail:', e) }
    // 3) FM 預設埠 9978 手組
    try {
        js2Base = 'http://127.0.0.1:9978/proxy?from=catvod&siteType=' + st + '&siteKey=' + encodeURIComponent(siteKey) +
                  '&header=' + encodeURIComponent('{}') + '&url=sweettv%2F'
        console.log('[sweettv] manual 9978 fallback')
        return js2Base
    } catch (e) {}
    return null
}


// ============ 診斷探測(live() 時實機自檢,結果顯示在🔧診斷分組的頻道名)============
async function diagProbe() {
    const out = []
    const slug = 'pervyj-kanal', ch = '540'
    // D1 js2Proxy
    let d1 = 'js2P=?'
    try {
        const u = await js2Proxy(true, siteType, siteKey, 'sweettv/', {})
        if (u && u.indexOf('http') === 0) {
            const mm = u.match(/http:\/\/([^\/]+)\//)
            d1 = 'js2P=OK ' + (mm ? mm[1] : '')
            if (u.indexOf('from=catvod') < 0) d1 += ' (無from=catvod!)'
        } else d1 = 'js2P=空值'
    } catch (e) { d1 = 'js2P=ERR ' + String(e).slice(0, 40) }
    out.push(d1)
    // D2 playerjs
    let d2 = 'playerjs=?'
    try {
        const res = await cdnGet(CFG.player.replace('{ch}', ch), CFG.cdn + '/')
        if (res && res.content && String(res.content).indexOf('generatedFile') >= 0) d2 = 'playerjs=200+token'
        else if (res && res.code !== undefined) d2 = 'playerjs=' + res.code
        else d2 = 'playerjs=無code欄位 content=' + (res && res.content ? '有' : '無')
    } catch (e) { d2 = 'playerjs=ERR ' + String(e).slice(0, 40) }
    out.push(d2)
    // D3 redirect:0 → Location
    let d3 = 'redirect0=?'
    try {
        const r2 = await cdnGet(CFG.player.replace('{ch}', ch), CFG.cdn + '/')
        const g = String(r2 && r2.content || '').match(/generatedFile\s*=\s*"([^"]+)"/)
        if (!g) { d3 = 'token=取不到' }
        else {
            const token = g[1].replace(/\\\//g, '/')
            const res3 = await cdnGet(token, CFG.cdn + '/', true)
            const loc = pickHeader(res3 && res3.headers, 'location')
            if (loc) {
                d3 = 'redirect0=有Location'
                // D4 簽章清單
                const signed = absUrl(token, loc)
                try {
                    const res4 = await cdnGet(signed, CFG.cdn + '/')
                    if (res4 && res4.content && String(res4.content).indexOf('#EXTM3U') === 0) {
                        let d4 = 'list=200'
                        // D5 ts
                        const seg = String(res4.content).split('\n').filter(function (l) { return l && l.charAt(0) !== '#' })[0]
                        if (seg) {
                            try {
                                const res5 = await req(absUrl(signed, seg), { headers: { 'user-agent': CFG.ua } })
                                const len = res5 && res5.content ? String(res5.content).length : 0
                                d4 += ' ts=' + (res5 && res5.code ? res5.code : '?') + ' ' + Math.round(len / 1024) + 'KB'
                            } catch (e) { d4 += ' ts=ERR' }
                        }
                        out.push(d3)
                        out.push(d4)
                        return out
                    } else d3 += ' list=' + (res4 && res4.code ? res4.code : '無')
                } catch (e) { d3 += ' list=ERR' }
            } else if (res3 && res3.content && String(res3.content).indexOf('#EXTM3U') === 0) {
                d3 = 'redirect0=被殼跟隨(無Location)'
            } else {
                d3 = 'redirect0=無Location' + (res3 && res3.code !== undefined ? ' code=' + res3.code : '')
            }
        }
    } catch (e) { d3 = 'redirect0=ERR ' + String(e).slice(0, 40) }
    out.push(d3)
    // D6 外網直連(測模擬器網路/DNS)
    let d4 = 'direct=?'
    try {
        const res6 = await req('https://rbmn-live.akamaized.net/hls/live/590964/BoRB-AT/master.m3u8', { headers: { 'user-agent': CFG.ua } })
        d4 = 'direct=' + (res6 && res6.content && String(res6.content).indexOf('#EXTM3U') >= 0 ? 'OK' : (res6 && res6.code) || '?')
    } catch (e) { d4 = 'direct=ERR ' + String(e).slice(0, 30) }
    out.push(d4)
    return out
}

// ============ 殼介面 ============
async function init(cfg) {
    try {
        let ext = cfg
        if (cfg && cfg.ext && typeof cfg.ext === 'object') ext = cfg.ext
        else if (cfg && typeof cfg.ext === 'string' && cfg.ext.charAt(0) === '{') {
            try { ext = JSON.parse(cfg.ext) } catch (e) { ext = cfg }   // ★ FM live 把 ext 當字串傳
        }
        if (ext && typeof ext === 'object') {
            for (const k in CFG) {
                if (ext[k] !== undefined && ext[k] !== null) CFG[k] = ext[k]
            }
        }
        if (cfg && typeof cfg === 'object') {
            siteKey = cfg.skey || cfg.siteKey || ''
            const st = parseInt(cfg.stype || cfg.siteType, 10)
            if (!isNaN(st)) siteType = st
        }
        js2Base = null
        console.log('[sweettv] init ok. channels =', CH.length, 'siteType =', siteType)
    } catch (e) {
        console.log('[sweettv] init error:', e)
    }
}

async function live() {
    if (CFG.list) {
        const txt = await httpGet(CFG.list)
        if (txt && /#genre#/.test(txt)) return txt
    }
    const base = await buildJs2Base()
    // 🔧診斷分組:ext.diag=1 時才跑實機自檢(預設關,平時載入更快)
    let lines_diag = []
    if (parseInt(CFG.diag, 10) === 1) {
    try {
        const dg = await diagProbe()
        lines_diag = ['🔧SweetTV診斷,#genre#']
        for (const d of dg) lines_diag.push(String(d).replace(/,/g, ' ') + ',' + (base ? base + 'pervyj-kanal' : 'proxy://sweettv/pervyj-kanal/index.m3u8'))
    } catch (e) {
        lines_diag = ['🔧SweetTV診斷,#genre#', 'diag=ERR ' + String(e).slice(0, 50) + ',' + (base ? base + 'pervyj-kanal' : 'proxy://sweettv/pervyj-kanal/index.m3u8')]
    }
    }
    const mkUrl = base
        ? function (slug) { return base + slug }
        : function (slug) { return 'proxy://sweettv/' + slug + '/index.m3u8' }
    const lines = lines_diag
    const seen = {}
    let cur = null
    for (const ch of CH) {
        const name = String(ch[1]).replace(/,/g, ' ').trim()
        const key = ch[2] + '|' + name
        if (seen[key]) continue
        seen[key] = 1
        if (ch[2] !== cur) {
            lines.push(ch[2] + ',#genre#')
            cur = ch[2]
        }
        lines.push(name + ',' + mkUrl(ch[0]))
    }
    console.log('[sweettv] live() ok, channels =', CH.length)
    return lines.join('\n')
}

// proxy(segments, headers) → 回 JSON 字串 {code, buffer?, content, headers}(h53 契約)
async function proxy(segments, headers) {
    if (!segments || segments.length < 2) {
        return JSON.stringify({ code: 400, content: 'invalid' })
    }
    if (segments[0] !== 'sweettv') {
        return JSON.stringify({ code: 404, content: 'unknown route' })
    }
    const slug = String(segments[1] || '').replace(/[^a-z0-9\-]/gi, '')
    let playid = null
    for (const ch of CH) {
        if (ch[0] === slug) { playid = ch[3]; break }
    }
    if (!slug || !playid) {
        return JSON.stringify({ code: 404, content: 'channel not found: ' + slug })
    }
    try {
        const r = await fetchPlaylist(slug, playid)
        if (r && r.redirect) {
            // 備援:302 交棒(播放器自行跟隨,相對 ts 由播放器以最終簽章網址解析)
            return JSON.stringify({
                code: 302,
                content: '',
                headers: { 'Location': r.redirect }
            })
        }
        if (r && r.body) {
            return JSON.stringify({
                code: 200,
                content: r.body,
                headers: { 'Content-Type': 'application/vnd.apple.mpegurl' }
            })
        }
        return JSON.stringify({ code: 502, content: 'playlist fail' })
    } catch (e) {
        console.log('[sweettv] proxy error:', slug, e)
        return JSON.stringify({ code: 500, content: 'error: ' + e })
    }
}

export function __jsEvalReturn() {
    return {
        init,
        live,
        proxy
    }
}
