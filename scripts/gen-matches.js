/**
 * 生成完整 104 场比赛赛程
 * 用法: node scripts/gen-matches.js > matches-output.json
 */
const teams = [
  {id:"mex",name:"Mexico",group:"A",zh:"墨西哥",flag:"🇲🇽"},{id:"rsa",name:"South Africa",group:"A",zh:"南非",flag:"🇿🇦"},{id:"kor",name:"South Korea",group:"A",zh:"韩国",flag:"🇰🇷"},{id:"uae",name:"United Arab Emirates",group:"A",zh:"阿联酋",flag:"🇦🇪"},
  {id:"can",name:"Canada",group:"B",zh:"加拿大",flag:"🇨🇦"},{id:"qat",name:"Qatar",group:"B",zh:"卡塔尔",flag:"🇶🇦"},{id:"sui",name:"Switzerland",group:"B",zh:"瑞士",flag:"🇨🇭"},{id:"bih",name:"Bosnia and Herzegovina",group:"B",zh:"波黑",flag:"🇧🇦"},
  {id:"bra",name:"Brazil",group:"C",zh:"巴西",flag:"🇧🇷"},{id:"sco",name:"Scotland",group:"C",zh:"苏格兰",flag:"🏴󠁧󠁢󠁳󠁣󠁴󠁿"},{id:"mar",name:"Morocco",group:"C",zh:"摩洛哥",flag:"🇲🇦"},{id:"hai",name:"Haiti",group:"C",zh:"海地",flag:"🇭🇹"},
  {id:"usa",name:"United States",group:"D",zh:"美国",flag:"🇺🇸"},{id:"par",name:"Paraguay",group:"D",zh:"巴拉圭",flag:"🇵🇾"},{id:"aus",name:"Australia",group:"D",zh:"澳大利亚",flag:"🇦🇺"},{id:"tur",name:"Turkiye",group:"D",zh:"土耳其",flag:"🇹🇷"},
  {id:"ger",name:"Germany",group:"E",zh:"德国",flag:"🇩🇪"},{id:"cuw",name:"Curacao",group:"E",zh:"库拉索",flag:"🇨🇼"},{id:"civ",name:"Cote d'Ivoire",group:"E",zh:"科特迪瓦",flag:"🇨🇮"},{id:"ecu",name:"Ecuador",group:"E",zh:"厄瓜多尔",flag:"🇪🇨"},
  {id:"ned",name:"Netherlands",group:"F",zh:"荷兰",flag:"🇳🇱"},{id:"jpn",name:"Japan",group:"F",zh:"日本",flag:"🇯🇵"},{id:"tun",name:"Tunisia",group:"F",zh:"突尼斯",flag:"🇹🇳"},{id:"ukr",name:"Ukraine",group:"F",zh:"乌克兰",flag:"🇺🇦"},
  {id:"bel",name:"Belgium",group:"G",zh:"比利时",flag:"🇧🇪"},{id:"egy",name:"Egypt",group:"G",zh:"埃及",flag:"🇪🇬"},{id:"irn",name:"Iran",group:"G",zh:"伊朗",flag:"🇮🇷"},{id:"nzl",name:"New Zealand",group:"G",zh:"新西兰",flag:"🇳🇿"},
  {id:"esp",name:"Spain",group:"H",zh:"西班牙",flag:"🇪🇸"},{id:"cpv",name:"Cape Verde",group:"H",zh:"佛得角",flag:"🇨🇻"},{id:"ksa",name:"Saudi Arabia",group:"H",zh:"沙特",flag:"🇸🇦"},{id:"uru",name:"Uruguay",group:"H",zh:"乌拉圭",flag:"🇺🇾"},
  {id:"fra",name:"France",group:"I",zh:"法国",flag:"🇫🇷"},{id:"sen",name:"Senegal",group:"I",zh:"塞内加尔",flag:"🇸🇳"},{id:"nor",name:"Norway",group:"I",zh:"挪威",flag:"🇳🇴"},{id:"bol",name:"Bolivia",group:"I",zh:"玻利维亚",flag:"🇧🇴"},
  {id:"arg",name:"Argentina",group:"J",zh:"阿根廷",flag:"🇦🇷"},{id:"alg",name:"Algeria",group:"J",zh:"阿尔及利亚",flag:"🇩🇿"},{id:"aut",name:"Austria",group:"J",zh:"奥地利",flag:"🇦🇹"},{id:"jor",name:"Jordan",group:"J",zh:"约旦",flag:"🇯🇴"},
  {id:"eng",name:"England",group:"K",zh:"英格兰",flag:"🏴󠁧󠁢󠁥󠁮󠁧󠁿"},{id:"cro",name:"Croatia",group:"K",zh:"克罗地亚",flag:"🇭🇷"},{id:"gha",name:"Ghana",group:"K",zh:"加纳",flag:"🇬🇭"},{id:"pan",name:"Panama",group:"K",zh:"巴拿马",flag:"🇵🇦"},
  {id:"por",name:"Portugal",group:"L",zh:"葡萄牙",flag:"🇵🇹"},{id:"col",name:"Colombia",group:"L",zh:"哥伦比亚",flag:"🇨🇴"},{id:"uzb",name:"Uzbekistan",group:"L",zh:"乌兹别克",flag:"🇺🇿"},{id:"jam",name:"Jamaica",group:"L",zh:"牙买加",flag:"🇯🇲"},
];

