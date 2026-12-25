// hd.rip 影視殼直播爬蟲 v6 (type 3 live, 2026-12-25)
// - hd.rip 全站(API/m3u8/.ts)受 Cloudflare 人機驗證保護:須帶 cf_clearance + 同UA + 同IP
// - 自動驗證:讀殼 in-app WebView 的 CookieManager(getCookie)取 cf_clearance/hdrip_s;
//   沒有就 openWeb('https://hd.rip/') 開驗證頁(約15~30秒自動通過→按返回),UA 用 getUserAgent()
// - v6 修復(BOXTV 播放失敗):
//   1) 無 js2Proxy 的殼,分段改走 proxy://hdrip/s/<id>/<url> 仍由 JS 代理(不再裸連 .ts 被 403)
//   2) ext.diag=1(預設開)在列表加 🔧診斷 群組,免 log 顯示 殼能力/cookie/驗證狀態
//   3) stream_denied 時 askVerify(true) 重開驗證頁自癒;config 失敗重試節流 60s
// - ext 可覆蓋: ua / list / ttl / refresh / base / cf / ck / bases / diag
// 本檔必須 < 32768 bytes;live.json {"name":"hd.rip(js)","type":3,"api":"./js/hdrip_live.js","ext":{}}
const CFG = {
    base: 'https://hd.rip',
    ua: '',
    list: '',
    ttl: 3540,
    refresh: 1800,
    cf: '',
    ck: '',
    bases: [],
    diag: 1
}

let siteKey = ''
let siteType = '3'
let cookie = ''
let cookieAt = 0
let cookieFetching = null
let shellUa = ''
let pBase = null
let verifyAt = 0
const urlCache = {}
const deadUntil = {}
const emptyCount = {}
let chList = null
let chListAt = 0
let confOk = false

// UA 必須與 WebView 一致(cf_clearance 綁 UA+IP)
function uaNow() {
    if (CFG.ua) return CFG.ua
    if (!shellUa) {
        try { if (typeof getUserAgent === 'function') shellUa = String(getUserAgent() || '') } catch (e) {}
    }
    return shellUa || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
}

// 挑戰頁識別
function isChl(code, txt) {
    if (code !== 403 && code !== 503) return false
    return /Just a moment|challenge-platform|__cf_chl|cf-mitigated|cf_chl_opt|turnstile|Verifying you are human|正在執行安全驗證/i.test(txt) || txt.length > 512
}

// 殼的 WebView CookieManager(含 HttpOnly 的 cf_clearance)
function webCk() {
    try {
        if (typeof getCookie === 'function') {
            const c = String(getCookie(CFG.base + '/') || '')
            if (c.indexOf('cf_clearance=') >= 0) return c
        }
    } catch (e) {}
    return ''
}

function askVerify(force) {
    try {
        if (typeof openWeb === 'function' && (force || Date.now() - verifyAt > 90000)) {
            if (openWeb(CFG.base + '/', '')) {
                verifyAt = Date.now()
                console.log('[hdrip] openWeb verify page')
                return true
            }
        }
    } catch (e) {}
    return false
}

function cfMsg(opened) {
    return opened
        ? 'Cloudflare 人機驗證：已開啟驗證頁，請等候約 15~30 秒至網頁載入完成後按返回鍵，再點選頻道播放。'
        : 'Cloudflare 人機驗證未通過：請在驗證頁等候載入完成後返回再點選頻道；或於 ext.ck 填入瀏覽器 Cookie。'
}

async function ensureCookie(force) {
    if (!force && cookie && Date.now() - cookieAt < 60000) return
    if (cookieFetching) { await cookieFetching; return }
    cookieFetching = (async () => {
        try {
            const w = webCk()
            if (w) { cookie = w; cookieAt = Date.now(); return }
            const parts = []
            if (CFG.cf) {
                const v = String(CFG.cf).trim().replace(/^cookie\s*:\s*/i, '')
                parts.push(v.indexOf('=') > 0 ? v : 'cf_clearance=' + v)
            }
            if (CFG.ck) {
                String(CFG.ck).replace(/^\s*cookie\s*:/i, '').split(/;\s*/).forEach(function (p) {
                    if (p && p.indexOf('=') > 0) parts.push(p.trim())
                })
            }
            if (parts.length) { cookie = parts.join('; '); cookieAt = Date.now(); return }
            if (cookie && !force) cookieAt = Date.now()
        } catch (e) {
            console.log('[hdrip] cookie error:', String(e && e.message || e))
        }
    })()
    try { await cookieFetching } finally { cookieFetching = null }
}

// 單次請求:bin=true 取二進位(buffer:2 → base64)
async function g1(url, acc, bin) {
    const h = { 'user-agent': uaNow(), referer: CFG.base + '/', accept: acc || '*/*' }
    if (cookie) h.cookie = cookie
    let res = null
    try { res = await req(url, bin ? { headers: h, buffer: 2 } : { headers: h }) } catch (e) { res = null }
    const code = res && res.code
    const txt = res && res.content !== undefined ? String(res.content) : ''
    if (!bin && isChl(code, txt)) {
        const e = new Error('cf_challenge')
        e.code = code
        throw e
    }
    return { code: code, text: txt }
}

