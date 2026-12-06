// ============================================================
// tvlive.js — 阿里TV(tvlive.app / aliiptv.com)影視殼直播爬蟲
// ------------------------------------------------------------
// type 3 live(js)。免伺服器、免 PHP、免登入:
//   頻道表內建 2026-12-06 快照 v2(速度優化:慢線剔除+快線優先+CCTV省流線,
//   304 台 → 實測篩選 %d 條 / %d 台),
//   播放器直接播放官方 CDN m3u8,不經任何代理。
//
// live.json 區塊(加進 lives 陣列):
//   {
//     "name": "📡阿里TV(js)",
//     "type": 3,
//     "api": "./js/tvlive.js",
//     "ext": {},
//     "epg": "https://epg.112114.xyz/?ch={name}&date={date}",
//     "logo": "https://epg.112114.xyz/logo/{name}.png",
//     "header": { "user-agent": "<瀏覽器UA>" }
//   }
//
// ext 可覆蓋:
//   list   → 外部 txt 清單 URL(分組,#genre# / 名稱,網址),更新頻道用
//   ua     → 自訂 UA(預設 Chrome 120)
//   group  → 內建清單分組前綴(預設 📡阿里TV)
//   proxy  → 1 = 改走 proxy() 代抓清單(給擋 UA 的線路用,預設 0 直連)
//   diag   → 1 = 加開 🔧診斷頻道(免 log 檢視 js2Proxy/取樣線路狀態)
//
// 頻道表更新方式:
//   官網頻道庫 https://api.aliiptv.com/static/channel/o<ver>_*.gz
//   (SQLite,gzip,QuickJS 解不動)→ 改抓 /config.json 拿新網址,
//   PC 端解庫重生成本檔 CH 表;或用 ext.list 掛外部 txt。
// ============================================================

const CFG = {
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    list: '',
    group: '📡阿里TV',
    proxy: 0,
    diag: 0,
    onlyJstv: 0,
    skipJstv: 0,
    jstvProxy: 0
}

let siteKey = ''
let siteType = '3'

// ── 分類(2026-12-06 官網 11 分類,取有直連線路者)──
const GROUPS = [
    [1, "央视"],
    [2, "卫视"],
    [5, "4K"],
    [3, "新闻"],
    [4, "影视"],
    [6, "体育"],
    [8, "儿童"],
    [9, "纪录"],
    [10, "港澳"],
    [12, "地方"],
    [11, "其它"]
]

