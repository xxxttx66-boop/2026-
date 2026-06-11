/**
 * 用 FIFA 官方赛程更新 data.js
 * 球队变更：阿联酋→捷克, 乌克兰→瑞典, 玻利维亚→伊拉克, 牙买加→刚果(金)
 * 赛程来源：FIFA 官方 2026.6 发布
 * 时间均为北京时间 (UTC+8)，原始 BST (UTC+1) +7h
 */
const fs = require("fs");

// BST → 北京时间 (+7h). 格式: "date" 为比赛日(北京时间), "time" 为北京时间HH:MM
function bst(dateStr, bstTime) {
  // bstTime 如 "20:00", "02:00" 等
  const [h, m] = bstTime.split(":").map(Number);
  let bjHour = h + 7;
  let dayOffset = 0;
  if (bjHour >= 24) { bjHour -= 24; dayOffset = 1; }
  const d = new Date(dateStr);
  if (dayOffset > 0) d.setDate(d.getDate() + dayOffset);
  const ds = d.toISOString().slice(0, 10);
  return { date: ds, kickoff: ds + "T" + String(bjHour).padStart(2, "0") + ":" + String(m).padStart(2, "0") + ":00+08:00" };
}

// === 官方小组赛赛程（BST时间） ===
const groupFixtures = [
  // Group A: Mexico, South Africa, South Korea, Czechia
  { d:"2026-06-11", t:"20:00", h:"Mexico", a:"South Africa", g:"A", s:true },
  { d:"2026-06-12", t:"03:00", h:"South Korea", a:"Czechia", g:"A" },
  { d:"2026-06-18", t:"17:00", h:"Czechia", a:"South Africa", g:"A" },
  { d:"2026-06-18", t:"02:00", h:"Mexico", a:"South Korea", g:"A" },
  { d:"2026-06-24", t:"02:00", h:"Czechia", a:"Mexico", g:"A" },
  { d:"2026-06-24", t:"02:00", h:"South Africa", a:"South Korea", g:"A" },
  // Group B: Canada, Bosnia, Qatar, Switzerland
  { d:"2026-06-12", t:"20:00", h:"Canada", a:"Bosnia and Herzegovina", g:"B", s:true },
  { d:"2026-06-13", t:"20:00", h:"Qatar", a:"Switzerland", g:"B" },
  { d:"2026-06-18", t:"20:00", h:"Switzerland", a:"Bosnia and Herzegovina", g:"B" },
  { d:"2026-06-18", t:"23:00", h:"Canada", a:"Qatar", g:"B" },
  { d:"2026-06-24", t:"20:00", h:"Switzerland", a:"Canada", g:"B" },
  { d:"2026-06-24", t:"20:00", h:"Bosnia and Herzegovina", a:"Qatar", g:"B" },
  // Group C: Brazil, Morocco, Haiti, Scotland
  { d:"2026-06-13", t:"23:00", h:"Brazil", a:"Morocco", g:"C", s:true },
  { d:"2026-06-14", t:"02:00", h:"Haiti", a:"Scotland", g:"C" },
  { d:"2026-06-19", t:"23:00", h:"Scotland", a:"Morocco", g:"C" },
  { d:"2026-06-19", t:"02:00", h:"Brazil", a:"Haiti", g:"C" },
  { d:"2026-06-24", t:"23:00", h:"Scotland", a:"Brazil", g:"C" },
  { d:"2026-06-24", t:"23:00", h:"Morocco", a:"Haiti", g:"C" },
  // Group D: USA, Paraguay, Australia, Turkiye
  { d:"2026-06-13", t:"02:00", h:"United States", a:"Paraguay", g:"D", s:true },
  { d:"2026-06-13", t:"05:00", h:"Australia", a:"Turkiye", g:"D" },
  { d:"2026-06-19", t:"05:00", h:"Turkiye", a:"Paraguay", g:"D" },
  { d:"2026-06-19", t:"20:00", h:"United States", a:"Australia", g:"D" },
  { d:"2026-06-26", t:"03:00", h:"Turkiye", a:"United States", g:"D" },
  { d:"2026-06-26", t:"03:00", h:"Paraguay", a:"Australia", g:"D" },
  // Group E: Germany, Curacao, Cote d'Ivoire, Ecuador
  { d:"2026-06-14", t:"18:00", h:"Germany", a:"Curacao", g:"E", s:true },
  { d:"2026-06-14", t:"00:00", h:"Cote d'Ivoire", a:"Ecuador", g:"E" },
  { d:"2026-06-20", t:"21:00", h:"Germany", a:"Cote d'Ivoire", g:"E" },
  { d:"2026-06-20", t:"01:00", h:"Ecuador", a:"Curacao", g:"E" },
  { d:"2026-06-25", t:"21:00", h:"Ecuador", a:"Germany", g:"E" },
  { d:"2026-06-25", t:"21:00", h:"Curacao", a:"Cote d'Ivoire", g:"E" },
  // Group F: Netherlands, Japan, Sweden, Tunisia
  { d:"2026-06-14", t:"21:00", h:"Netherlands", a:"Japan", g:"F", s:true },
  { d:"2026-06-15", t:"03:00", h:"Sweden", a:"Tunisia", g:"F" },
  { d:"2026-06-20", t:"18:00", h:"Netherlands", a:"Sweden", g:"F" },
  { d:"2026-06-20", t:"00:00", h:"Tunisia", a:"Japan", g:"F" },
  { d:"2026-06-25", t:"00:00", h:"Japan", a:"Sweden", g:"F" },
  { d:"2026-06-25", t:"00:00", h:"Tunisia", a:"Netherlands", g:"F" },
  // Group G: Belgium, Egypt, Iran, New Zealand
  { d:"2026-06-15", t:"20:00", h:"Belgium", a:"Egypt", g:"G", s:true },
  { d:"2026-06-16", t:"02:00", h:"Iran", a:"New Zealand", g:"G" },
  { d:"2026-06-21", t:"20:00", h:"Belgium", a:"Iran", g:"G" },
  { d:"2026-06-22", t:"02:00", h:"New Zealand", a:"Egypt", g:"G" },
  { d:"2026-06-27", t:"04:00", h:"Egypt", a:"Iran", g:"G" },
  { d:"2026-06-27", t:"04:00", h:"New Zealand", a:"Belgium", g:"G" },
  // Group H: Spain, Cape Verde, Saudi Arabia, Uruguay
  { d:"2026-06-15", t:"17:00", h:"Spain", a:"Cape Verde", g:"H", s:true },
  { d:"2026-06-15", t:"23:00", h:"Saudi Arabia", a:"Uruguay", g:"H" },
  { d:"2026-06-21", t:"17:00", h:"Spain", a:"Saudi Arabia", g:"H" },
  { d:"2026-06-21", t:"23:00", h:"Uruguay", a:"Cape Verde", g:"H" },
  { d:"2026-06-27", t:"01:00", h:"Cape Verde", a:"Saudi Arabia", g:"H" },
  { d:"2026-06-27", t:"01:00", h:"Uruguay", a:"Spain", g:"H" },
  // Group I: France, Senegal, Iraq, Norway
  { d:"2026-06-16", t:"20:00", h:"France", a:"Senegal", g:"I", s:true },
  { d:"2026-06-16", t:"23:00", h:"Iraq", a:"Norway", g:"I" },
  { d:"2026-06-22", t:"22:00", h:"France", a:"Iraq", g:"I" },
  { d:"2026-06-23", t:"01:00", h:"Norway", a:"Senegal", g:"I" },
  { d:"2026-06-26", t:"20:00", h:"Norway", a:"France", g:"I" },
  { d:"2026-06-26", t:"20:00", h:"Senegal", a:"Iraq", g:"I" },
  // Group J: Argentina, Algeria, Austria, Jordan
  { d:"2026-06-17", t:"02:00", h:"Argentina", a:"Algeria", g:"J", s:true },
  { d:"2026-06-17", t:"05:00", h:"Austria", a:"Jordan", g:"J" },
  { d:"2026-06-22", t:"18:00", h:"Argentina", a:"Austria", g:"J" },
  { d:"2026-06-23", t:"04:00", h:"Jordan", a:"Algeria", g:"J" },
  { d:"2026-06-28", t:"03:00", h:"Jordan", a:"Argentina", g:"J" },
  { d:"2026-06-28", t:"03:00", h:"Algeria", a:"Austria", g:"J" },
  // Group K: Portugal, DR Congo, Uzbekistan, Colombia
  { d:"2026-06-17", t:"18:00", h:"Portugal", a:"DR Congo", g:"K", s:true },
  { d:"2026-06-18", t:"03:00", h:"Uzbekistan", a:"Colombia", g:"K" },
  { d:"2026-06-23", t:"18:00", h:"Portugal", a:"Uzbekistan", g:"K" },
  { d:"2026-06-24", t:"03:00", h:"Colombia", a:"DR Congo", g:"K" },
  { d:"2026-06-28", t:"00:30", h:"Colombia", a:"Portugal", g:"K" },
  { d:"2026-06-28", t:"00:30", h:"DR Congo", a:"Uzbekistan", g:"K" },
  // Group L: England, Croatia, Ghana, Panama
  { d:"2026-06-17", t:"21:00", h:"England", a:"Croatia", g:"L", s:true },
  { d:"2026-06-18", t:"00:00", h:"Ghana", a:"Panama", g:"L" },
  { d:"2026-06-23", t:"21:00", h:"England", a:"Ghana", g:"L" },
  { d:"2026-06-24", t:"00:00", h:"Panama", a:"Croatia", g:"L" },
  { d:"2026-06-27", t:"22:00", h:"Panama", a:"England", g:"L" },
  { d:"2026-06-27", t:"22:00", h:"Croatia", a:"Ghana", g:"L" },
];

