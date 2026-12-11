// hd.rip 影視殼直播爬蟲 v3 (type 3 live, 2026-12-11)
// - 頻道:內建 419 台,優先抓 /api/config.php 即時更新(失敗用內建表)
// - 分類:依名稱自動分 12 組(香港/澳門/台灣/中國/海外/電影/體育/兒童/戲劇/新聞/知識/音樂)
// - 播放:proxy() 代抓 m3u8 並改寫絕對分段網址;.ts 由播放器直連
// - 冷啟動:官網按需拉流,空清單先查 stream-state.php;
//   dead/unsupported 換線路,starting/live 回合法空清單讓播放器重載
// - cookie:優先用殼的 getCookie();API 頻控 2.5s/24次/10分鐘
// - 重點:本檔必須 < 32768 bytes,否則殼會截斷導致 js 載入失敗
// live.json: {"name":"hd.rip(js)","type":3,"api":"./js/hdrip_live.js","ext":{}}
// ext 可覆蓋: ua / list / ttl / refresh
const CFG = {
    base: 'https://hd.rip',
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    list: '',
    ttl: 3540,
    refresh: 1800
}

let siteKey = ''
let siteType = '3'
let cookie = ''
let cookieAt = 0
let cookieFetching = null
const urlCache = {}                       // 線路id -> { url, exp }
const deadUntil = {}                      // 線路id -> 標記離線的時間
const emptyCount = {}                     // 線路id -> 連續空清單次數(冷啟動容忍)
let chList = null                         // [{id,name,g,lines[]}]
let chListAt = 0

// ---- API 頻控閘門(對應官網 60 次/分)----
const PG = { last: 0, stamps: [], coolUntil: 0, MIN_GAP: 2500, WIN_MS: 600000, MAX_IN_WIN: 24 }

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms) }) }

async function pgGate() {
    const now = Date.now()
    if (now < PG.coolUntil) {
        throw new Error('rate_limited:' + Math.ceil((PG.coolUntil - now) / 1000))
    }
    const keep = []
    for (let i = 0; i < PG.stamps.length; i++) {
        if (now - PG.stamps[i] < PG.WIN_MS) keep.push(PG.stamps[i])
    }
    PG.stamps = keep
    if (PG.stamps.length >= PG.MAX_IN_WIN) {
        PG.coolUntil = now + 300000       // 配額用盡:冷卻 5 分鐘
        throw new Error('rate_limited:300')
    }
    const gap = now - PG.last
    const wait = (gap < 0 || gap > PG.MIN_GAP) ? 0 : PG.MIN_GAP - gap
    PG.last = now + wait
    PG.stamps.push(PG.last)
    if (wait > 0) await sleep(wait)
}

// ---- 分類規則(官網無分類,依名稱推導;順序 = 優先序)----
const GROUPS = ['🇭🇰香港', '🇲🇴澳門', '🇹🇼台灣', '🇨🇳中國', '🌏海外', '🎬電影',
    '⚽體育', '🎠兒童', '🎭戲劇', '📰新聞', '🧭知識', '🎵音樂', '📺綜合']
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
    for (let i = 0; i < RULES.length; i++) {
        if (RULES[i][0].test(n)) return RULES[i][1]
    }
    return 12                              // 📺綜合(未知新台兜底)
}

