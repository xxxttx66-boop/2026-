/**
 * 赛果抓取主脚本
 *
 * 用法：
 *   node scripts/fetch-match-results.js              # 正式抓取并写入
 *   node scripts/fetch-match-results.js --dry-run    # 干跑模式，不写入
 *
 * 也可作为模块被 server.js 引用：
 *   const { runFetch } = require("./scripts/fetch-match-results");
 *   const summary = await runFetch({ dryRun: false });
 */

const fs = require("fs");
const path = require("path");
const config = require("./fetch-config");

/**
 * 根据配置加载对应的数据源适配器
 */
function loadAdapter() {
  const source = config.source || "espn";
  switch (source) {
    case "api-football":
      return require("./api-football-adapter");
    case "dongqiudi":
      return require("./dongqiudi-adapter");
    case "espn":
      return require("./espn-adapter");
    case "sina":
      throw new Error("新浪体育适配器尚未实现，请使用 espn 或 dongqiudi 源");
    default:
      throw new Error(`未知数据源: ${source}`);
  }
}

/**
 * 从 data.js 中提取 WC_DATA（兼容浏览器 window.WC_DATA 语法）
 */
function loadMatchData() {
  let source = fs.readFileSync(config.dataFile, "utf8");
  // 把 window.WC_DATA = {...}; 提取为纯 JSON 对象
  source = source.replace(/^window\.WC_DATA\s*=\s*/, "").replace(/;?\s*$/, "");
  const fn = new Function("return (" + source + ")");
  const data = fn();
  return data;
}

/**
 * 原子写入 state 文件（与 server.js 一致的策略）
 */
function readState() {
  ensureStorage();
  return JSON.parse(fs.readFileSync(config.stateFile, "utf8"));
}

function writeState(payload) {
  ensureStorage();
  const next = {
    data: payload.data || {},
    updated_at: payload.updated_at || new Date().toISOString()
  };
  const tempFile = config.stateFile + ".tmp";
  fs.writeFileSync(tempFile, JSON.stringify(next, null, 2));
  fs.renameSync(tempFile, config.stateFile);
  return next;
}

function ensureStorage() {
  const dir = path.dirname(config.stateFile);
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(config.stateFile)) {
    writeState({ data: {}, updated_at: new Date().toISOString() });
  }
}

/**
 * 写日志
 */
function appendLog(message, level = "INFO") {
  const timestamp = new Date().toISOString();
  const line = `[${timestamp}] [${level}] ${message}\n`;
  try {
    fs.appendFileSync(config.logFile, line, "utf8");
  } catch (_) {
    console.error("写入日志文件失败:", _.message);
  }
  // 限制日志行数
  trimLog();
}

function trimLog() {
  try {
    if (!fs.existsSync(config.logFile)) return;
    const content = fs.readFileSync(config.logFile, "utf8");
    const lines = content.split("\n").filter(Boolean);
    if (lines.length > config.maxLogLines) {
      fs.writeFileSync(config.logFile, lines.slice(-config.maxLogLines).join("\n") + "\n");
    }
  } catch (_) { /* ignore */ }
}

/**
 * 通过球队名 + 日期匹配 data.js 中的比赛和 API 返回的 fixtures
 *
 * 匹配策略：
 *   1. 同日期
 *   2. 主队名完全匹配
 *   3. 客队名完全匹配
 *
 * 返回 { match, fixture } 的配对数组
 */
function matchFixtures(matches, apiFixtures) {
  const paired = [];

  for (const match of matches) {
    const matchDate = match.date; // "2026-06-11"
    const matchHome = (match.home || "").trim();
    const matchAway = (match.away || "").trim();

    const fixture = apiFixtures.find((f) => {
      return (
        f.date === matchDate &&
        (f.home || "").trim().toLowerCase() === matchHome.toLowerCase() &&
        (f.away || "").trim().toLowerCase() === matchAway.toLowerCase()
      );
    });

    if (fixture) {
      paired.push({ match, fixture });
    }
  }

  return paired;
}