const groups = "ABCDEFGHIJKL".split("");
const startDate = new Date("2026-06-11");
const matches = [];
let gIdx = 1;

// === 小组赛 ===
// 按轮次生成：轮1(1v2,3v4) → 轮2(1v3,2v4) → 轮3(4v1,2v3)
// 每天4场来自不同组，确保同队不同天出现
const rounds = [[], [], []]; // 3 轮，每轮 24 场
for (const g of groups) {
  const t = teams.filter((x) => x.group === g);
  rounds[0].push([t[0], t[1], g], [t[2], t[3], g]); // 轮1: 1v2, 3v4
  rounds[1].push([t[0], t[2], g], [t[1], t[3], g]); // 轮2: 1v3, 2v4
  rounds[2].push([t[3], t[0], g], [t[1], t[2], g]); // 轮3: 4v1, 2v3
}

let day = 0;
const slots = [13, 16, 20, 23]; // 北京时间
for (let r = 0; r < 3; r++) {
  // 每轮 24 场，每天 4 场，共 6 天
  const roundFixtures = rounds[r];
  for (let i = 0; i < roundFixtures.length; i += 4) {
    for (let j = 0; j < 4 && i + j < roundFixtures.length; j++) {
      const [h, a, grp] = roundFixtures[i + j];
      const d = new Date(startDate);
      d.setDate(d.getDate() + day);
      const ds = d.toISOString().slice(0, 10);
      const spotlight = (j === 2); // 每天第3场为焦点战
      matches.push({
        id: "g" + gIdx,
        stage: "小组赛",
        date: ds,
        kickoffAt: ds + "T" + String(slots[j]).padStart(2, "0") + ":00:00+08:00",
        home: h.name,
        away: a.name,
        group: grp,
        spotlight,
      });
      gIdx++;
    }
    day++;
  }
}