async function httpGet(url, headers) {
    try {
        const r = await g1(url, headers && headers.accept)
        return r.text
    } catch (e) {
        console.log('[hdrip] get fail:', String(url).slice(0, 60), String(e && e.message || e))
        return ''
    }
}

const PG = { last: 0, stamps: [], coolUntil: 0, MIN_GAP: 2500, WIN_MS: 600000, MAX_IN_WIN: 24 }

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms) }) }

async function pgGate() {
    const now = Date.now()
    if (now < PG.coolUntil) throw new Error('rate_limited:' + Math.ceil((PG.coolUntil - now) / 1000))
    const keep = []
    for (let i = 0; i < PG.stamps.length; i++) if (now - PG.stamps[i] < PG.WIN_MS) keep.push(PG.stamps[i])
    PG.stamps = keep
    if (PG.stamps.length >= PG.MAX_IN_WIN) {
        PG.coolUntil = now + 300000
        throw new Error('rate_limited:300')
    }
    const gap = now - PG.last
    const wait = (gap < 0 || gap > PG.MIN_GAP) ? 0 : PG.MIN_GAP - gap
    PG.last = now + wait
    PG.stamps.push(PG.last)
    if (wait > 0) await sleep(wait)
}

const GROUPS = ['🇭🇰香港', '🇲🇴澳門', '🇹🇼台灣', '🇨🇳中國', '🌏海外', '🎬電影', '⚽體育', '🎠兒童', '🎭戲劇', '📰新聞', '🧭知識', '🎵音樂', '📺綜合']
const RULES = [
    [/體育|体育|運動|运动|高球|網球|网球|英超|賽馬|赛马|Sport|ESPN|beIN|TSN[0-9]|DAZN|NBA|大聯盟|足球|WBC|Fight|紅牛|红牛|Cricket|Racing|Premier|getwin|智林|甘霖|時尚運動|SKY_|Sky_/i, 6],
    [/卡通|少兒|兒童|親子|Kids|Nick|哆啦|幼幼|動漫|Animax|CARTOONITO|CBeebies|夢工廠|小公視|哈哈/i, 7],
    [/電影|影劇|爆谷|星影|HBO|CINEMAX|龍祥|CATCHPLAY|AMC|MCE|KIX|CinemaWorld|邵氏|好萊烏|Thrill|ROCK ?Action|經典電影|CHC|洋片|天映|Warner|Studio|PopC|Cinema/i, 5],
    [/新聞|News|NEWS|財經|商業|Bloomberg|CNBC|半島|CNA|資訊|鳳凰|FRANCE/i, 9],
    [/Discovery|BBC|History|Love Nature|動物星球|CI 罪案|Magellan|紀實|CNEX|達文西|SMART知識|科學|地理|歷史|知識|English|英語|旅遊|LUXE|HGTV|居家|幸福空間|生活|時尚|PET CLUB|寵物/i, 10],
    [/Music|音樂|Urban|Mezzo|CLASSICA|灣聲|金曲|MTV|EYT/i, 11],
    [/tvN|日韓|日本|KMTV|武俠|話當年|千禧|戲劇|戲曲|布袋戲|豬哥亮|重溫經典|綜藝|識食|識嘆|娛樂|華劇|劇集|Entertainment|EXTREME|INULTRA/i, 8],
    [/美加|北美|歐州|英國|马来|新加坡|美洲|超視|亞洲|中旺/i, 4],
    [/澳門|Macau|新媒體/i, 1],
    [/人間衛視/i, 2],
    [/香港國際衛視/i, 0],
    [/CCTV|卫视|衛視|廣東|深圳|廣州|珠江|大灣區|東方|嘉佳|嶺南|五星|壹新聞|爱奇艺|中国|重庆|天津|江苏|江西|安徽|浙江|海南|河南|河北|贵州|四川|云南|山东|山西|甘肃|吉林|辽宁|陕西|黑龙江|内蒙古|西藏|青海|宁夏|新疆|厦门|兵团|延边|海峡|北京|湖南|湖北|东南/i, 3],
    [/TVB|翡翠|明珠|無綫|Viu|HOY|hoy|RTHK|Now|港|香港|myTV|创世/i, 0],
    [/台視|中視|華視|民視|公視|三立|東森|中天|TVBS|緯來|八大|龍華|靖天|靖洋|博斯|愛爾達|年代|非凡|鏡新聞|JET|寰宇|采昌|人間|大愛|好消息|生命|原住民|車迷|滾動力|麥卡貝|空中|momo|MyVideo|Hami|曼迪|金光|台灣|華藝|EVE/i, 2]
]
function categorize(name) {
    const n = String(name || '')
    for (let i = 0; i < RULES.length; i++) if (RULES[i][0].test(n)) return RULES[i][1]
    return 12
}