// ---- 內建頻道表 [id, 名稱, 分組index, (額外線路id...)]
//      (2026-12-10 取自 hd.rip /api/config.php ver=1796885910,419 台)----
const RAW = [
// ---- 🇭🇰香港 ----
[808,'TVB星河(粵)',0],
[809,'TVB星河(國)',0],
[962,'创世电视',0],
[961,'MYTV粤语片',0],
[960,'MYTV华语剧',0],
[762,'TVB煲劇',0],
[957,'RTHK31',0],
[959,'TVB翡翠剧集',0],
[763,'TVB劇場',0],
[807,'TVBE',0],
[785,'hoy78',0],
[784,'HOY76',0],
[797,'Now紫金',0],
[786,'RTHK32',0],
[783,'ViuTV6',0],
[779,'香港國際衛視',0],
[775,'TVB翡翠',0,1157],
[782,'ViuTV',0],
[780,'香港面包臺',0],
[955,'TVB1',0],
[747,'TVB Plus',0,1159],
[777,'TVB_Plus',0],
[744,'翡翠臺',0],
[743,'翡翠臺(4K)',0],
[954,'TVBJ1',0],
[956,'HOY77',0],
[953,'TVB明珠',0],
[988,'黃金翡翠台',0],
[756,'myTV TVB FREE',0],
[757,'myTV TVB 18臺',0],
// ---- 🇲🇴澳門 ----
[823,'新媒體C+',1],
[817,'澳門Macau',1],
// ---- 🇹🇼台灣 ----
[847,'TVBSHD',2],
[1001,'人間衛視',2],
[848,'TVBS精采',2],
[1002,'大愛電視',2],
[849,'TVBS歡樂',2],
[829,'JET綜合',2],
[1253,'東森綜合',2],
[998,'生命電視',2],
[842,'華視',2],
[1247,'八大第壹',2],
[843,'民視',2],
[845,'台視',2],
[846,'中視',2],
[839,'LIVE三立',2],
[844,'公視',2],
[855,'靖天綜合',2],
[879,'東森中國',2],
[881,'三立臺灣',2],
[878,'八大娱乐',2],
[876,'八大精彩',2],
[877,'八大綜合',2],
[882,'三立綜合',2],
[892,'博斯無限二',2],
[893,'緯來綜合',2],
[891,'博斯無限',2],
[883,'三立都會',2],
[889,'博斯魅力',2],
[971,'爱奇艺',2],
[861,'靖天育樂',2],
[973,'原住民電視',2],
[857,'靖天歡樂',2],
[974,'車迷TV',2],
[894,'緯來育樂',2],
[871,'民視台灣',2],
[872,'民視第一',2],
[868,'龍華經典',2],
[863,'靖天國際',2],
[867,'龍華偶像',2],
[976,'滾動力rollor',2],
[1129,'台視綜合',2],
[1136,'華藝中文',2],
[1114,'愛爾達綜合',2],
[1133,'中視經典',2],
[1134,'momo綜合',2],
[1130,'中視菁采',2],
[1131,'靖天中文',2],
[1265,'中天綜合',2],
[1005,'好消息2',2],
[1003,'大愛二台',2],
[1004,'好消息',2],
// ---- 🇨🇳中國 ----
[1029,'宁夏卫视',3],
[1028,'青海卫视',3],
[1035,'海峡卫视',3],
[1193,'CCTV7國防軍事',3],
[1031,'厦门卫视',3],
[1032,'兵团卫视',3],
[1033,'延边卫视',3],
[1194,'CCTV8電視劇',3],
[1030,'新疆卫视',3],
[1195,'CCTV9記錄',3],
[1225,'東方衛視',3],
[1226,'東南衛視',3],
[1223,'湖南衛視',3],
[1224,'湖北衛視',3],
[1232,'廣東經濟',3],
[1234,'廣東民生',3],
[1230,'廣東影視',3],
[1231,'廣東4K高清版',3],
[1222,'北京衛視',3],
[1189,'CCTV4中文國際',3],
[1220,'廣東衛視',3],
[1218,'CCTV-央視文化精品',3],
[1219,'CCTV-衛生健康',3],
[1162,'大灣區衛視',3],
[1221,'深圳衛視',3],
[1186,'CCTV1綜合',3],
[1160,'廣東珠江',3,1228],
[1027,'西藏卫视',3],
[1011,'安徽卫视',3],
[1012,'浙江卫视',3],
[1010,'江西卫视',3],
[1205,'CCTV-4K高清',3],
[1015,'河北卫视',3],
[1016,'贵州卫视',3],
[1013,'海南卫视',3],
[1014,'河南卫视',3],
[1204,'CCTV-4中文國際歐洲',3],
[1007,'天津卫视',3],
[1198,'CCTV12社會與法',3],
[1196,'CCTV10科教',3],
[1006,'重庆卫视',3],
[1008,'广西卫视',3],
[1009,'江苏卫视',3],
[1202,'CCTV16奧林匹克',3],
[1203,'CCTV17農業農村',3],
[1017,'四川卫视',3],
[1212,'CCTV-兵器科技',3],
[1215,'CCTV-央視臺球',3],
[1023,'辽宁卫视',3],
[1024,'陕西卫视',3],
[1025,'黑龙江卫视',3],
[1026,'内蒙古卫视',3],
[1216,'CCTV-電視指南',3],
[966,'中国电影',3],
[1022,'吉林卫视',3],
[1207,'CCTV-懷舊劇場',3],
[1208,'CCTV-第壹劇場',3],
[1018,'云南卫视',3],
[1206,'CCTV-8K高清',3],
[1020,'山西卫视',3],
[1021,'甘肃卫视',3],
[1019,'山东卫视',3],
[1209,'CCTV-風雲劇場',3],
[1239,'深圳都市',3],
[1240,'深圳電視劇',3],
// ---- 🌏海外 ----
[769,'東森超視',4],
[898,'中天亞洲',4],
[748,'亞洲劇臺',4],
[767,'中旺電視',4],
[770,'TVBS亞洲',4,826],
[768,'東森美洲',4],
[1165,'TVB翡翠(歐州)',4],
[1164,'TVB翡翠(美加西)',4],
[1163,'TVB翡翠(美加東)',4],
[745,'翡翠臺(新加坡)',4],
[952,'TVB翡翠(马来)',4],
[1166,'TVB翡翠(英國)',4],
// ---- 🎬電影 ----
[814,'天映頻道2',5],
[1258,'緯來電影',5],
[813,'天映頻道',5],
[812,'天映經典2',5],
[1252,'東森電影',5],
[1254,'東森洋片',5],
[865,'龍華洋片',5],
[860,'靖天電影',5],
[874,'民視影劇',5],
[870,'龍華電影',5],
[984,'電影原聲CMusic',5],
[1251,'好萊烏電影',5],
[858,'靖天映畫',5],
[982,'CinemaWorld',5],
[753,'Thrill',5],
[752,'美亞電影臺',5],
[755,'PopC',5],
[754,'天映經典頻道',5],
[1132,'CATCHPLAY電影',5],
[1273,'Now爆谷',5],
[1274,'Now星影',5],
[1192,'CCTV6電影',5],
[1140,'Warner TV',5],
[791,'Now星影(國)',5],
[790,'Now星影(粵)',5],
[905,'KIX電影',5],
[792,'Now爆谷(國)',5],
[789,'Now爆谷(粵)',5],
[1036,'CHC动作电影',5],
[1116,'愛爾達影劇',5],
[1261,'CINEMAX',5],
[1263,'龍祥電影',5],
[902,'amc電影',5],
[917,'邵氏武侠',5],
[913,'HBOSignature',5],
[899,'采昌影劇',5],
[904,'FGM_gold電影',5],
[916,'邵氏电影',5],
[903,'MCE電影',5],
[915,'HBO family',5],
[910,'經典電影',5],
[912,'HBO_HD',5],
[907,'ROCKAction',5],
[914,'HBOHits',5],
// ---- ⚽體育 ----
[1085,'Sky_sports+',6],
[1098,'TRACE Sport Stars',6],
[771,'英超2',6],
[1094,'NBATV',6],
[1095,'RED BULL TV 红牛极限运动',6],
[1086,'Sky_Tennis',6],
[1097,'getwin sport運動',6],
[800,'NowSports2',6],
[799,'NowSports1',6],
[1102,'MyVideo體育',6],
[801,'NowSports3',6],
[798,'Now英超',6],
[1101,'甘霖體育',6],
[1100,'智林體育',6],
[796,'Now體育',6],
[1103,'DAZN體育',6],
[1084,'beIN SPORTS NBA （MSG_NBA）',6],
[1072,'TSN5',6],
[1073,'欧洲体育1',6],
[1071,'TSN4',6],
[1069,'TSN2',6],
[1070,'TSN3',6],
[1079,'Sky_Mix',6],
[1080,'Sky_Cricket',6],
[1077,'ESPN2',6],
[1074,'欧洲体育2',6],
[1076,'ESPN',6],
[1082,'SKY_PREMIER_LEAGUE',6],
[1081,'Sky_MainEvent',6],
[1268,'有線18賽馬',6],
[765,'TVB Sports',6],
[1083,'Sky_Racing',6],
[1067,'beINSports XTRA',6],
[1068,'TSN1',6],
[1063,'TNTSports4',6],
[1061,'TNTSports2',6],
[1062,'TNTSports3',6],
[1108,'Hami大聯盟1',6],
[947,'SkySportsFootball',6],
[944,'TNTSports1',6],
[888,'博斯高球二',6],
[890,'博斯網球',6],
[1125,'愛爾達體育MAX4',6],
[1124,'愛爾達體育MAX3',6],
[943,'FightSports',6],
[1241,'五星體育',6],
[1211,'CCTV-風雲足球',6],
[885,'博斯運動一',6],
[886,'博斯運動二',6],
[805,'NowSports7',6],
[1276,'Now英超720',6],
[1191,'CCTV5+體育賽事',6],
[887,'博斯高球一',6],
[1190,'CCTV5體育',6],
[1217,'CCTV-高爾夫網球',6],
[1123,'愛爾達體育MAX2',6],
[1113,'Hami體育2',6],
[1112,'Hami體育1',6],
[1118,'愛爾達體育1',6],
[1117,'愛爾達寵物運動',6],
[819,'澳門體育',6],
[1227,'廣東體育',6],
[1109,'Hami大聯盟2',6],
[1111,'Hami WBC1',6],
[1110,'Hami足球1',6],
[897,'緯來體育',6,1257],
[1119,'愛爾達體育2',6],
[1121,'愛爾達體育4',6],
[1120,'愛爾達體育3',6],
[993,'GINX Esports TV',6,1099],
[1122,'愛爾達體育MAX1',6],
[992,'時尚運動X',6],
// ---- 🎠兒童 ----
[751,'TVB少兒',7],
[919,'BBC_CBeebies',7],
[921,'Nick Jr.兒童',7],
[918,'Animaxa動漫',7],
[1139,'CARTOONITO',7],
[1137,'CN卡通頻道',7],
[1229,'廣東少兒',7],
[852,'靖天卡通',7],
[928,'哆啦A夢',7],
[1235,'嘉佳卡通',7],
[827,'哈哈台',7],
[1200,'CCTV14少兒',7],
[853,'靖洋卡通',7],
[1256,'東森幼幼',7],
[864,'龍華卡通',7],
[923,'DreamWorks 夢工廠動畫',7],
[925,'經典卡通',7],
[924,'MOMO親子',7],
[922,'Nickelodeon',7],
[1264,'小公視',7],
[926,'精選動漫',7],
// ---- 🎭戲劇 ----
[859,'靖天戲劇',8],
[1270,'Now 華劇臺',8],
[884,'三立戲劇',8],
[862,'靖天日本',8],
[980,'金光布袋戲',8],
[869,'龍華戲劇',8],
[854,'靖洋戲劇',8],
[750,'戲曲臺',8],
[977,'INULTRA',8],
[906,'TVN',8],
[958,'TVB千禧经典',8],
[1188,'CCTV3綜藝',8],
[909,'ROCK X EXTREME',8],
[908,'ROCK Entertainment',8],
[875,'民視綜藝',8],
[1236,'嶺南戲曲',8],
[968,'豬哥亮歌廳秀',8],
[951,'TVB黄金华剧',8],
[1141,'麥卡貝綜藝',8],
[866,'龍華日韓',8],
[900,'公視戲劇',8],
[811,'TVB武俠(國)',8],
[816,'重溫經典',8],
[759,'TVB識食',8],
[820,'澳門綜藝',8],
[764,'TVB話當年',8],
[760,'TVB識嘆',8],
[1266,'中天娛樂',8],
[810,'TVB武俠(粵)',8],
[901,'台灣戲劇',8],
[1115,'愛爾達日韓',8],
[895,'緯來戲劇',8],
[1201,'CCTV15戲曲',8],
[1249,'EVE戲劇',8],
[920,'曼迪日本',8],
[1269,'Viu劇集',8],
[1255,'東森戲劇',8],
[1197,'CCTV11戲曲',8],
[896,'緯來日本',8],
// ---- 📰新聞 ----
[1244,'壹新聞',9],
[1187,'CCTV2財經',9],
[1233,'廣東新聞',9],
[1167,'TVB無線新聞(北美)',9],
[1238,'廣州新聞',9],
[1199,'CCTV13新聞',9],
[972,'寰宇財經',9],
[831,'中視新聞',9],
[832,'華視新聞',9],
[970,'第1商業',9],
[740,'鳳凰中文',9,772],
[985,'CNBC Asia',9],
[986,'CNA新聞',9],
[830,'中天新聞',9,1279],
[828,'年代新聞',9,841],
[833,'鏡新聞',9],
[840,'三立INEWS',9],
[838,'TVBS新聞',9],
[880,'東森財經',9],
[856,'靖天資訊',9],
[837,'寰宇新聞台灣',9],
[834,'東森新聞',9],
[969,'台視財經',9],
[836,'民視新聞',9],
[835,'寰宇新聞',9],
[825,'澳門資訊',9],
[1135,'非凡商業',9],
[766,'東森新聞(美)',9],
[1127,'三立新聞',9],
[1128,'非凡新聞',9],
[749,'娛樂新聞臺',9],
[741,'鳳凰資訊',9,773],
[1147,'BBC_NEWS',9],
[746,'無綫新聞臺',9],
[742,'鳳凰香港',9,774,1267],
[994,'Bloomberg TV',9],
[995,'半島國際新聞',9],
[991,'FRANCE24',9],
[989,'FOX NEWS',9],
[788,'Now財經',9,1272],
[776,'TVB無線新聞',9,1158],
[1126,'臺視新聞',9],
[778,'TVB娛樂新聞',9],
[787,'Now新聞',9,1271],
// ---- 🧭知識 ----
[932,'Love Nature',10],
[930,'影迷數位紀實',10],
[931,'CNEX視納華仁紀實',10],
[929,'達文西頻道',10],
[1250,'EVE旅遊',10],
[1278,'法國時尚',10],
[873,'民視旅遊',10],
[933,'History 歷史',10],
[981,'TV5MOND生活時尚',10],
[997,'SMART知識',10],
[1213,'CCTV-世界地理',10],
[967,'PET CLUB TV',10],
[1214,'CCTV-女性時尚',10],
[1138,'空中英語教室',10],
[1145,'Discovery DMAX',10],
[1146,'Discovery EVE',10],
[1144,'Discovery科學 SCI',10],
[1142,'HGTV居家樂活頻道',10],
[1143,'Discovery Asia',10],
[950,'TVB生活',10],
[938,'CI 罪案偵查頻道',10],
[939,'亞洲旅遊',10],
[934,'MagellanTV',10],
[935,'BBC_Earth',10],
[936,'BBC Lifestyle',10],
[937,'動物星球',10],
[941,'幸福空間居家',10],
[942,'LUXE TV',10],
[948,'ELTV生活英語',10],
[949,'LiveABC互動英語',10],
[940,'愛爾達生活旅遊',10],
// ---- 🎵音樂 ----
[758,'TVB EYT',11],
[964,'TVB-金曲',11],
[761,'TVB Music',11],
[978,'韓國娛樂KMTV',11],
[990,'Mezzo Live',11],
[987,'TRACE Urban',11],
[1210,'CCTV-風雲音樂',11],
[1000,'灣聲線上音樂廳',11],
[999,'CLASSICA 古典樂',11],
]
// id -> { name, g, lines[] }(內建表的快速索引)
const BUILTIN = {}
for (let i = 0; i < RAW.length; i++) {
    const r = RAW[i]
    const lines = [r[0]]
    for (let k = 3; k < r.length; k++) lines.push(r[k])
    BUILTIN[r[0]] = { id: r[0], name: r[1], g: r[2], lines: lines }
}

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
// ① 先問殼的 OkHttp cookie jar(有 getCookie 就最可靠)
// ② 沒有就抓首頁解析 set-cookie 標頭
// ③ 抓完再問一次 jar(有的殼會把回應 cookie 自動存進 jar)
function jarCookie() {
    try {
        if (typeof getCookie === 'function') {
            const ck = getCookie(CFG.base + '/')
            return ck ? String(ck) : ''
        }
    } catch (e) {}
    return ''
}
async function ensureCookie(force) {
    if (!force && cookie && Date.now() - cookieAt < 25 * 60 * 1000) return
    if (cookieFetching) { await cookieFetching; return }
    cookieFetching = (async () => {
        try {
            let ck = jarCookie()
            if (ck) {
                cookie = ck
                cookieAt = Date.now()
                console.log('[hdrip] cookie from jar len=', cookie.length)
                return
            }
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
                console.log('[hdrip] cookie from header len=', cookie.length)
                return
            }
            ck = jarCookie()                              // 有些殼會自動收進 jar
            if (ck) {
                cookie = ck
                cookieAt = Date.now()
                console.log('[hdrip] cookie from jar(after) len=', cookie.length)
            } else {
                console.log('[hdrip] no cookie (okhttp jar may still carry it)')
            }
        } catch (e) {
            console.log('[hdrip] cookie error:', e)
        } finally {
            cookieFetching = null
        }
    })()
    await cookieFetching
}