/**
 * 将球员名标准化（去除额外的空格，统一大小写）
 * 用于匹配射手榜数据
 */
function normalizePlayerName(name) {
  return (name || "").trim().replace(/\s+/g, " ");
}

/**
 * 核心：执行一次抓取和更新
 * @param {{ dryRun?: boolean }} options
 * @returns 更新摘要对象
 */
async function runFetch(options = {}) {
  const dryRun = options.dryRun === true;
  const summary = {
    startedAt: new Date().toISOString(),
    dryRun,
    apiOk: false,
    matchesChecked: 0,
    resultsUpdated: 0,
    teamStatsUpdated: 0,
    scorerStatsUpdated: 0,
    errors: [],
    details: []
  };

  // 1. 检查数据源是否可用
  let adapter;
  try {
    adapter = loadAdapter();
  } catch (e) {
    const msg = `加载数据源 "${config.source}" 失败: ${e.message}`;
    summary.errors.push(msg);
    appendLog(msg, "ERROR");
    return summary;
  }

  // 如果是 api-football 源，需要检查 API Key
  if (config.source === "api-football") {
    const apiCfg = config.apiFootball || {};
    if (!apiCfg.apiKey) {
      const msg = "未配置 FOOTBALL_API_KEY 环境变量，跳过抓取。设置: export FOOTBALL_API_KEY=你的Key";
      summary.errors.push(msg);
      appendLog(msg, "WARN");
      return summary;
    }
  }

  // 2. 加载比赛数据
  let wcData;
  try {
    wcData = loadMatchData();
  } catch (e) {
    const msg = "加载 data.js 失败: " + e.message;
    summary.errors.push(msg);
    appendLog(msg, "ERROR");
    return summary;
  }

  const allMatches = wcData.matches || [];
  // 过滤掉含占位符的淘汰赛（对阵未确定，无法匹配 API 数据）
  const matches = allMatches.filter(function(m) {
    if (m.knockout && (m.home.includes(":") || m.away.includes(":"))) return false;
    return true;
  });
  if (!matches.length) {
    const msg = "data.js 中没有可匹配的比赛数据（所有比赛均含占位符）";
    summary.errors.push(msg);
    appendLog(msg, "WARN");
    return summary;
  }

  // 3. 读取当前状态
  let stateWrapper;
  try {
    stateWrapper = readState();
  } catch (e) {
    const msg = "读取 app-state.json 失败: " + e.message;
    summary.errors.push(msg);
    appendLog(msg, "ERROR");
    return summary;
  }

  const state = stateWrapper.data || {};
  state.results = state.results || {};
  state.teamStats = state.teamStats || {};
  state.scorerStats = state.scorerStats || {};
  state.activity = state.activity || [];

  // 4. 获取比赛日期范围
  const dates = [...new Set(matches.map((m) => m.date).filter(Boolean))].sort();
  if (!dates.length) {
    summary.errors.push("没有找到带日期的比赛");
    return summary;
  }

  const fromDate = dates[0];
  const toDate = dates[dates.length - 1];

  appendLog(`[${config.source}] 开始抓取：${fromDate} ~ ${toDate}，共 ${matches.length} 场比赛${dryRun ? " (干跑模式)" : ""}`);

  // 5. 从 API 获取比赛数据
  let apiFixtures = [];
  try {
    apiFixtures = await adapter.fetchFixturesInRange(fromDate, toDate);
    summary.apiOk = true;
    appendLog(`API 返回 ${apiFixtures.length} 场比赛数据`);
  } catch (e) {
    const msg = "API 请求失败: " + e.message;
    summary.errors.push(msg);
    appendLog(msg, "ERROR");
    return summary;
  }

  // 按日期分开获取，增加容错性（fixturesInRange 可能只返回部分数据）
  if (apiFixtures.length < matches.length) {
    for (const date of dates) {
      try {
        const dayFixtures = await adapter.fetchFixturesByDate(date);
        // 合并且去重
        for (const f of dayFixtures) {
          if (!apiFixtures.some((existing) => existing.apiFixtureId === f.apiFixtureId)) {
            apiFixtures.push(f);
          }
        }
      } catch (e) {
        summary.errors.push(`获取 ${date} 比赛失败: ${e.message}`);
      }
    }
    appendLog(`合并后共 ${apiFixtures.length} 场比赛`);
  }

  // 6. 匹配比赛
  const paired = matchFixtures(matches, apiFixtures);
  summary.matchesChecked = paired.length;
  appendLog(`匹配到 ${paired.length} 场比赛`);

  // 7. 更新比赛结果
  for (const { match, fixture } of paired) {
    // 只处理已结束的比赛
    if (fixture.status !== "finished") continue;
    if (!fixture.outcome) continue;

    const currentResult = state.results[match.id];
    const newResult = fixture.outcome;

    if (currentResult === newResult) continue;

    if (!dryRun) {
      state.results[match.id] = newResult;
      const homeZh = (wcData.teams.find((t) => t.name === match.home) || {}).zh || match.home;
      const awayZh = (wcData.teams.find((t) => t.name === match.away) || {}).zh || match.away;
      const resultLabel = { home: `${homeZh}胜`, draw: "平局", away: `${awayZh}胜` }[newResult] || newResult;
      const goalStr = fixture.homeGoals != null ? ` (${fixture.homeGoals}:${fixture.awayGoals})` : "";

      state.activity.unshift({
        at: new Date().toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }),
        player: "系统",
        text: `自动更新赛果：${homeZh} vs ${awayZh}${goalStr} = ${resultLabel}`,
        points: 0,
        module: "auto-fetch"
      });
    }

    summary.resultsUpdated++;
    summary.details.push({
      matchId: match.id,
      home: match.home,
      away: match.away,
      score: `${fixture.homeGoals}:${fixture.awayGoals}`,
      result: fixture.outcome
    });
  }

  // 8. 更新球队积分榜（小组赛阶段可用）
  try {
    const standings = await adapter.fetchStandings();
    let teamStatsChanged = 0;

    for (const row of standings) {
      // 在 WC_DATA 中查找对应球队
      const team = wcData.teams.find(
        (t) => t.name.toLowerCase() === (row.teamName || "").toLowerCase()
      );
      if (!team) continue;

      const currentStats = state.teamStats[team.id] || {};
      const newStats = {
        ...currentStats,
        win: row.win || currentStats.win || 0,
        draw: row.draw || currentStats.draw || 0
      };

      // 检查是否有变化
      if (currentStats.win !== newStats.win || currentStats.draw !== newStats.draw) {
        if (!dryRun) {
          state.teamStats[team.id] = newStats;
        }
        teamStatsChanged++;
      }
    }

    summary.teamStatsUpdated = teamStatsChanged;
    if (teamStatsChanged > 0) {
      appendLog(`更新了 ${teamStatsChanged} 支球队的积分数据`);
    }
  } catch (e) {
    summary.errors.push(`获取积分榜失败: ${e.message}`);
    appendLog(`获取积分榜失败: ${e.message}`, "WARN");
  }

  // 9. 更新射手数据
  try {
    const scorers = await adapter.fetchTopScorers();
    let scorerStatsChanged = 0;

    for (const scorer of scorers) {
      const normalizedName = normalizePlayerName(scorer.playerName);

      // 在 WC_DATA 所有球员名单中查找
      const allSquadPlayers = wcData.teams.flatMap(
        (team) => team.squad.map((name) => ({ name: normalizePlayerName(name), originalName: name }))
      );
      const matchedPlayer = allSquadPlayers.find((p) => p.name === normalizedName);

      if (!matchedPlayer) continue;

      const currentStats = state.scorerStats[matchedPlayer.originalName] || {};
      const newStats = {
        ...currentStats,
        goals: scorer.goals || currentStats.goals || 0,
        assists: scorer.assists || currentStats.assists || 0
      };

      if (currentStats.goals !== newStats.goals || currentStats.assists !== newStats.assists) {
        if (!dryRun) {
          state.scorerStats[matchedPlayer.originalName] = newStats;
        }
        scorerStatsChanged++;
      }
    }

    summary.scorerStatsUpdated = scorerStatsChanged;
    if (scorerStatsChanged > 0) {
      appendLog(`更新了 ${scorerStatsChanged} 名球员的得分数据`);
    }
  } catch (e) {
    summary.errors.push(`获取射手榜失败: ${e.message}`);
    appendLog(`获取射手榜失败: ${e.message}`, "WARN");
  }

  // 10. 解析淘汰赛对阵（根据小组赛结果动态确定球队）
  try {
    const { resolveAllKnockouts, computeScoreChanges } = require("./resolve-knockout");
    const koResult = resolveAllKnockouts(state);

    if (koResult.changes.length > 0) {
      appendLog(`淘汰赛对阵更新了 ${koResult.changes.length} 处占位符`);
      for (const change of koResult.changes) {
        if (!dryRun) {
          state.activity.unshift({
            at: new Date().toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }),
            player: "系统",
            text: `淘汰赛对阵更新：${change.matchId} ${change.side === "home" ? "主" : "客"}队 ${change.from} → ${change.to}`,
            points: 0,
            module: "auto-fetch"
          });
        }
        summary.details.push({
          type: "knockout-resolve",
          matchId: change.matchId,
          side: change.side,
          from: change.from,
          to: change.to
        });
      }
    }
  } catch (e) {
    summary.errors.push(`淘汰赛解析失败: ${e.message}`);
    appendLog(`淘汰赛解析失败: ${e.message}`, "WARN");
  }

  // 11. 自动计算积分变化
  try {
    const { computeScoreChanges } = require("./resolve-knockout");
    const scoreActs = computeScoreChanges(state);

    if (scoreActs.length > 0) {
      appendLog(`自动计算了 ${scoreActs.length} 条积分变化`);
      if (!dryRun) {
        for (const act of scoreActs) {
          state.activity.unshift(act);
        }
      }
    }
  } catch (e) {
    summary.errors.push(`积分计算失败: ${e.message}`);
    appendLog(`积分计算失败: ${e.message}`, "WARN");
  }

  // 12. 记录积分走势
  try {
    const players = state.players && state.players.length > 0 ? state.players : (wcData.players || []);

    // 计算每个玩家的总分
    const scores = {};
    for (const player of players) {
      const pick = state.picks && state.picks[player] ? state.picks[player] : {};
      const mp = state.matchPicks && state.matchPicks[player] ? state.matchPicks[player] : {};

      let forecast = 0;
      const res = state.results || {};
      if (res.champion && pick.champion === res.champion) forecast += 20;
      if (res.runnerUp && pick.runnerUp === res.runnerUp) forecast += 10;
      if (res.top4 && res.top4.length) forecast += (pick.top4 || []).filter(function(id) { return res.top4.includes(id); }).length * 2;
      if (res.goldenBoot && pick.goldenBoot === res.goldenBoot) forecast += 10;
      if (res.goldenBall && pick.goldenBall === res.goldenBall) forecast += 10;

      const teamsScore = (pick.teams || []).reduce(function(sum, id) {
        var stat = (state.teamStats || {})[id] || {};
        return sum + (stat.win || 0) * 2 + (stat.draw || 0) + (stat.r16 || 0) * 3 + (stat.qf || 0) * 5 + (stat.sf || 0) * 8 + (stat.runnerUp || 0) * 10 + (stat.champion || 0) * 15;
      }, 0);

      const scorersScore = (pick.scorers || []).reduce(function(sum, name) {
        var stat = (state.scorerStats || {})[name] || {};
        return sum + (stat.goals || 0) * 2 + (stat.assists || 0) + (stat.goldenBoot ? 10 : 0);
      }, 0);

      const matchesScore = Object.entries(mp).reduce(function(sum, entry) {
        var mid = entry[0], pred = entry[1];
        var r = (state.results || {})[mid];
        var base = (r && pred === r) ? 2 : 0;
        // 冷门奖励：唯一猜中 +2
        if (base > 0) {
          var othersGuessed = players.filter(function(p) { return p !== player && (state.matchPicks && state.matchPicks[p] || {})[mid] === r; }).length;
          if (othersGuessed === 0) base += 2;
        }
        return sum + base;
      }, 0);

      // 黑马签
      var darkHorseScore = 0;
      if (pick.darkHorse) {
        var dhStat = (state.teamStats || {})[pick.darkHorse] || {};
        if (dhStat.r16) darkHorseScore += 3;
        if (dhStat.qf) darkHorseScore += 5;
        if (dhStat.sf) darkHorseScore += 8;
        if (dhStat.runnerUp) darkHorseScore += 10;
        if (dhStat.champion) darkHorseScore += 12;
      }

      scores[player] = Math.round(forecast + teamsScore + scorersScore + matchesScore + darkHorseScore);
    }

    // 只记录有变化的
    state.scoreHistory = state.scoreHistory || [];
    var lastEntry = state.scoreHistory[state.scoreHistory.length - 1];
    var hasChange = !lastEntry || players.some(function(p) { return lastEntry.scores[p] !== scores[p]; });

    if (hasChange) {
      var dateStr = new Date().toISOString().slice(0, 10);
      state.scoreHistory.push({ date: dateStr, scores: scores });
      // 保留最近 60 条
      if (state.scoreHistory.length > 60) state.scoreHistory = state.scoreHistory.slice(-60);
      summary.scoreHistoryUpdated = true;
    }
  } catch (e) {
    summary.errors.push("积分走势记录失败: " + e.message);
  }

  // 13. 裁剪活动日志
  if (!dryRun) {
    state.activity = state.activity.slice(0, 80);
  }

  // 14. 写入文件
  if (!dryRun) {
    try {
      writeState({ data: state });
      appendLog(`写入成功：${summary.resultsUpdated} 场赛果, ${summary.teamStatsUpdated} 队积分, ${summary.scorerStatsUpdated} 名射手`);
    } catch (e) {
      const msg = "写入 app-state.json 失败: " + e.message;
      summary.errors.push(msg);
      appendLog(msg, "ERROR");
    }
  } else {
    appendLog("干跑模式完成，未实际写入");
  }

  summary.completedAt = new Date().toISOString();
  return summary;
}