// 內建頻道表(2026-12-10 取自 config.php ver=1796885910,419 台)
// 緊湊格式: id,name,group[,extraLine...]  以 ; 分條 , 分欄
const TBL = "808,TVB星河(粵),0;809,TVB星河(國),0;962,创世电视,0;961,MYTV粤语片,0;960,MYTV华语剧,0;762,TVB煲劇,0;957,RTHK31,0;959,TVB翡翠剧集,0;763,TVB劇場,0;807,TVBE,0;785,hoy78,0;784,HOY76,0;797,Now紫金,0;786,RTHK32,0;783,ViuTV6,0;779,香港國際衛視,0;775,TVB翡翠,0,1157;782,ViuTV,0;780,香港面包臺,0;955,TVB1,0;747,TVB Plus,0,1159;777,TVB_Plus,0;744,翡翠臺,0;743,翡翠臺(4K),0;954,TVBJ1,0;956,HOY77,0;953,TVB明珠,0;988,黃金翡翠台,0;756,myTV TVB FREE,0;757,myTV TVB 18臺,0;823,新媒體C+,1;817,澳門Macau,1;847,TVBSHD,2;1001,人間衛視,2;848,TVBS精采,2;1002,大愛電視,2;849,TVBS歡樂,2;829,JET綜合,2;1253,東森綜合,2;998,生命電視,2;842,華視,2;1247,八大第壹,2;843,民視,2;845,台視,2;846,中視,2;839,LIVE三立,2;844,公視,2;855,靖天綜合,2;879,東森中國,2;881,三立臺灣,2;878,八大娱乐,2;876,八大精彩,2;877,八大綜合,2;882,三立綜合,2;892,博斯無限二,2;893,緯來綜合,2;891,博斯無限,2;883,三立都會,2;889,博斯魅力,2;971,爱奇艺,2;861,靖天育樂,2;973,原住民電視,2;857,靖天歡樂,2;974,車迷TV,2;894,緯來育樂,2;871,民視台灣,2;872,民視第一,2;868,龍華經典,2;863,靖天國際,2;867,龍華偶像,2;976,滾動力rollor,2;1129,台視綜合,2;1136,華藝中文,2;1114,愛爾達綜合,2;1133,中視經典,2;1134,momo綜合,2;1130,中視菁采,2;1131,靖天中文,2;1265,中天綜合,2;1005,好消息2,2;1003,大愛二台,2;1004,好消息,2;1029,宁夏卫视,3;1028,青海卫视,3;1035,海峡卫视,3;1193,CCTV7國防軍事,3;1031,厦门卫视,3;1032,兵团卫视,3;1033,延边卫视,3;1194,CCTV8電視劇,3;1030,新疆卫视,3;1195,CCTV9記錄,3;1225,東方衛視,3;1226,東南衛視,3;1223,湖南衛視,3;1224,湖北衛視,3;1232,廣東經濟,3;1234,廣東民生,3;1230,廣東影視,3;1231,廣東4K高清版,3;1222,北京衛視,3;1189,CCTV4中文國際,3;1220,廣東衛視,3;1218,CCTV-央視文化精品,3;1219,CCTV-衛生健康,3;1162,大灣區衛視,3;1221,深圳衛視,3;1186,CCTV1綜合,3;1160,廣東珠江,3,1228;1027,西藏卫视,3;1011,安徽卫视,3;1012,浙江卫视,3;1010,江西卫视,3;1205,CCTV-4K高清,3;1015,河北卫视,3;1016,贵州卫视,3;1013,海南卫视,3;1014,河南卫视,3;1204,CCTV-4中文國際歐洲,3;1007,天津卫视,3;1198,CCTV12社會與法,3;1196,CCTV10科教,3;1006,重庆卫视,3;1008,广西卫视,3;1009,江苏卫视,3;1202,CCTV16奧林匹克,3;1203,CCTV17農業農村,3;1017,四川卫视,3;1212,CCTV-兵器科技,3;1215,CCTV-央視臺球,3;1023,辽宁卫视,3;1024,陕西卫视,3;1025,黑龙江卫视,3;1026,内蒙古卫视,3;1216,CCTV-電視指南,3;966,中国电影,3;1022,吉林卫视,3;1207,CCTV-懷舊劇場,3;1208,CCTV-第壹劇場,3;1018,云南卫视,3;1206,CCTV-8K高清,3;1020,山西卫视,3;1021,甘肃卫视,3;1019,山东卫视,3;1209,CCTV-風雲劇場,3;1239,深圳都市,3;1240,深圳電視劇,3;769,東森超視,4;898,中天亞洲,4;748,亞洲劇臺,4;767,中旺電視,4;770,TVBS亞洲,4,826;768,東森美洲,4;1165,TVB翡翠(歐州),4;1164,TVB翡翠(美加西),4;1163,TVB翡翠(美加東),4;745,翡翠臺(新加坡),4;952,TVB翡翠(马来),4;1166,TVB翡翠(英國),4;814,天映頻道2,5;1258,緯來電影,5;813,天映頻道,5;812,天映經典2,5;1252,東森電影,5;1254,東森洋片,5;865,龍華洋片,5;860,靖天電影,5;874,民視影劇,5;870,龍華電影,5;984,電影原聲CMusic,5;1251,好萊烏電影,5;858,靖天映畫,5;982,CinemaWorld,5;753,Thrill,5;752,美亞電影臺,5;755,PopC,5;754,天映經典頻道,5;1132,CATCHPLAY電影,5;1273,Now爆谷,5;1274,Now星影,5;1192,CCTV6電影,5;1140,Warner TV,5;791,Now星影(國),5;790,Now星影(粵),5;905,KIX電影,5;792,Now爆谷(國),5;789,Now爆谷(粵),5;1036,CHC动作电影,5;1116,愛爾達影劇,5;1261,CINEMAX,5;1263,龍祥電影,5;902,amc電影,5;917,邵氏武侠,5;913,HBOSignature,5;899,采昌影劇,5;904,FGM_gold電影,5;916,邵氏电影,5;903,MCE電影,5;915,HBO family,5;910,經典電影,5;912,HBO_HD,5;907,ROCKAction,5;914,HBOHits,5;1085,Sky_sports+,6;1098,TRACE Sport Stars,6;771,英超2,6;1094,NBATV,6;1095,RED BULL TV 红牛极限运动,6;1086,Sky_Tennis,6;1097,getwin sport運動,6;800,NowSports2,6;799,NowSports1,6;1102,MyVideo體育,6;801,NowSports3,6;798,Now英超,6;1101,甘霖體育,6;1100,智林體育,6;796,Now體育,6;1103,DAZN體育,6;1084,beIN SPORTS NBA （MSG_NBA）,6;1072,TSN5,6;1073,欧洲体育1,6;1071,TSN4,6;1069,TSN2,6;1070,TSN3,6;1079,Sky_Mix,6;1080,Sky_Cricket,6;1077,ESPN2,6;1074,欧洲体育2,6;1076,ESPN,6;1082,SKY_PREMIER_LEAGUE,6;1081,Sky_MainEvent,6;1268,有線18賽馬,6;765,TVB Sports,6;1083,Sky_Racing,6;1067,beINSports XTRA,6;1068,TSN1,6;1063,TNTSports4,6;1061,TNTSports2,6;1062,TNTSports3,6;1108,Hami大聯盟1,6;947,SkySportsFootball,6;944,TNTSports1,6;888,博斯高球二,6;890,博斯網球,6;1125,愛爾達體育MAX4,6;1124,愛爾達體育MAX3,6;943,FightSports,6;1241,五星體育,6;1211,CCTV-風雲足球,6;885,博斯運動一,6;886,博斯運動二,6;805,NowSports7,6;1276,Now英超720,6;1191,CCTV5+體育賽事,6;887,博斯高球一,6;1190,CCTV5體育,6;1217,CCTV-高爾夫網球,6;1123,愛爾達體育MAX2,6;1113,Hami體育2,6;1112,Hami體育1,6;1118,愛爾達體育1,6;1117,愛爾達寵物運動,6;819,澳門體育,6;1227,廣東體育,6;1109,Hami大聯盟2,6;1111,Hami WBC1,6;1110,Hami足球1,6;897,緯來體育,6,1257;1119,愛爾達體育2,6;1121,愛爾達體育4,6;1120,愛爾達體育3,6;993,GINX Esports TV,6,1099;1122,愛爾達體育MAX1,6;992,時尚運動X,6;751,TVB少兒,7;919,BBC_CBeebies,7;921,Nick Jr.兒童,7;918,Animaxa動漫,7;1139,CARTOONITO,7;1137,CN卡通頻道,7;1229,廣東少兒,7;852,靖天卡通,7;928,哆啦A夢,7;1235,嘉佳卡通,7;827,哈哈台,7;1200,CCTV14少兒,7;853,靖洋卡通,7;1256,東森幼幼,7;864,龍華卡通,7;923,DreamWorks 夢工廠動畫,7;925,經典卡通,7;924,MOMO親子,7;922,Nickelodeon,7;1264,小公視,7;926,精選動漫,7;859,靖天戲劇,8;1270,Now 華劇臺,8;884,三立戲劇,8;862,靖天日本,8;980,金光布袋戲,8;869,龍華戲劇,8;854,靖洋戲劇,8;750,戲曲臺,8;977,INULTRA,8;906,TVN,8;958,TVB千禧经典,8;1188,CCTV3綜藝,8;909,ROCK X EXTREME,8;908,ROCK Entertainment,8;875,民視綜藝,8;1236,嶺南戲曲,8;968,豬哥亮歌廳秀,8;951,TVB黄金华剧,8;1141,麥卡貝綜藝,8;866,龍華日韓,8;900,公視戲劇,8;811,TVB武俠(國),8;816,重溫經典,8;759,TVB識食,8;820,澳門綜藝,8;764,TVB話當年,8;760,TVB識嘆,8;1266,中天娛樂,8;810,TVB武俠(粵),8;901,台灣戲劇,8;1115,愛爾達日韓,8;895,緯來戲劇,8;1201,CCTV15戲曲,8;1249,EVE戲劇,8;920,曼迪日本,8;1269,Viu劇集,8;1255,東森戲劇,8;1197,CCTV11戲曲,8;896,緯來日本,8;1244,壹新聞,9;1187,CCTV2財經,9;1233,廣東新聞,9;1167,TVB無線新聞(北美),9;1238,廣州新聞,9;1199,CCTV13新聞,9;972,寰宇財經,9;831,中視新聞,9;832,華視新聞,9;970,第1商業,9;740,鳳凰中文,9,772;985,CNBC Asia,9;986,CNA新聞,9;830,中天新聞,9,1279;828,年代新聞,9,841;833,鏡新聞,9;840,三立INEWS,9;838,TVBS新聞,9;880,東森財經,9;856,靖天資訊,9;837,寰宇新聞台灣,9;834,東森新聞,9;969,台視財經,9;836,民視新聞,9;835,寰宇新聞,9;825,澳門資訊,9;1135,非凡商業,9;766,東森新聞(美),9;1127,三立新聞,9;1128,非凡新聞,9;749,娛樂新聞臺,9;741,鳳凰資訊,9,773;1147,BBC_NEWS,9;746,無綫新聞臺,9;742,鳳凰香港,9,774,1267;994,Bloomberg TV,9;995,半島國際新聞,9;991,FRANCE24,9;989,FOX NEWS,9;788,Now財經,9,1272;776,TVB無線新聞,9,1158;1126,臺視新聞,9;778,TVB娛樂新聞,9;787,Now新聞,9,1271;932,Love Nature,10;930,影迷數位紀實,10;931,CNEX視納華仁紀實,10;929,達文西頻道,10;1250,EVE旅遊,10;1278,法國時尚,10;873,民視旅遊,10;933,History 歷史,10;981,TV5MOND生活時尚,10;997,SMART知識,10;1213,CCTV-世界地理,10;967,PET CLUB TV,10;1214,CCTV-女性時尚,10;1138,空中英語教室,10;1145,Discovery DMAX,10;1146,Discovery EVE,10;1144,Discovery科學 SCI,10;1142,HGTV居家樂活頻道,10;1143,Discovery Asia,10;950,TVB生活,10;938,CI 罪案偵查頻道,10;939,亞洲旅遊,10;934,MagellanTV,10;935,BBC_Earth,10;936,BBC Lifestyle,10;937,動物星球,10;941,幸福空間居家,10;942,LUXE TV,10;948,ELTV生活英語,10;949,LiveABC互動英語,10;940,愛爾達生活旅遊,10;758,TVB EYT,11;964,TVB-金曲,11;761,TVB Music,11;978,韓國娛樂KMTV,11;990,Mezzo Live,11;987,TRACE Urban,11;1210,CCTV-風雲音樂,11;1000,灣聲線上音樂廳,11;999,CLASSICA 古典樂,11"