// ============ API(含頻控+快取)============
async function apiPlay(id) {
    await pgGate()
    const headers = { 'user-agent': CFG.ua, referer: CFG.base + '/', accept: 'application/json,*/*' }
    if (cookie) headers.cookie = cookie
    let res = null
    try { res = await req(CFG.base + '/api/play.php?id=' + id, { headers: headers }) } catch (e) { return null }
    const code = res && res.code
    if (code === 429) {                                 // 官方頻控:冷卻 2 分鐘
        PG.coolUntil = Date.now() + 120000
        throw new Error('rate_limited:120')
    }
    const txt = res && res.content !== undefined ? String(res.content) : ''
    if (txt.indexOf('upstream_busy') >= 0) {
        let retry = 30
        try { retry = parseInt(JSON.parse(txt).retry, 10) || 30 } catch (e) {}
        throw new Error('upstream_busy:' + retry)      // 上游忙:暫時無額度,不是頻道壞了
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
        await ensureCookie(true)                        // session 失效 → 重取再試一次
        j = await apiPlay(lid)
    } else if (err === 'not found' || err === 'not_found') {
        throw new Error('not_found')                    // 線路不存在:不重試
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

function hasSegments(body) {
    // 空清單(只有 #EXTM3U/VERSION/TARGETDURATION 三行)= 該線路離線
    return body.indexOf('#EXTINF') >= 0 || /URI="/i.test(body)
}

// 官網的死流判定:muxer 真實狀態 dead / stalled / live / starting / unsupported
async function streamState(lid) {
    try {
        const txt = await httpGet(CFG.base + '/api/stream-state.php?id=' + lid, {
            'user-agent': CFG.ua, accept: 'application/json,*/*'
        })
        const j = JSON.parse(txt)
        return j && j.s ? String(j.s) : ''
    } catch (e) {
        return ''
    }
}

// 頻道物件(主 id + 線路陣列)→ 回改寫後的播放清單
async function getPlaylist(chan) {
    const h = { 'user-agent': CFG.ua, referer: CFG.base + '/', accept: 'application/vnd.apple.mpegurl,*/*' }
    for (let i = 0; i < chan.lines.length; i++) {
        const lid = chan.lines[i]
        if (deadUntil[lid] && Date.now() < deadUntil[lid]) continue
        try {
            let s = await fetchStreamUrl(lid)
            let body = await httpGet(s.url, h)
            if (body.indexOf('#EXTM3U') !== 0) {        // 403/HTML → 簽章可能過期
                delete urlCache['i' + lid]
                s = await fetchStreamUrl(lid)
                body = await httpGet(s.url, h)
            }
            if (body.indexOf('#EXTM3U') === 0 && hasSegments(body)) {
                emptyCount[lid] = 0
                return rewritePlaylist(body, s.url)
            }
            if (body.indexOf('#EXTM3U') === 0) {
                // 合法空清單:先問 muxer 狀態,再決定「等冷啟動」或「換線路」
                const st = await streamState(lid)
                console.log('[hdrip] line', lid, 'empty, state=', st)
                if (st === 'dead' || st === 'unsupported') {
                    deadUntil[lid] = Date.now() + 600000
                    emptyCount[lid] = 0
                    continue
                }
                // 冷啟動:源要 3~20 秒才推流,短輪詢幾次
                let n = 0
                while (n < 3 && body.indexOf('#EXTM3U') === 0 && !hasSegments(body)) {
                    await sleep(900)
                    n++
                    body = await httpGet(s.url, h)
                }
                if (body.indexOf('#EXTM3U') === 0 && hasSegments(body)) {
                    emptyCount[lid] = 0
                    return rewritePlaylist(body, s.url)
                }
                emptyCount[lid] = (emptyCount[lid] || 0) + 1
                if (emptyCount[lid] > 30) {             // 約 60 秒仍無分段 → 判死一輪
                    console.log('[hdrip] line', lid, 'still empty x', emptyCount[lid], '→ mark dead 5min')
                    deadUntil[lid] = Date.now() + 300000
                    emptyCount[lid] = 0
                    continue
                }
                // 回合法空清單,播放器會依 TARGETDURATION 自行重載
                return rewritePlaylist(body, s.url)
            }
            console.log('[hdrip] line', lid, 'not playlist → next line')
            delete urlCache['i' + lid]
            deadUntil[lid] = Date.now() + 300000
        } catch (e) {
            const msg = String(e && e.message || e)
            if (msg.indexOf('rate_limited:') === 0 || msg.indexOf('upstream_busy:') === 0) throw e
            if (msg.indexOf('not_found') >= 0) throw e   // 線路不存在:直接上拋,不換線
            console.log('[hdrip] line', lid, 'fail:', msg)
            delete urlCache['i' + lid]
            deadUntil[lid] = Date.now() + 600000
        }
    }
    return null
}

// ============ 列表來源:config.php 即時刷新,內建表兜底 ============
async function fetchConfig() {
    const headers = { 'user-agent': CFG.ua, accept: 'application/json,*/*' }
    if (cookie) headers.cookie = cookie
    const txt = await httpGet(CFG.base + '/api/config.php', headers)
    try {
        const j = JSON.parse(txt)
        if (j && j.channels && j.channels.length) return j
    } catch (e) {}
    return null
}

async function ensureChList() {
    if (chList && Date.now() - chListAt < CFG.refresh * 1000) return
    const j = await fetchConfig()
    if (j) {
        const off = {}
        if (j.offline_ids && j.offline_ids.length) {
            for (let i = 0; i < j.offline_ids.length; i++) off[j.offline_ids[i]] = 1
        }
        const list = []
        for (let i = 0; i < j.channels.length; i++) {
            const c = j.channels[i]
            if (c.ok === 0) continue                    // 官方標記離線 → 不列
            const b = BUILTIN[c.id]
            const lines = (c.ids && c.ids.length) ? c.ids.slice() : [c.id]
            list.push({
                id: c.id,
                name: String(c.name || (b ? b.name : c.id)),
                g: b ? b.g : categorize(c.name),        // 新台/改名 → 依名稱規則歸類
                lines: lines
            })
        }
        if (list.length) {
            chList = list
            chListAt = Date.now()
            console.log('[hdrip] config list ok,', list.length, 'channels')
            return
        }
    }
    if (!chList) {                                      // config 不可用 → 內建表
        chList = []
        for (const id in BUILTIN) chList.push(BUILTIN[id])
        chListAt = Date.now()
        console.log('[hdrip] builtin list,', chList.length, 'channels')
    } else {
        chListAt = Date.now()                           // 刷新失敗:沿用舊列表,避免每次都打 config
    }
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
        console.log('[hdrip] init ok v2, refresh=', CFG.refresh)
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
    await ensureChList()
    let js2Base = null
    try {
        js2Base = await js2Proxy(true, siteType, siteKey, 'hdrip/', {})
    } catch (e) {
        console.log('[hdrip] js2Proxy unavailable, fallback to plain proxy://')
    }
    const mkUrl = js2Base
        ? function (id) { return js2Base + id }
        : function (id) { return 'proxy://hdrip/' + id + '/index.m3u8' }
    const byGroup = {}
    const seen = {}
    for (const ch of chList) {
        if (!byGroup[ch.g]) byGroup[ch.g] = []
        let name = String(ch.name).replace(/,/g, ' ').trim()
        const key = ch.g + '|' + name
        if (seen[key]) name = name + ' (' + ch.id + ')'  // 同組同名 → 加 id 區分
        seen[key] = 1
        byGroup[ch.g].push(name + ',' + mkUrl(ch.id))
    }
    const lines = []
    for (let g = 0; g < GROUPS.length; g++) {
        if (!byGroup[g] || !byGroup[g].length) continue
        lines.push(GROUPS[g] + ',#genre#')
        for (const l of byGroup[g]) lines.push(l)
    }
    console.log('[hdrip] live() ok, channels =', chList.length)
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
            await ensureChList()
            // 依 id 找頻道(主 id 或任一線路 id 都能對上)
            let chan = null
            for (const ch of chList) {
                if (ch.id === id) { chan = ch; break }
                let hit = false
                for (let i = 0; i < ch.lines.length; i++) { if (ch.lines[i] === id) { hit = true; break } }
                if (hit) { chan = ch; break }
            }
            if (!chan) {
                // 內建表兜底(列表刷新失敗時也能播)
                if (BUILTIN[id]) chan = BUILTIN[id]
                else chan = { id: id, name: String(id), g: 12, lines: [id] }
            }
            const body = await getPlaylist(chan)
            if (body === null) {
                return JSON.stringify({ code: 502, content: 'playlist fail' })
            }
            return JSON.stringify({
                code: 200,
                content: body,
                headers: { 'Content-Type': 'application/vnd.apple.mpegurl' }
            })
        } catch (e) {
            const msg = String(e && e.message || e)
            if (msg.indexOf('rate_limited:') === 0) {
                return JSON.stringify({ code: 429, content: 'too fast, retry after ' + msg.split(':')[1] + 's' })
            }
            if (msg.indexOf('upstream_busy:') === 0) {
                return JSON.stringify({ code: 503, content: 'upstream busy, retry after ' + msg.split(':')[1] + 's' })
            }
            if (msg.indexOf('not_found') >= 0) {
                return JSON.stringify({ code: 404, content: 'channel not found (id=' + id + ')' })
            }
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