// ── 內建頻道表 [分類id, [名稱, 直連網址], ...] ──
const CH = [
    // ── 央视 ──
        [1, ["CCTV-1 综合", "https://ldncctvwbcdcnc.v.wscdns.com/ldncctvwbcd/cdrmldcctv1_1_720P/playlist.m3u8?wsApp=HLS"]],
        [1, ["CCTV-1 综合", "https://ldncctvwbcdcnc.v.wscdns.com/ldncctvwbcd/cdrmldcctv1_1_480P/playlist.m3u8?wsApp=HLS"]],
        [1, ["CCTV-1 综合", "http://live.yiwo.uk/tvlive/p2p/cctv1"]],
        [1, ["CCTV-2 财经", "https://ldocctvwbcdbd.a.bdydns.com/ldocctvwbcd/cdrmldcctv2_1/index.m3u8?BR=td"]],
        [1, ["CCTV-2 财经", "https://ldocctvwbcdbd.a.bdydns.com/ldocctvwbcd/cdrmldcctv2_1/index.m3u8?BR=hd"]],
        [1, ["CCTV-2 财经", "https://ldocctvwbcdbd.a.bdydns.com/ldocctvwbcd/cdrmldcctv2_1/index.m3u8?BR=md"]],
        [1, ["CCTV-2 财经", "http://live.yiwo.uk/tvlive/p2p/cctv2"]],
        [1, ["CCTV-3 综艺", "https://ldocctvwbcdbd.a.bdydns.com/ldocctvwbcd/cdrmldcctv3_1/index.m3u8?BR=td"]],
        [1, ["CCTV-3 综艺", "https://ldocctvwbcdbd.a.bdydns.com/ldocctvwbcd/cdrmldcctv3_1/index.m3u8?BR=hd"]],
        [1, ["CCTV-3 综艺", "https://ldocctvwbcdbd.a.bdydns.com/ldocctvwbcd/cdrmldcctv3_1/index.m3u8?BR=md"]],
        [1, ["CCTV-3 综艺", "http://live.yiwo.uk/tvlive/p2p/cctv3"]],
        [1, ["CCTV-4 中文国际", "https://ldocctvwbcdks.v.kcdnvip.com/ldocctvwbcd/cdrmldcctv4_1/index.m3u8?BR=td"]],
        [1, ["CCTV-4 中文国际", "http://live.yiwo.uk/tvlive/p2p/cctv4"]],
        [1, ["CCTV-5 体育", "https://ldcctvwbcdks.v.kcdnvip.com/ldcctvwbcd/cdrmldcctv5_1/index.m3u8?BR=td"]],
        [1, ["CCTV-5 体育", "https://ldcctvwbcdks.v.kcdnvip.com/ldcctvwbcd/cdrmldcctv5_1/index.m3u8?BR=hd"]],
        [1, ["CCTV-5 体育", "https://ldcctvwbcdks.v.kcdnvip.com/ldcctvwbcd/cdrmldcctv5_1/index.m3u8?BR=md"]],
        [1, ["CCTV-5 体育", "http://live.yiwo.uk/tvlive/p2p/cctv5"]],
        [1, ["CCTV-6 电影", "https://ldocctvwbcdbd.a.bdydns.com/ldocctvwbcd/cdrmldcctv6_1/index.m3u8?BR=td"]],
        [1, ["CCTV-6 电影", "https://ldocctvwbcdbd.a.bdydns.com/ldocctvwbcd/cdrmldcctv6_1/index.m3u8?BR=hd"]],
        [1, ["CCTV-6 电影", "https://ldocctvwbcdbd.a.bdydns.com/ldocctvwbcd/cdrmldcctv6_1/index.m3u8?BR=md"]],
        [1, ["CCTV-6 电影", "http://live.yiwo.uk/tvlive/p2p/cctv6"]],
        [1, ["CCTV-7 国防军事", "https://ldocctvwbcdtxy.liveplay.myqcloud.com/ldocctvwbcd/cdrmldcctv7_1_td.m3u8"]],
        [1, ["CCTV-7 国防军事", "https://ldocctvwbcdtxy.liveplay.myqcloud.com/ldocctvwbcd/cdrmldcctv7_1_hd.m3u8"]],
        [1, ["CCTV-7 国防军事", "https://ldocctvwbcdtxy.liveplay.myqcloud.com/ldocctvwbcd/cdrmldcctv7_1_md.m3u8"]],
        [1, ["CCTV-7 国防军事", "http://live.yiwo.uk/tvlive/p2p/cctv7"]],
        [1, ["CCTV-8 电视剧", "https://ldocctvwbcdbd.a.bdydns.com/ldocctvwbcd/cdrmldcctv8_1/index.m3u8?BR=td"]],
        [1, ["CCTV-8 电视剧", "https://ldocctvwbcdbd.a.bdydns.com/ldocctvwbcd/cdrmldcctv8_1/index.m3u8?BR=hd"]],
        [1, ["CCTV-8 电视剧", "https://ldocctvwbcdbd.a.bdydns.com/ldocctvwbcd/cdrmldcctv8_1/index.m3u8?BR=md"]],
        [1, ["CCTV-8 电视剧", "http://live.yiwo.uk/tvlive/p2p/cctv8"]],
        [1, ["CCTV-9 纪录", "https://ldocctvwbcdtxy.liveplay.myqcloud.com/ldocctvwbcd/cdrmldcctv9_1_td.m3u8"]],
        [1, ["CCTV-9 纪录", "https://ldocctvwbcdtxy.liveplay.myqcloud.com/ldocctvwbcd/cdrmldcctv9_1_hd.m3u8"]],
        [1, ["CCTV-9 纪录", "https://ldocctvwbcdtxy.liveplay.myqcloud.com/ldocctvwbcd/cdrmldcctv9_1_md.m3u8"]],
        [1, ["CCTV-9 纪录", "http://live.yiwo.uk/tvlive/p2p/cctv9"]],
        [1, ["CCTV-10 科教", "https://ldocctvwbcdks.v.kcdnvip.com/ldocctvwbcd/cdrmldcctv10_1/index.m3u8?BR=td"]],
        [1, ["CCTV-10 科教", "http://live.yiwo.uk/tvlive/p2p/cctv10"]],
        [1, ["CCTV-11 戏曲", "https://ldocctvwbcdcnc.v.wscdns.com/ldocctvwbcd/cdrmldcctv11_1_720P/playlist.m3u8?wsApp=HLS"]],
        [1, ["CCTV-11 戏曲", "https://ldocctvwbcdcnc.v.wscdns.com/ldocctvwbcd/cdrmldcctv11_1_480P/playlist.m3u8?wsApp=HLS"]],
        [1, ["CCTV-11 戏曲", "http://live.yiwo.uk/tvlive/p2p/cctv11"]],
        [1, ["CCTV-12 社会与法", "https://ldocctvwbcdks.v.kcdnvip.com/ldocctvwbcd/cdrmldcctv12_1/index.m3u8?BR=td"]],
        [1, ["CCTV-12 社会与法", "http://live.yiwo.uk/tvlive/p2p/cctv12"]],
        [1, ["CCTV-13 新闻", "https://ldncctvwbcdks.v.kcdnvip.com/ldncctvwbcd/cdrmldcctv13_1/index.m3u8?BR=td"]],
        [1, ["CCTV-13 新闻", "https://ldncctvwbcdks.v.kcdnvip.com/ldncctvwbcd/cdrmldcctv13_1/index.m3u8?BR=hd"]],
        [1, ["CCTV-13 新闻", "https://ldncctvwbcdks.v.kcdnvip.com/ldncctvwbcd/cdrmldcctv13_1/index.m3u8?BR=md"]],
        [1, ["CCTV-13 新闻", "http://live.yiwo.uk/tvlive/p2p/cctv13"]],
        [1, ["CCTV-14 少儿", "https://ldocctvwbcdbd.a.bdydns.com/ldocctvwbcd/cdrmldcctv14_1/index.m3u8?BR=td"]],
        [1, ["CCTV-14 少儿", "https://ldocctvwbcdbd.a.bdydns.com/ldocctvwbcd/cdrmldcctv14_1/index.m3u8?BR=hd"]],
        [1, ["CCTV-14 少儿", "https://ldocctvwbcdbd.a.bdydns.com/ldocctvwbcd/cdrmldcctv14_1/index.m3u8?BR=md"]],
        [1, ["CCTV-14 少儿", "http://live.yiwo.uk/tvlive/p2p/cctv14"]],
        [1, ["CCTV-15 音乐", "https://ldocctvwbcdbd.a.bdydns.com/ldocctvwbcd/cdrmldcctv15_1/index.m3u8?BR=td"]],
        [1, ["CCTV-15 音乐", "https://ldocctvwbcdbd.a.bdydns.com/ldocctvwbcd/cdrmldcctv15_1/index.m3u8?BR=hd"]],
        [1, ["CCTV-15 音乐", "https://ldocctvwbcdbd.a.bdydns.com/ldocctvwbcd/cdrmldcctv15_1/index.m3u8?BR=md"]],
        [1, ["CCTV-15 音乐", "http://live.yiwo.uk/tvlive/p2p/cctv15"]],
        [1, ["CCTV-16 奥林匹克", "https://ldcctvwbcdks.v.kcdnvip.com/ldcctvwbcd/cdrmldcctv16_1/index.m3u8?BR=td"]],
        [1, ["CCTV-16 奥林匹克", "https://ldcctvwbcdks.v.kcdnvip.com/ldcctvwbcd/cdrmldcctv16_1/index.m3u8?BR=hd"]],
        [1, ["CCTV-16 奥林匹克", "https://ldcctvwbcdks.v.kcdnvip.com/ldcctvwbcd/cdrmldcctv16_1/index.m3u8?BR=md"]],
        [1, ["CCTV-16 奥林匹克", "http://live.yiwo.uk/tvlive/p2p/cctv16"]],
        [1, ["CCTV-17 农业", "https://ldocctvwbcdbd.a.bdydns.com/ldocctvwbcd/cdrmldcctv17_1/index.m3u8?BR=td"]],
        [1, ["CCTV-17 农业", "https://ldocctvwbcdbd.a.bdydns.com/ldocctvwbcd/cdrmldcctv17_1/index.m3u8?BR=hd"]],
        [1, ["CCTV-17 农业", "https://ldocctvwbcdbd.a.bdydns.com/ldocctvwbcd/cdrmldcctv17_1/index.m3u8?BR=md"]],
        [1, ["CCTV-17 农业", "http://live.yiwo.uk/tvlive/p2p/cctv17"]],
        [1, ["CCTV-5+ 体育赛事", "https://ldcctvwbcdks.v.kcdnvip.com/ldcctvwbcd/cdrmldcctv5plus_1/index.m3u8"]],
        [1, ["CCTV-5+ 体育赛事", "https://ldcctvwbcdks.v.kcdnvip.com/ldcctvwbcd/cdrmldcctv5plus_1/index.m3u8?BR=hd"]],
        [1, ["CCTV-5+ 体育赛事", "https://ldcctvwbcdks.v.kcdnvip.com/ldcctvwbcd/cdrmldcctv5plus_1/index.m3u8?BR=md"]],
        [1, ["风云音乐", "http://live.yiwo.uk/tvlive/p2p/fyyy"]],
        [1, ["风云足球", "http://live.yiwo.uk/tvlive/p2p/fyzq"]],
        [1, ["央视台球", "http://live.yiwo.uk/tvlive/p2p/ystq"]],
        [1, ["高尔夫网球", "http://live.yiwo.uk/tvlive/p2p/gefwq"]],
    // ── 卫视 ──
        [2, ["浙江卫视", "http://ali-xwl.cztv.com/live/channel011080Plxw.m3u8"]],
        [2, ["浙江卫视", "http://live.yiwo.uk/tvlive/p2p/zhejiang"]],
        [2, ["湖南卫视", "http://live.yiwo.uk/tvlive/p2p/hunan"]],
        [2, ["江苏卫视", "http://live.yiwo.uk/tvlive/jstv/jsws"]],
        [2, ["东方卫视", "http://bp-resource-dfl.bestv.cn/155/3/video.m3u8"]],
        [2, ["东方卫视", "http://live.yiwo.uk/tvlive/p2p/dongfang"]],
        [2, ["黑龙江卫视", "https://idclive.hljtv.com:4430/live/hljws_own.m3u8"]],
        [2, ["宁夏卫视", "https://hls.nxhhy.cn/live/nxws1M.m3u8"]],
        [2, ["甘肃卫视", "https://live.gstv.com.cn/live/oxfhvoy.m3u8"]],
        [2, ["优漫卡通", "http://live.yiwo.uk/tvlive/jstv/ymkt"]],
        [2, ["延边卫视", "http://srs.iyb983.cn/video/CYS/index.m3u8"]],
        [2, ["金鹰卡通", "http://live.yiwo.uk/tvlive/p2p/hnjykt"]],
    // ── 4K ──
        [5, ["东方卫视4K", "http://bp-resource-dfl.bestv.cn/148/3/video.m3u8"]],
        [5, ["江苏卫视4K", "http://live.yiwo.uk/tvlive/jstv/jsws4k"]],
    // ── 新闻 ──
        [3, ["新加坡亚洲新闻", "http://live.yiwo.uk/tvlive/p2p/channelnewsasia"]],
        [3, ["TVB无线新闻", "http://live.yiwo.uk/tvlive/p2p/tvbNews"]],
        [3, ["凤凰卫视中文台", "http://live.yiwo.uk/tvlive/p2p/HDPhxChinese"]],
        [3, ["凤凰卫视资讯台", "http://live.yiwo.uk/tvlive/p2p/HDPhxInfonews"]],
        [3, ["凤凰卫视香港台", "http://live.yiwo.uk/tvlive/p2p/HDPhxHK"]],
        [3, ["NOW 新闻台", "http://live.yiwo.uk/tvlive/p2p/nowNews"]],
        [3, ["HOY 资讯台", "http://live.yiwo.uk/tvlive/p2p/hottv78"]],
        [3, ["HOY 财经台", "http://live.yiwo.uk/tvlive/p2p/hoy76"]],
    // ── 影视 ──
        [4, ["TVB 功夫台", "http://live.yiwo.uk/tvlive/p2p/tvbgft"]],
        [4, ["CHC影迷电影", "http://live.yiwo.uk/tvlive/p2p/chchd"]],
        [4, ["CHC动作电影", "http://live.yiwo.uk/tvlive/p2p/chcaction"]],
        [4, ["CHC家庭影院", "http://live.yiwo.uk/tvlive/p2p/CHCHomeTheater"]],
        [4, ["美亞電影台", "http://live.yiwo.uk/tvlive/p2p/MeiAhMovieChannel"]],
        [4, ["天映經典", "http://live.yiwo.uk/tvlive/p2p/CelestialClassicMovies"]],
        [4, ["HBO HD", "http://live.yiwo.uk/tvlive/p2p/HBOHD"]],
        [4, ["HBO 家庭影院", "http://live.yiwo.uk/tvlive/p2p/HBOfamilyHD"]],
        [4, ["HBO 强档影院", "http://live.yiwo.uk/tvlive/p2p/HBOHitsHD"]],
        [4, ["HBO 原创影院", "http://live.yiwo.uk/tvlive/p2p/HBOSignature"]],
        [4, ["天映频道", "http://live.yiwo.uk/tvlive/p2p/CELESTIALHD"]],
        [4, ["私人影院", "http://live.yiwo.uk/tvlive/p2p/cinep"]],
        [4, ["東森洋片", "http://live.yiwo.uk/tvlive/p2p/dsyp"]],
        [4, ["東森电影", "http://live.yiwo.uk/tvlive/p2p/dsdy"]],
        [4, ["東森戲劇", "http://live.yiwo.uk/tvlive/p2p/dsxj"]],
        [4, ["HBO", "http://live.yiwo.uk/tvlive/p2p/hbotw"]],
        [4, ["龍翔時代", "http://live.yiwo.uk/tvlive/p2p/lstime"]],
        [4, ["华纳影视", "http://live.yiwo.uk/tvlive/p2p/warnertv"]],
        [4, ["Now 爆谷台", "http://live.yiwo.uk/tvlive/p2p/nowbg"]],
        [4, ["好莱坞电影", "http://live.yiwo.uk/tvlive/p2p/HAOLAIWU"]],
        [4, ["NOW 星影台", "http://live.yiwo.uk/tvlive/p2p/bgxy"]],
        [4, ["ROCK 动作电影", "http://live.yiwo.uk/tvlive/p2p/ROCKAction"]],
        [4, ["CINEMAX", "http://live.yiwo.uk/tvlive/p2p/cinemax"]],
        [4, ["緯來電影台", "http://live.yiwo.uk/tvlive/p2p/wldy"]],
        [4, ["CatchPlay 电影台", "http://live.yiwo.uk/tvlive/p2p/CatchPlay"]],
        [4, ["天映 CM+", "http://live.yiwo.uk/tvlive/p2p/cm"]],
        [4, ["美亚电影HD", "http://live.yiwo.uk/tvlive/p2p/MEIYACN"]],
        [4, ["龍華電影", "http://live.yiwo.uk/tvlive/p2p/LTVMovies"]],
        [4, ["苏州电影", "https://live-auth.51kandianshi.com/szgd/csztv4.m3u8"]],
        [4, ["KIX HD", "http://live.yiwo.uk/tvlive/p2p/kix"]],
        [4, ["POPC", "http://live.yiwo.uk/tvlive/p2p/popc"]],
        [4, ["Trill 恐怖台", "http://live.yiwo.uk/tvlive/p2p/Trill"]],
        [4, ["龙华戏剧", "http://live.yiwo.uk/tvlive/p2p/lhxj"]],
    // ── 体育 ──
        [6, ["纬来体育", "http://live.yiwo.uk/tvlive/p2p/wlty"]],
        [6, ["广东体育", "http://live.yiwo.uk/tvlive/p2p/gdty"]],
        [6, ["TVB 18台", "http://live.yiwo.uk/tvlive/p2p/tvb18"]],
    // ── 儿童 ──
        [8, ["東森幼幼", "http://live.yiwo.uk/tvlive/p2p/dsyy"]],
        [8, ["CN 卡通", "http://live.yiwo.uk/tvlive/p2p/cnkt"]],
        [8, ["MOMO 亲子台", "http://live.yiwo.uk/tvlive/p2p/momomod"]],
        [8, ["甘肃少儿", "https://live.gstv.com.cn/live/456r6be.m3u8"]],
        [8, ["黑龙江少儿", "https://idclive.hljtv.com:4430/live/hljse_hd.m3u8"]],
        [8, ["龙华卡通", "http://live.yiwo.uk/tvlive/p2p/lhkt"]],
    // ── 纪录 ──
        [9, ["Discovery 探索", "http://live.yiwo.uk/tvlive/p2p/Discovery"]],
        [9, ["動物星球", "http://live.yiwo.uk/tvlive/p2p/dwxq"]],
        [9, ["BBC Lifestyle", "http://live.yiwo.uk/tvlive/p2p/BBCLifestyle"]],
    // ── 港澳 ──
        [10, ["TVB 翡翠台", "http://live.yiwo.uk/tvlive/p2p/jade"]],
        [10, ["TVB 星河", "http://live.yiwo.uk/tvlive/p2p/tvbxinghe"]],
        [10, ["TVB Plus", "http://live.yiwo.uk/tvlive/p2p/tvbPlus"]],
        [10, ["TVB明珠台", "http://live.yiwo.uk/tvlive/p2p/tvbPearl"]],
        [10, ["Viu TV", "http://live.yiwo.uk/tvlive/p2p/ViuTV"]],
        [10, ["ViuTV six", "http://live.yiwo.uk/tvlive/p2p/ViuTVsix"]],
        [10, ["港台电视31", "http://live.yiwo.uk/tvlive/p2p/rthktv31"]],
        [10, ["港台电视32", "http://live.yiwo.uk/tvlive/p2p/rthktv32"]],
        [10, ["澳门澳视", "http://live.yiwo.uk/tvlive/p2p/TDMOuMun"]],
        [10, ["莲花卫视", "http://live.yiwo.uk/tvlive/p2p/LotusTV"]],
        [10, ["澳门 Macau", "http://live.yiwo.uk/tvlive/p2p/AMacau"]],
        [10, ["HOY TV", "http://live.yiwo.uk/tvlive/p2p/HOYTV"]],
        [10, ["TVB黄金台", "http://live.yiwo.uk/tvlive/p2p/tvbsuper"]],
    // ── 地方 ──
        [12, ["广东珠江", "http://8.138.7.223/tv/gdzj.m3u8"]],
        [12, ["广东珠江", "http://live.yiwo.uk/tvlive/p2p/gdzj"]],
        [12, ["甘肃文化影视", "https://live.gstv.com.cn/live/lg2va3a.m3u8"]],
        [12, ["甘肃公共应急", "https://live.gstv.com.cn/live/c6gljof.m3u8"]],
        [12, ["江苏城市", "http://live.yiwo.uk/tvlive/jstv/jscs"]],
        [12, ["江苏公共新闻", "http://live.yiwo.uk/tvlive/jstv/jsxw"]],
        [12, ["江苏综艺", "http://live.yiwo.uk/tvlive/jstv/jszy"]],
        [12, ["江苏影视", "http://live.yiwo.uk/tvlive/jstv/jsys"]],
        [12, ["江苏体育休闲", "http://live.yiwo.uk/tvlive/jstv/jsxx"]],
        [12, ["江苏教育", "http://live.yiwo.uk/tvlive/jstv/jsjy"]],
        [12, ["江苏国际", "http://live.yiwo.uk/tvlive/jstv/jsgj"]],
        [12, ["黑龙江影视", "https://idclive.hljtv.com:4430/live/hljys_hd.m3u8"]],
        [12, ["黑龙江文体", "https://idclive.hljtv.com:4430/live/hljwy_hd.m3u8"]],
        [12, ["黑龙江都市", "https://idclive.hljtv.com:4430/live/dushi_hd.m3u8"]],
        [12, ["黑龙江新闻法治", "https://idclive.hljtv.com:4430/live/hljxw_hd.m3u8"]],
        [12, ["黑龙江农业科教", "https://idclive.hljtv.com:4430/live/hljgg_hd.m3u8"]],
    // ── 其它 ──
        [11, ["新加坡8频道", "http://live.yiwo.uk/tvlive/p2p/channel8"]],
        [11, ["CHANNEL U", "http://live.yiwo.uk/tvlive/p2p/channelu"]],
        [11, ["東森综合", "http://live.yiwo.uk/tvlive/p2p/dszh"]],
        [11, ["MTV", "http://live.yiwo.uk/tvlive/p2p/mtvhd"]],
        [11, ["成都新闻综合", "https://cdn1.cditv.cn/cdtv1high/CDTV1High.flv/playlist.m3u8"]],
        [11, ["成都经济资讯", "https://cdn1.cditv.cn/cdtv2high/CDTV2High.flv/playlist.m3u8"]],
        [11, ["成都都市生活", "https://cdn1.cditv.cn/cdtv3high/CDTV3High.flv/playlist.m3u8"]],
        [11, ["成都影视文艺", "https://cdn1.cditv.cn/cdtv4high/CDTV4High.flv/playlist.m3u8"]],
        [11, ["成都公共频道", "https://cdn1.cditv.cn/cdtv5high/CDTV5High.flv/playlist.m3u8"]],
        [11, ["成都少儿频道", "https://cdn1.cditv.cn/cdtv6high/CDTV6High.flv/playlist.m3u8"]],
        [11, ["成都蓉城先锋", "https://cdn1.cditv.cn/dangjiaohigh/dangjiaoHigh.flv/playlist.m3u8"]],
        [11, ["TVN", "http://live.yiwo.uk/tvlive/p2p/tvn"]],
        [11, ["苏州新闻", "https://live-auth.51kandianshi.com/szgd/csztv1.m3u8"]],
        [11, ["苏州经济", "https://live-auth.51kandianshi.com/szgd/csztv2.m3u8"]],
        [11, ["苏州文化", "https://live-auth.51kandianshi.com/szgd/csztv3.m3u8"]],
        [11, ["苏州生活", "https://live-auth.51kandianshi.com/szgd/csztv5.m3u8"]],
        [11, ["汕尾综合", "https://iswtv.swrtv.com/live/xwzhpd.m3u8"]],
        [11, ["东莞新闻综合", "https://stream.sun0769.com/dgrtv1/mp4tv1_1500/index.m3u8"]]
]