// === 淘汰赛 ===
// 注意：占位符中的 match ID 使用最终生成的 ID（非局部编号）
// r32: r32_1 ~ r32_16, r16: r16_17 ~ r16_24, qf: qf_25 ~ qf_28, sf: sf_29 ~ sf_30
const koDefs = [
  // 1/16 决赛 16场
  { r: "1/16决赛", d: "2026-07-01", h: "W:A", a: "T:C/D/E" },
  { r: "1/16决赛", d: "2026-07-01", h: "W:B", a: "R:F" },
  { r: "1/16决赛", d: "2026-07-01", h: "W:E", a: "T:G/H/I" },
  { r: "1/16决赛", d: "2026-07-02", h: "R:A", a: "R:C" },
  { r: "1/16决赛", d: "2026-07-02", h: "W:C", a: "T:A/B/F" },
  { r: "1/16决赛", d: "2026-07-02", h: "W:F", a: "T:A/B/C" },
  { r: "1/16决赛", d: "2026-07-03", h: "R:D", a: "R:E" },
  { r: "1/16决赛", d: "2026-07-03", h: "W:G", a: "T:J/K/L" },
  { r: "1/16决赛", d: "2026-07-03", h: "W:D", a: "T:C/D/F" },
  { r: "1/16决赛", d: "2026-07-04", h: "R:G", a: "R:L" },
  { r: "1/16决赛", d: "2026-07-04", h: "W:I", a: "T:E/G/H" },
  { r: "1/16决赛", d: "2026-07-04", h: "W:K", a: "T:A/D/E" },
  { r: "1/16决赛", d: "2026-07-05", h: "R:H", a: "R:K" },
  { r: "1/16决赛", d: "2026-07-05", h: "R:I", a: "R:J" },
  { r: "1/16决赛", d: "2026-07-05", h: "W:J", a: "T:D/E/F" },
  { r: "1/16决赛", d: "2026-07-06", h: "W:L", a: "T:B/G/H" },
  // 1/8 决赛 8场 — 引用 r32_1 ~ r32_16
  { r: "1/8决赛", d: "2026-07-07", h: "W:r32_1", a: "W:r32_2" },
  { r: "1/8决赛", d: "2026-07-07", h: "W:r32_3", a: "W:r32_4" },
  { r: "1/8决赛", d: "2026-07-08", h: "W:r32_5", a: "W:r32_6" },
  { r: "1/8决赛", d: "2026-07-08", h: "W:r32_7", a: "W:r32_8" },
  { r: "1/8决赛", d: "2026-07-09", h: "W:r32_9", a: "W:r32_10" },
  { r: "1/8决赛", d: "2026-07-09", h: "W:r32_11", a: "W:r32_12" },
  { r: "1/8决赛", d: "2026-07-10", h: "W:r32_13", a: "W:r32_14" },
  { r: "1/8决赛", d: "2026-07-10", h: "W:r32_15", a: "W:r32_16" },
  // 1/4 决赛 4场 — 引用 r16_17 ~ r16_24
  { r: "1/4决赛", d: "2026-07-12", h: "W:r16_17", a: "W:r16_18" },
  { r: "1/4决赛", d: "2026-07-12", h: "W:r16_19", a: "W:r16_20" },
  { r: "1/4决赛", d: "2026-07-13", h: "W:r16_21", a: "W:r16_22" },
  { r: "1/4决赛", d: "2026-07-13", h: "W:r16_23", a: "W:r16_24" },
  // 半决赛 — 引用 qf_25 ~ qf_28
  { r: "半决赛", d: "2026-07-16", h: "W:qf_25", a: "W:qf_26" },
  { r: "半决赛", d: "2026-07-17", h: "W:qf_27", a: "W:qf_28" },
  // 季军赛 + 决赛 — 引用 sf_29 ~ sf_30
  { r: "季军赛", d: "2026-07-19", h: "L:sf_29", a: "L:sf_30" },
  { r: "决赛", d: "2026-07-19", h: "W:sf_29", a: "W:sf_30" },
];

let koId = 1;
const koPrefixes = { "1/16决赛": "r32", "1/8决赛": "r16", "1/4决赛": "qf", "半决赛": "sf" };

for (const k of koDefs) {
  const prefix = koPrefixes[k.r] || "";
  const id = prefix ? prefix + "_" + koId : k.r === "季军赛" ? "third" : "final";
  const isLast = k.r === "决赛";

  if (id === "third" || id === "final") {
    // 不增加 koId
  } else {
    koId++;
  }

  matches.push({
    id,
    stage: k.r,
    date: k.d,
    kickoffAt: k.d + (isLast ? "T22:00:00+08:00" : k.r === "半决赛" || k.r === "季军赛" ? "T21:00:00+08:00" : "T20:00:00+08:00"),
    home: k.h,
    away: k.a,
    group: "",
    knockout: true,
    homePlaceholder: k.h,
    awayPlaceholder: k.a,
    spotlight: true, // 淘汰赛全部为焦点战
  });
}

// 统计
const groupMatches = matches.filter((m) => !m.knockout);
const koMatches = matches.filter((m) => m.knockout);
console.error("小组赛:", groupMatches.length, "场");
console.error("淘汰赛:", koMatches.length, "场");
console.error("总计:", matches.length, "场");

// 输出 JSON
console.log(JSON.stringify(matches, null, 2));