// === 命令行入口 ===
if (require.main === module) {
  const dryRun = process.argv.includes("--dry-run") || process.argv.includes("--dry");
  const diagnose = process.argv.includes("--diagnose");

  async function main() {
    if (diagnose) {
      console.log(`=== ${config.source} API 诊断模式 ===\n`);
      try {
        const adapter = loadAdapter();
        if (typeof adapter.testConnection === "function") {
          const result = await adapter.testConnection();
          console.log(JSON.stringify(result, null, 2));
        } else {
          console.log("当前适配器不支持诊断功能");
        }
      } catch (e) {
        console.error("诊断失败:", e.message);
      }
      process.exit(0);
    }

    if (dryRun) {
      console.log("=== 干跑模式，不会实际写入数据 ===\n");
    }

    const summary = await runFetch({ dryRun });
    console.log(JSON.stringify(summary, null, 2));
    if (summary.errors.length > 0) {
      console.log("\n⚠️  抓取过程中出现错误:");
      summary.errors.forEach((e) => console.log("  -", e));
      console.log("\n💡 提示：运行 node scripts/fetch-match-results.js --diagnose 诊断 API 连通性");
    }
    process.exit(summary.errors.length > 0 ? 1 : 0);
  }

  main();
}

module.exports = { runFetch };