// ============ req 包裝 ============
async function httpGet(url, headers) {
    try {
        const res = await req(url, { headers: headers || {} })
        return res && res.content !== undefined ? String(res.content) : ''
    } catch (e) {
        console.log('[tvlive] get error:', String(url).slice(0, 60), e)
        return ''
    }
}

// ============ 播放清單抓取 + 相對網址改絕對(proxy 模式用)============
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

async function getPlaylist(url) {
    const h = { 'user-agent': CFG.ua, accept: 'application/vnd.apple.mpegurl,*/*' }
    let body = await httpGet(url, h)
    if (body.indexOf('#EXTM3U') !== 0) body = await httpGet(url, h)
    return body.indexOf('#EXTM3U') === 0 ? rewritePlaylist(body, url) : null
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
        console.log('[tvlive] init ok. list=', CFG.list || '(built-in snapshot 2026-12-06)')
    } catch (e) {
        console.log('[tvlive] init error:', e)
    }
}

async function live() {
    if (CFG.list) {
        const txt = await httpGet(CFG.list, { 'user-agent': CFG.ua })
        if (txt && /#genre#/.test(txt)) return txt
        console.log('[tvlive] ext.list fetch fail → fallback built-in')
    }
    let js2Base = null
    if (CFG.proxy) {
        try {
            js2Base = await js2Proxy(true, siteType, siteKey, 'tvlive/', {})
        } catch (e) {
            console.log('[tvlive] js2Proxy unavailable, fallback to plain proxy://')
        }
    }
    const mkUrl = js2Base
        ? function (i) { return js2Base + i }
        : function (i) { return 'proxy://tvlive/' + i + '/index.m3u8' }
    const out = []
    const gname = {}
    for (const g of GROUPS) gname[g[0]] = g[1]
    let n = 0
    let curG = -1
    let buf = []
    for (const item of CH) {
        const url = CFG.proxy ? mkUrl(n) : item[1][1]
        const isJstv = String(url).indexOf('/tvlive/jstv/') >= 0
        const keep = CFG.onlyJstv ? isJstv : (!CFG.skipJstv || !isJstv)
        if (item[0] !== curG) {
            if (buf.length) {
                out.push(CFG.group + gname[curG] + ',#genre#')
                Array.prototype.push.apply(out, buf)
                buf = []
            }
            curG = item[0]
        }
        n++
        if (!keep) continue
        let u = url
        if (isJstv && CFG.jstvProxy) u = String(u).replace('/tvlive/jstv/', '/tvlive/jstvp/')
        buf.push(String(item[1][0]).replace(/,/g, ' ') + ',' + u)
    }
    if (buf.length) {
        out.push(CFG.group + gname[curG] + ',#genre#')
        Array.prototype.push.apply(out, buf)
    }
    if (CFG.diag) {
        out.push('🔧診斷,#genre#')
        let probe = ''
        try {
            const t = await httpGet('https://api.aliiptv.com/static/channel/j1796509635_9rDtf7nb.json', { 'user-agent': CFG.ua })
            probe = '官網頻道表:' + (t.indexOf('channels') >= 0 ? 'OK' : 'FAIL')
        } catch (e) { probe = '官網頻道表:ERR' }
        out.push('🔧' + probe + ' / 內建' + CH.length + '線,proxy=' + (CFG.proxy ? 'ON' : 'OFF') + ',' + (CFG.proxy ? mkUrl(0) : CH[0][1][1]))
    }
    console.log('[tvlive] live() ok, lines =', CH.length)
    return out.join('\n')
}

// proxy://tvlive/<序號>/... → 回改寫後的播放清單(proxy 模式用)
async function proxy(segments, headers) {
    if (!segments || segments.length < 2) {
        return JSON.stringify({ code: 400, content: 'invalid' })
    }
    if (segments[0] === 'tvlive') {
        const i = parseInt(segments[1], 10)
        if (!(i >= 0) || i >= CH.length) {
            return JSON.stringify({ code: 400, content: 'bad index' })
        }
        try {
            const body = await getPlaylist(CH[i][1][1])
            if (body === null) {
                return JSON.stringify({ code: 502, content: 'playlist fail' })
            }
            return JSON.stringify({
                code: 200,
                content: body,
                headers: { 'Content-Type': 'application/vnd.apple.mpegurl' }
            })
        } catch (e) {
            console.log('[tvlive] proxy error:', e)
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
