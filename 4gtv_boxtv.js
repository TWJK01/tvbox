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
import { Crypto } from 'assets://js/lib/cat.js'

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

const NUMID = {
    '4gtv-4gtv003': '1',
    '4gtv-4gtv001': '2',
    '4gtv-4gtv002': '3',
    '4gtv-4gtv040': '4',
    '4gtv-4gtv041': '6',
    '4gtv-4gtv042': '7',
    'litv-ftv17': '8',
    'litv-ftv16': '9',
    '4gtv-4gtv018': '11',
    '4gtv-4gtv044': '15',
    '4gtv-4gtv004': '16',
    '4gtv-4gtv070': '19',
    '4gtv-4gtv046': '21',
    '4gtv-4gtv047': '22',
    'litv-longturn18': '23',
    'litv-ftv09': '24',
    '4gtv-4gtv049': '25',
    'litv-longturn11': '28',
    '4gtv-4gtv009': '30',
    'litv-ftv13': '31',
    '4gtv-4gtv074': '33',
    '4gtv-4gtv052': '34',
    'litv-longturn14': '36',
    '4gtv-4gtv013': '38',
    '4gtv-4gtv017': '39',
    '4gtv-4gtv011': '40',
    '4gtv-4gtv055': '42',
    'litv-longturn05': '48',
    'litv-longturn07': '50',
    'litv-longturn10': '51',
    'litv-longturn09': '52',
    '4gtv-4gtv077': '57',
    '4gtv-4gtv101': '58',
    '4gtv-4gtv057': '59',
    'litv-ftv15': '60',
    'litv-ftv07': '61',
    '4gtv-4gtv014': '69',
    '4gtv-4gtv082': '78',
    '4gtv-4gtv083': '79',
    '4gtv-4gtv059': '80',
    '4gtv-4gtv061': '82',
    '4gtv-4gtv062': '83',
    '4gtv-4gtv063': '84',
    'litv-ftv10': '85',
    'litv-ftv03': '86',
    '4gtv-4gtv065': '88',
    '4gtv-4gtv035': '93',
    '4gtv-4gtv038': '94',
    'litv-longturn20': '106',
    '4gtv-4gtv043': '107',
    '4gtv-4gtv006': '113',
    '4gtv-4gtv039': '114',
    '4gtv-4gtv058': '116',
    '4gtv-4gtv045': '118',
    '4gtv-4gtv054': '119',
    'litv-longturn03': '121',
    '4gtv-4gtv064': '123',
    '4gtv-4gtv080': '124',
    '4gtv-live208': '139',
    '4gtv-live201': '160',
    '4gtv-live206': '168',
    '4gtv-live207': '169',
    '4gtv-4gtv084': '170',
    '4gtv-4gtv085': '171',
    '4gtv-4gtv034': '172',
    '4gtv-live047': '173',
    '4gtv-live046': '174',
    '4gtv-live121': '175',
    '4gtv-live157': '176',
    '4gtv-live122': '178',
    '4gtv-4gtv053': '179',
    '4gtv-live138': '180',
    '4gtv-live109': '181',
    '4gtv-live110': '182',
    '4gtv-4gtv073': '183',
    '4gtv-4gtv068': '184',
    '4gtv-live105': '185',
    '4gtv-live620': '186',
    '4gtv-live030': '188',
    '4gtv-4gtv079': '189',
    '4gtv-live021': '201',
    '4gtv-live022': '202',
    '4gtv-live024': '204',
    '4gtv-live007': '209',
    '4gtv-live008': '210',
    '4gtv-live023': '212',
    '4gtv-live025': '213',
    '4gtv-live026': '214',
    '4gtv-live027': '215',
    '4gtv-live029': '217',
    '4gtv-live031': '218',
    '4gtv-live032': '219',
    '4gtv-live050': '223',
    '4gtv-live060': '224',
    '4gtv-live069': '225',
    '4gtv-live071': '226',
    '4gtv-4gtv067': '227',
    '4gtv-live089': '229',
    '4gtv-live106': '230',
    '4gtv-live107': '231',
    '4gtv-live130': '235',
    '4gtv-live144': '236',
    '4gtv-live120': '237',
    '4gtv-live006': '244',
    '4gtv-live005': '245',
    '4gtv-live215': '246',
    '4gtv-live012': '249',
    'litv-longturn17': '250',
    '4gtv-live112': '252',
    '4gtv-live403': '254',
    '4gtv-live401': '255',
    '4gtv-live452': '256',
    '4gtv-live413': '257',
    '4gtv-live474': '258',
    '4gtv-live409': '260',
    '4gtv-live417': '261',
    '4gtv-live408': '262',
    '4gtv-live405': '264',
    '4gtv-live404': '265',
    '4gtv-live407': '266',
    '4gtv-live406': '267',
    '4gtv-4gtv075': '268',
    '4gtv-live009': '269',
    '4gtv-live010': '270',
    '4gtv-live014': '273',
    '4gtv-live011': '274',
    '4gtv-live080': '275',
    '4gtv-live410': '276',
    '4gtv-live411': '277',
    '4gtv-live015': '278',
    '4gtv-live016': '279',
    'litv-longturn15': '280',
    'litv-longturn23': '281',
    '4gtv-live017': '282',
    '4gtv-live059': '283',
    '4gtv-live087': '284',
    '4gtv-live088': '285',
    '4gtv-live049': '286',
    '4gtv-live048': '287',
    '4gtv-4gtv016': '288',
    '4gtv-live301': '289',
    '4gtv-live302': '290',
    '4gtv-4gtv072': '291',
    '4gtv-4gtv152': '292',
    '4gtv-4gtv153': '293'
}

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