const BUILTIN = {}
TBL.split(';').forEach(function (row) {
    const p = row.split(',')
    if (p.length < 3) return
    const id = p[0] * 1
    const lines = [id]
    for (let k = 3; k < p.length; k++) lines.push(p[k] * 1)
    BUILTIN[id] = { id: id, name: p[1], g: p[2] * 1, lines: lines }
})

async function apiPlay(id) {
    await pgGate()
    const r = await g1(CFG.base + '/api/play.php?id=' + id, 'application/json,*/*')
    if (r.code === 429) {
        PG.coolUntil = Date.now() + 120000
        throw new Error('rate_limited:120')
    }
    const txt = r.text
    if (txt.indexOf('upstream_busy') >= 0) {
        let retry = 30
        try { retry = parseInt(JSON.parse(txt).retry, 10) || 30 } catch (e) {}
        throw new Error('upstream_busy:' + retry)
    }
    try { return JSON.parse(txt) } catch (e) { return null }
}

async function fetchStreamUrl(lid) {
    const key = 'i' + lid
    const c = urlCache[key]
    if (c && Date.now() < c.exp) return c
    if (!cookie) await ensureCookie()
    let j = await apiPlay(lid)
    const err = j && j.error ? String(j.error) : ''
    if (err === 'stream_denied' || err === 'no_session' || err === 'session_expired') {
        await ensureCookie(true)
        if (!webCk() && !CFG.cf && !CFG.ck) askVerify(true)
        j = await apiPlay(lid)
    } else if (err === 'not found' || err === 'not_found') {
        throw new Error('not_found')
    }
    if (!j || !j.url) throw new Error('api fail')
    const ttl = Math.min(CFG.ttl, (j.sig_ttl ? parseInt(j.sig_ttl, 10) : 3600) - 60)
    const entry = { url: j.url, exp: Date.now() + Math.max(60, ttl) * 1000 }
    urlCache[key] = entry
    return entry
}

