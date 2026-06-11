/**
 * 将生成的 104 场比赛数据整合到 data.js
 * 保留原有的 teams、groups、players、locks、modules 数据
 */
const fs = require("fs");

// 读取生成的比赛数据
const newMatches = JSON.parse(fs.readFileSync("storage/generated-matches.json", "utf8"));

// 读取现有 data.js
let dataJs = fs.readFileSync("data.js", "utf8");

// 找到 matches: [ 位置和对应的结束 ]
const matchesKey = "matches: [";
const startKey = dataJs.indexOf(matchesKey);
if (startKey === -1) { console.error("未找到 matches:"); process.exit(1); }

const bracketStart = startKey + matchesKey.length - 1; // 指向 [
// 从 [ 开始找到匹配的 ]
let depth = 0;
let bracketEnd = -1;
for (let i = bracketStart; i < dataJs.length; i++) {
  if (dataJs[i] === '[') depth++;
  if (dataJs[i] === ']') {
    depth--;
    if (depth === 0) { bracketEnd = i; break; }
  }
}
if (bracketEnd === -1) { console.error("未找到匹配的 ]"); process.exit(1); }

const prefix = dataJs.slice(0, bracketStart + 1);
const suffix = dataJs.slice(bracketEnd);

// 格式化单场比赛
function fmt(m) {
  const parts = [];
  parts.push('    {');
  parts.push('      id: "' + m.id + '",');
  parts.push('      stage: "' + m.stage + '",');
  parts.push('      date: "' + m.date + '",');
  parts.push('      kickoffAt: "' + m.kickoffAt + '",');
  parts.push('      home: "' + m.home + '",');
  parts.push('      away: "' + m.away + '",');
  if (m.group) parts.push('      group: "' + m.group + '",');
  if (m.knockout) {
    parts.push('      knockout: true,');
    parts.push('      homePlaceholder: "' + m.homePlaceholder + '",');
    parts.push('      awayPlaceholder: "' + m.awayPlaceholder + '",');
  }
  parts.push('      spotlight: ' + (m.spotlight ? 'true' : 'false'));
  parts.push('    }');
  return parts.join('\n');
}

const groupMatches = newMatches.filter(function(m) { return !m.knockout; });
const koMatches = newMatches.filter(function(m) { return m.knockout; });

const lines = [''];
lines.push('    // === 小组赛 ' + groupMatches.length + ' 场 ===');
groupMatches.forEach(function(m, i) {
  lines.push(fmt(m) + (i < newMatches.length - 1 ? ',' : ''));
});
lines.push('');
lines.push('    // === 淘汰赛 ' + koMatches.length + ' 场 ===');
koMatches.forEach(function(m, i) {
  lines.push(fmt(m) + (i < koMatches.length - 1 ? ',' : ''));
});
lines.push('  ');

const newDataJs = prefix + lines.join('\n') + ']' + suffix.slice(1);

fs.writeFileSync("data.js", newDataJs);
console.log('data.js 已更新');
console.log('  小组赛:', groupMatches.length);
console.log('  淘汰赛:', koMatches.length);
console.log('  总计:', newMatches.length);

// 语法验证
try {
  const jsContent = newDataJs;
  const extracted = jsContent.replace(/^window\.WC_DATA\s*=\s*/, "").replace(/;?\s*$/, "").trim();
  const data = (new Function("return (" + extracted + ")"))();
  console.log('  语法验证: OK');
  console.log('  首场:', data.matches[0].home, 'vs', data.matches[0].away);
  console.log('  末场:', data.matches[data.matches.length - 1].home, 'vs', data.matches[data.matches.length - 1].away);
} catch (e) {
  console.error('  语法错误:', e.message);
}