function genAuth(useTaipeiDate) {
    const head = 'PyPJU25iI2IQCMWq7kblwh9sGCypqsxMp4sKjJo95SK43h08ff+j1nbWliTySSB+N67BnXrYv9DfwK+ue5wWkg=='
    const dec = Crypto.AES.decrypt(
        { ciphertext: Crypto.enc.Base64.parse(head) },
        Crypto.enc.Utf8.parse('ilyB29ZdruuQjC45JhBBR7o2Z8WJ26Vg'),
        { iv: Crypto.enc.Utf8.parse('JUMxvVMmszqUTeKn'), mode: Crypto.mode.CBC, padding: Crypto.pad.Pkcs7 }
    ).toString(Crypto.enc.Utf8)
    const d = new Date(Date.now() + (useTaipeiDate ? 8 * 3600000 : 0))
    const pad = function (n) { return (n < 10 ? '0' : '') + n }
    const date = d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate())
    return Crypto.SHA512(date + dec).toString(Crypto.enc.Base64)
}

function genUuid() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
        const r = Math.random() * 16 | 0
        const v = c === 'x' ? r : (r & 0x3 | 0x8)
        return v.toString(16)
    }).toUpperCase()
}

async function httpText(url, opt) {
    try {
        const res = await req(url, opt || { headers: { 'User-Agent': UA } })
        return res && res.content !== undefined ? String(res.content) : ''
    } catch (e) { return '' }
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

// 向 4GTV API 取真實播放清單,失敗回 null(改用公式生成)
async function fetchRealPlaylist(id) {
    const num = NUMID[id]
    if (!num) return null
    try {
        const variants = [
            { taipei: false, version: '3.2.1', device: 'iOS', ua: '%E5%9B%9B%E5%AD%A3%E7%B7%9A%E4%B8%8A/1 CFNetwork/1568.200.51 Darwin/24.1.0' },
            { taipei: true, version: '3.2.1', device: 'iOS', ua: '%E5%9B%9B%E5%AD%A3%E7%B7%9A%E4%B8%8A/1 CFNetwork/1568.200.51 Darwin/24.1.0' },
            { taipei: true, version: '3.3.4', device: 'iOS', ua: '%E5%9B%9B%E5%AD%A3%E7%B7%9A%E4%B8%8A/1 CFNetwork/1568.200.51 Darwin/24.1.0' },
            { taipei: true, version: '2.9.3', device: 'Android', ua: 'okhttp/3.12.11' },
            { taipei: false, version: '2.9.3', device: 'Android', ua: 'okhttp/3.12.11' }
        ]
        let data = null
        for (const v of variants) {
            const uuid = genUuid()
            const payload = {
                fnCHANNEL_ID: num,
                fsDEVICE_TYPE: 'mobile',
                clsAPP_IDENTITY_VALIDATE_ARUS: { fsVALUE: '', fsENC_KEY: uuid },
                fsASSET_ID: id,
                '4GTV_AUTH': genAuth(v.taipei),
                fsDEVICE: v.device,
                fsVALUE: '',
                fsVERSION: v.version,
                fsENC_KEY: uuid
            }
            const txt = await httpText('https://api2.4gtv.tv/App/GetChannelUrl2', {
                method: 'post',
                headers: {
                    'User-Agent': v.ua,
                    'Content-Type': 'application/json',
                    Accept: '*/*'
                },
                data: JSON.stringify(payload)
            })
            try { data = JSON.parse(txt) } catch (e) { data = null }
            console.log('[4gtv] api try', v.version, v.device, v.taipei ? 'TPE' : 'UTC', data && data.Success, data && data.ErrMessage)
            if (data && data.Success) break
        }
        if (!data || !data.Success) return null
        const urls = data && data.Data && data.Data.flstURLs ? data.Data.flstURLs : []
        let finalUrl = ''
        for (const u of urls) if (String(u).indexOf('cds.cdn.hinet.net') < 0) finalUrl = u
        if (!finalUrl) return null
        if (finalUrl.indexOf('https://4gtvfree-mozai.4gtv.tv') === 0) {
            finalUrl = finalUrl.replace('/index.m3u8?', '/1080.m3u8?')
        }
        // 跟隨 master playlist 到含 .ts 的那層
        let url = finalUrl
        for (let depth = 0; depth < 4; depth++) {
            const body = await httpText(url, { headers: { 'User-Agent': 'okhttp/3.12.11' } })
            if (!body || body.indexOf('#EXTM3U') < 0) return null
            if (body.indexOf('.ts') >= 0) {
                return body.split(/\r\n|\n|\r/).map(function (line) {
                    const t = line.trim()
                    if (t === '' || t.charAt(0) === '#') return line
                    let seg = absUrl(url, t)
                    seg = seg.replace('video=2000000', 'video=6000000')
                        .replace('video=2936000', 'video=5936000')
                        .replace('video=3000000', 'video=6000000')
                        .replace('avc1_2000000=3', 'avc1_6000000=1')
                        .replace('avc1_2000000=6', 'avc1_6000000=1')
                        .replace('avc1_2936000=4', 'avc1_6000000=5')
                        .replace('avc1_3000000=3', 'avc1_6000000=1')
                    return segUrl(seg)
                }).join('\n') + '\n'
            }
            const lines = body.split(/\r\n|\n|\r/).map(function (l) { return l.trim() }).filter(function (l) { return l && l.charAt(0) !== '#' })
            if (!lines.length) return null
            url = absUrl(url, lines[lines.length - 1])
        }
        return null
    } catch (e) {
        console.log('[4gtv] api playlist fail:', String(e && e.message || e))
        return null
    }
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
        if (!/^https?:\/\//.test(u)) {
            return JSON.stringify({ code: 403, content: 'not allowed' })
        }
        return await proxySeg(u)
    }
    const id = segs[1] || ''
    if (!id) return JSON.stringify({ code: 400, content: 'bad id' })
    await ensurePBase()
    const real = await fetchRealPlaylist(id)
    return JSON.stringify({
        code: 200,
        content: real || buildPlaylist(id),
        headers: { 'Content-Type': 'application/vnd.apple.mpegurl' }
    })
}

export function __jsEvalReturn() {
    return { init: init, live: live, proxy: proxy }
}