function absUrl(base, uri) {
    if (/^https?:\/\//i.test(uri) || uri.indexOf('data:') === 0) return uri
    const m = base.match(/^([a-z][a-z0-9+.\-]*):\/\/([^\/?#]+)([^?#]*)/i)
    if (!m) return uri
    if (uri.indexOf('//') === 0) return m[1] + ':' + uri
    if (uri.charAt(0) === '/') return m[1] + '://' + m[2] + uri
    const dir = m[3] ? m[3].replace(/\/[^\/]*$/, '/') : '/'
    let u = dir + uri
    u = u.replace(/[^\/]+\/\.\.\//g, '')
    return m[1] + '://' + m[2] + u
}

// 分段/金鑰改寫成本地代理 URL(殼單次 URL decode 後由 proxy() 再 decodeURIComponent)
// v6:無 js2Proxy 的殼(如 BOXTV)改走 proxy:// 形式,仍由 proxy() 代抓,避免播放器裸連 .ts 被 403
function segUrl(u, lid) {
    if (!/^https?:/i.test(u)) return u
    const body = 's/' + lid + '/' + encodeURIComponent(encodeURIComponent(u))
    if (pBase) return pBase + body
    return 'proxy://hdrip/' + body
}

function rewritePlaylist(body, baseUrl, lid) {
    return body.split(/\r\n|\n|\r/).map(function (line) {
        const t = line.trim()
        if (t === '') return line
        if (t.charAt(0) === '#') {
            if (/^#EXT-X-KEY/i.test(t) && /METHOD=NONE/i.test(t)) return line
            return line.replace(/URI="([^"]+)"/gi, function (m0, u) {
                return 'URI="' + segUrl(absUrl(baseUrl, u), lid) + '"'
            })
        }
        return segUrl(absUrl(baseUrl, t), lid)
    }).join('\n') + '\n'
}

function hasSegments(body) {
    return body.indexOf('#EXTINF') >= 0 || /URI="/i.test(body)
}

async function streamState(lid) {
    try {
        const r = await g1(CFG.base + '/api/stream-state.php?id=' + lid, 'application/json,*/*')
        const j = JSON.parse(r.text)
        return j && j.s ? String(j.s) : ''
    } catch (e) {
        return ''
    }
}

async function getPlaylist(chan) {
    for (let i = 0; i < chan.lines.length; i++) {
        const lid = chan.lines[i]
        if (deadUntil[lid] && Date.now() < deadUntil[lid]) continue
        try {
            let s = await fetchStreamUrl(lid)
            let body = (await g1(s.url, 'application/vnd.apple.mpegurl,*/*')).text
            if (body.indexOf('#EXTM3U') < 0) {
                delete urlCache['i' + lid]
                s = await fetchStreamUrl(lid)
                body = (await g1(s.url, 'application/vnd.apple.mpegurl,*/*')).text
            }
            if (body.indexOf('#EXTM3U') >= 0 && hasSegments(body)) {
                emptyCount[lid] = 0
                return rewritePlaylist(body, s.url, lid)
            }
            if (body.indexOf('#EXTM3U') >= 0) {
                const st = await streamState(lid)
                console.log('[hdrip] line', lid, 'empty state=', st)
                if (st === 'dead' || st === 'unsupported') {
                    deadUntil[lid] = Date.now() + 600000
                    emptyCount[lid] = 0
                    continue
                }
                let n = 0
                while (n < 3 && body.indexOf('#EXTM3U') >= 0 && !hasSegments(body)) {
                    await sleep(900)
                    n++
                    body = (await g1(s.url, 'application/vnd.apple.mpegurl,*/*')).text
                }
                if (body.indexOf('#EXTM3U') >= 0 && hasSegments(body)) {
                    emptyCount[lid] = 0
                    return rewritePlaylist(body, s.url, lid)
                }
                emptyCount[lid] = (emptyCount[lid] || 0) + 1
                if (emptyCount[lid] > 30) {
                    deadUntil[lid] = Date.now() + 300000
                    emptyCount[lid] = 0
                    continue
                }
                return rewritePlaylist(body, s.url, lid)
            }
            delete urlCache['i' + lid]
            deadUntil[lid] = Date.now() + 300000
        } catch (e) {
            const msg = String(e && e.message || e)
            if (msg.indexOf('rate_limited:') === 0 || msg.indexOf('upstream_busy:') === 0) throw e
            if (msg.indexOf('cf_challenge') === 0) throw e
            if (msg.indexOf('not_found') >= 0) throw e
            console.log('[hdrip] line', lid, 'fail:', msg)
            delete urlCache['i' + lid]
            deadUntil[lid] = Date.now() + 600000
        }
    }
    return null
}

async function fetchConfig() {
    const r = await g1(CFG.base + '/api/config.php', 'application/json,*/*')
    try {
        const j = JSON.parse(r.text)
        if (j && j.channels && j.channels.length) return j
    } catch (e) {}
    return null
}

function fromConf(j) {
    const list = []
    for (let i = 0; i < j.channels.length; i++) {
        const c = j.channels[i]
        if (c.ok === 0) continue
        const b = BUILTIN[c.id]
        list.push({
            id: c.id,
            name: String(c.name || (b ? b.name : c.id)),
            g: b ? b.g : categorize(c.name),
            lines: (c.ids && c.ids.length) ? c.ids.slice() : [c.id]
        })
    }
    return list
}

async function ensureChList() {
    // confOk=false 且已取得 cookie 時不節流:驗證通過回來要立即刷新成官網清單
    if (chList && Date.now() - chListAt < CFG.refresh * 1000 && (confOk || !cookie)) return
    let j = null
    try { j = await fetchConfig() } catch (e) { console.log('[hdrip] config:', String(e && e.message || e)) }
    if (j) {
        const list = fromConf(j)
        if (list.length) {
            chList = list
            chListAt = Date.now()
            confOk = true
            console.log('[hdrip] config list ok,', list.length, 'channels')
            return
        }
    }
    if (!chList) {
        chList = []
        for (const id in BUILTIN) chList.push(BUILTIN[id])
        chListAt = Date.now()
        confOk = false
        console.log('[hdrip] builtin list,', chList.length, 'channels')
    } else {
        chListAt = Date.now()
    }
}

async function ensurePBase() {
    if (!pBase) {
        try {
            if (typeof js2Proxy === 'function') pBase = await js2Proxy(true, siteType, siteKey, 'hdrip/', {})
        } catch (e) { pBase = null }
    }
    return pBase
}

async function init(cfg) {
    try {
        let ext = cfg
        if (cfg && cfg.ext !== undefined && cfg.ext !== null) ext = cfg.ext
        if (typeof ext === 'string' && ext) {
            try {
                const o = JSON.parse(ext)
                if (o && typeof o === 'object') ext = o
            } catch (e) { console.log('[hdrip] ext 不是合法 JSON，已忽略') }
        }
        if (ext && typeof ext === 'object') {
            for (const k in CFG) if (ext[k] !== undefined && ext[k] !== null) CFG[k] = ext[k]
        }
        if (cfg && typeof cfg === 'object') {
            siteKey = cfg.skey || cfg.siteKey || ''
            siteType = cfg.stype || cfg.siteType || '3'
        }
        cookie = ''
        cookieAt = 0
        shellUa = ''
        pBase = null
        console.log('[hdrip] init v5 base=', CFG.base)
    } catch (e) {
        console.log('[hdrip] init error:', String(e && e.message || e))
    }
}

async function live() {
    if (CFG.list) {
        const txt = await httpGet(CFG.list, { accept: 'text/plain,*/*' })
        if (txt && /#genre#/.test(txt)) return txt
    }
    await ensureCookie()
    if (!cookie) askVerify()
    if (CFG.bases && CFG.bases.length) {
        for (let i = 0; i < CFG.bases.length; i++) {
            const b = String(CFG.bases[i]).replace(/\/+$/, '')
            const save = CFG.base
            CFG.base = b
            let j = null
            try { j = await fetchConfig() } catch (e) {}
            if (j) {
                const list = fromConf(j)
                if (list.length) {
                    chList = list
                    chListAt = Date.now()
                    confOk = true
                    console.log('[hdrip] mirror ok', b)
                    break
                }
            }
            CFG.base = save
        }
    }
    await ensureChList()
    const base = await ensurePBase()
    const mkUrl = base
        ? function (id) { return base + id }
        : function (id) { return 'proxy://hdrip/' + id + '/index.m3u8' }
    const byGroup = {}
    const seen = {}
    for (const ch of chList) {
        if (!byGroup[ch.g]) byGroup[ch.g] = []
        let name = String(ch.name).replace(/,/g, ' ').trim()
        const key = ch.g + '|' + name
        if (seen[key]) name = name + ' (' + ch.id + ')'
        seen[key] = 1
        byGroup[ch.g].push(name + ',' + mkUrl(ch.id))
    }
    const lines = []
    for (let g = 0; g < GROUPS.length; g++) {
        if (!byGroup[g] || !byGroup[g].length) continue
        lines.push(GROUPS[g] + ',#genre#')
        for (const l of byGroup[g]) lines.push(l)
    }
    console.log('[hdrip] live ok, channels =', chList.length, 'cf =', cookie ? 'ok' : 'need-verify')
    if (CFG.diag) {
        const cap = (typeof getCookie === 'function' ? 'ck✓' : 'ck✗') + (typeof getUserAgent === 'function' ? ' ua✓' : ' ua✗') +
            (typeof openWeb === 'function' ? ' web✓' : ' web✗') + (typeof js2Proxy === 'function' ? ' js2✓' : ' js2✗')
        const ua = String(uaNow())
        lines.push('🔧診斷,#genre#')
        lines.push('🔧cf=' + (cookie ? 'ok' : '需驗證') + ' ' + cap + ' 表=' + (confOk ? '官網' + chList.length + '台' : '內建419') +
            ' seg=' + (pBase ? 'js2' : 'proxy://') + ',' + mkUrl(775))
        lines.push('🔧ua=' + ua.slice(0, 60) + (ua.length > 60 ? '…' : '') + ',' + mkUrl(775))
        lines.push('🔧測試播放:鳳凰中文(775) 點我,' + mkUrl(775))
    }
    return lines.join('\n')
}

// 分段代理:以殼 req(buffer:2→base64) 帶 cookie/UA 抓 .ts/金鑰,再 buffer:2 回給殼解碼
async function proxySeg(u) {
    try {
        if (!cookie) await ensureCookie()
        const r = await g1(u, '*/*', true)
        if (r.code === 200 && r.text) {
            const ct = /\.ts(\?|$)/i.test(u) ? 'video/mp2t' : (/\.m4s(\?|$)/i.test(u) ? 'video/iso.segment' : 'application/octet-stream')
            return JSON.stringify({ code: 200, buffer: 2, content: r.text, headers: { 'Content-Type': ct } })
        }
        if (r.code === 403 || r.code === 503) {
            cookie = ''
            cookieAt = 0
            askVerify()
            return JSON.stringify({ code: 503, content: 'cf challenge on segment' })
        }
        console.log('[hdrip] seg fail code=', r.code, String(u).slice(0, 80))
        return JSON.stringify({ code: 502, content: 'seg fail ' + r.code })
    } catch (e) {
        console.log('[hdrip] seg err:', String(e && e.message || e))
        return JSON.stringify({ code: 502, content: 'seg error' })
    }
}

async function proxy(segments, headers) {
    if (!segments || !segments.length) return JSON.stringify({ code: 400, content: 'invalid' })
    const segs = []
    for (let i = 0; i < segments.length; i++) segs.push(String(segments[i] === null || segments[i] === undefined ? '' : segments[i]))
    const joined = segs.join('/')
    if (!/hdrip/i.test(joined)) return JSON.stringify({ code: 404, content: 'unknown' })
    if (segs[1] === 's') {
        if (!segs[2]) return JSON.stringify({ code: 400, content: 'bad seg' })
        let u = segs.slice(3).join('/')
        for (let k = 0; k < 2 && !/^https?:\/\//i.test(u); k++) {
            try { u = decodeURIComponent(u) } catch (e) { break }
        }
        if (!/^https?:\/\//i.test(u)) return JSON.stringify({ code: 400, content: 'bad seg url' })
        return await proxySeg(u)
    }
    let id = 0
    const m = /hdrip[^0-9]*([0-9]{1,7})/i.exec(joined)
    if (m) id = parseInt(m[1], 10)
    if (!id) {
        for (let i = 0; i < segs.length; i++) {
            if (/^[0-9]{1,7}$/.test(segs[i])) { id = parseInt(segs[i], 10); break }
        }
    }
    if (!id || id < 1) return JSON.stringify({ code: 400, content: 'bad id' })
    try {
        if (!cookie) await ensureCookie()
        await ensurePBase()
        await ensureChList()
        let chan = null
        for (const ch of chList) {
            if (ch.id === id) { chan = ch; break }
            for (let i = 0; i < ch.lines.length; i++) if (ch.lines[i] === id) { chan = ch; break }
            if (chan) break
        }
        if (!chan) chan = BUILTIN[id] || { id: id, name: String(id), g: 12, lines: [id] }
        const body = await getPlaylist(chan)
        if (body === null) return JSON.stringify({ code: 502, content: 'playlist fail' })
        return JSON.stringify({
            code: 200,
            content: body,
            headers: { 'Content-Type': 'application/vnd.apple.mpegurl' }
        })
    } catch (e) {
        const msg = String(e && e.message || e)
        if (msg.indexOf('cf_challenge') === 0) {
            cookie = ''
            cookieAt = 0
            const opened = askVerify(true)
            return JSON.stringify({ code: 403, content: cfMsg(opened) }) 
        }
        if (msg.indexOf('rate_limited:') === 0) return JSON.stringify({ code: 429, content: 'too fast, retry after ' + msg.split(':')[1] + 's' })
        if (msg.indexOf('upstream_busy:') === 0) return JSON.stringify({ code: 503, content: 'upstream busy, retry after ' + msg.split(':')[1] + 's' })
        if (msg.indexOf('not_found') >= 0) return JSON.stringify({ code: 404, content: 'channel not found (id=' + id + ')' })
        console.log('[hdrip] proxy error:', msg)
        return JSON.stringify({ code: 500, content: 'err:' + msg })
    }
}

export function __jsEvalReturn() {
    return { init: init, live: live, proxy: proxy }
}