// 生成小组赛
const matches = [];
let gIdx = 1;
for (const f of groupFixtures) {
  const bj = bst(f.d, f.t);
  matches.push({
    id: "g" + gIdx,
    stage: "小组赛",
    date: bj.date,
    kickoffAt: bj.kickoff,
    home: f.h,
    away: f.a,
    group: f.g,
    spotlight: f.s || false,
  });
  gIdx++;
}

// === 淘汰赛 ===
const koDefs = [
  { r:"1/16决赛", d:"2026-06-29", h:"W:A", a:"T:C/D/E" },
  { r:"1/16决赛", d:"2026-06-29", h:"W:B", a:"R:F" },
  { r:"1/16决赛", d:"2026-06-29", h:"W:E", a:"T:G/H/I" },
  { r:"1/16决赛", d:"2026-06-30", h:"R:A", a:"R:C" },
  { r:"1/16决赛", d:"2026-06-30", h:"W:C", a:"T:A/B/F" },
  { r:"1/16决赛", d:"2026-06-30", h:"W:F", a:"T:A/B/C" },
  { r:"1/16决赛", d:"2026-07-01", h:"R:D", a:"R:E" },
  { r:"1/16决赛", d:"2026-07-01", h:"W:G", a:"T:J/K/L" },
  { r:"1/16决赛", d:"2026-07-01", h:"W:D", a:"T:C/D/F" },
  { r:"1/16决赛", d:"2026-07-02", h:"R:G", a:"R:L" },
  { r:"1/16决赛", d:"2026-07-02", h:"W:I", a:"T:E/G/H" },
  { r:"1/16决赛", d:"2026-07-02", h:"W:K", a:"T:A/D/E" },
  { r:"1/16决赛", d:"2026-07-03", h:"R:H", a:"R:K" },
  { r:"1/16决赛", d:"2026-07-03", h:"R:I", a:"R:J" },
  { r:"1/16决赛", d:"2026-07-03", h:"W:J", a:"T:D/E/F" },
  { r:"1/16决赛", d:"2026-07-03", h:"W:L", a:"T:B/G/H" },
  { r:"1/8决赛", d:"2026-07-05", h:"W:r32_1", a:"W:r32_2" },
  { r:"1/8决赛", d:"2026-07-05", h:"W:r32_3", a:"W:r32_4" },
  { r:"1/8决赛", d:"2026-07-06", h:"W:r32_5", a:"W:r32_6" },
  { r:"1/8决赛", d:"2026-07-06", h:"W:r32_7", a:"W:r32_8" },
  { r:"1/8决赛", d:"2026-07-07", h:"W:r32_9", a:"W:r32_10" },
  { r:"1/8决赛", d:"2026-07-07", h:"W:r32_11", a:"W:r32_12" },
  { r:"1/8决赛", d:"2026-07-08", h:"W:r32_13", a:"W:r32_14" },
  { r:"1/8决赛", d:"2026-07-08", h:"W:r32_15", a:"W:r32_16" },
  { r:"1/4决赛", d:"2026-07-10", h:"W:r16_17", a:"W:r16_18" },
  { r:"1/4决赛", d:"2026-07-10", h:"W:r16_19", a:"W:r16_20" },
  { r:"1/4决赛", d:"2026-07-11", h:"W:r16_21", a:"W:r16_22" },
  { r:"1/4决赛", d:"2026-07-11", h:"W:r16_23", a:"W:r16_24" },
  { r:"半决赛", d:"2026-07-15", h:"W:qf_25", a:"W:qf_26" },
  { r:"半决赛", d:"2026-07-16", h:"W:qf_27", a:"W:qf_28" },
  { r:"季军赛", d:"2026-07-18", h:"L:sf_29", a:"L:sf_30" },
  { r:"决赛", d:"2026-07-19", h:"W:sf_29", a:"W:sf_30" },
];

let koId = 1;
const koPrefixes = { "1/16决赛":"r32","1/8决赛":"r16","1/4决赛":"qf","半决赛":"sf" };
for (const k of koDefs) {
  const pfx = koPrefixes[k.r] || "";
  const id = pfx ? pfx+"_"+koId : k.r==="季军赛"?"third":"final";
  if (id !== "third" && id !== "final") koId++;
  const isLast = k.r === "决赛";
  const hour = isLast ? "22:00" : k.r==="半决赛"||k.r==="季军赛" ? "21:00" : "20:00";
  matches.push({
    id, stage: k.r, date: k.d,
    kickoffAt: k.d + "T" + hour + ":00+08:00",
    home: k.h, away: k.a, group: "", knockout: true,
    homePlaceholder: k.h, awayPlaceholder: k.a, spotlight: true,
    odds: { home: 2, draw: 3, away: 2 },
  });
}

// === 输出统计 ===
console.error("小组赛:", matches.filter(m=>!m.knockout).length);
console.error("淘汰赛:", matches.filter(m=>m.knockout).length);
console.error("总计:", matches.length);
console.log(JSON.stringify(matches, null, 2));
