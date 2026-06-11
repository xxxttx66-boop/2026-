/**
 * 淘汰赛对阵动态解析器
 *
 * 根据小组赛结果和淘汰赛赛果，将占位符替换为实际球队名
 *
 * 占位符语法：
 *   W:A  = Group A Winner（A组第一）
 *   R:A  = Group A Runner-up（A组第二）
 *   T:A  = Group A 3rd place（A组第三）
 *   W:r32_1 = Winner of R32 match 1
 *   L:sf_1  = Loser of SF match 1
 */

const fs = require("fs");
const config = require("./fetch-config");

/**
 * 加载比赛数据
 */
function loadMatchData() {
  const source = fs.readFileSync(config.dataFile, "utf8");
  const cleaned = source.replace(/^window\.WC_DATA\s*=\s*/, "").replace(/;?\s*$/, "").trim();
  return (new Function("return (" + cleaned + ")"))();
}

/**
 * 解析单个占位符为实际球队名
 * @param {string} placeholder - "W:A", "R:B", "W:r32_1", "L:sf_1" 等
 * @param {object} context - { groupStandings, matchResults, matches }
 * @returns {string|null} 实际球队名，无法解析则返回 null
 */
function resolvePlaceholder(placeholder, context) {
  if (!placeholder || typeof placeholder !== "string") return null;

  const parts = placeholder.split(":");
  if (parts.length !== 2) return null;

  const type = parts[0];   // W, R, T, L
  const ref = parts[1];    // A, B, ..., r32_1, r16_1, ...

  const { groupStandings, matchResults, matches } = context;

  // 小组排名
  if (ref.length === 1 && ref >= "A" && ref <= "L") {
    const standing = (groupStandings || {})[ref];
    if (!standing) return null;
    if (type === "W") return standing.winner || null;
    if (type === "R") return standing.runnerUp || null;
    if (type === "T") return standing.third || null;
    return null;
  }

  // 淘汰赛结果
  const result = (matchResults || {})[ref];
  if (!result) return null;

  const match = (matches || []).find(function(m) { return m.id === ref; });
  if (!match) return null;

  if (type === "W") {
    // 胜者
    if (result === "home") return match.home;
    if (result === "away") return match.away;
    // 如果 home/away 还是占位符，递归解析
    const homeResolved = resolvePlaceholder(match.home, context);
    const awayResolved = resolvePlaceholder(match.away, context);
    if (homeResolved && awayResolved) {
      if (result === "home") return homeResolved;
      if (result === "away") return awayResolved;
    }
    return null;
  }

  if (type === "L") {
    // 败者
    if (result === "home") return match.away;
    if (result === "away") return match.home;
    const homeResolved = resolvePlaceholder(match.home, context);
    const awayResolved = resolvePlaceholder(match.away, context);
    if (homeResolved && awayResolved) {
      if (result === "home") return awayResolved;
      if (result === "away") return homeResolved;
    }
    return null;
  }

  return null;
}

/**
 * 根据 teamStats 计算小组排名
 * @param {object} teamStats - { teamId: { win, draw } }
 * @param {Array} teams - WC_DATA.teams
 * @returns {object} { A: { winner: "Mexico", runnerUp: "South Africa", third: "South Korea" }, ... }
 */
function computeGroupStandings(teamStats, teams) {
  const standings = {};
  const groups = "ABCDEFGHIJKL".split("");

  for (const g of groups) {
    const groupTeams = (teams || []).filter(function(t) { return t.group === g; });
    const ranked = groupTeams.map(function(t) {
      const stat = (teamStats || {})[t.id] || {};
      return {
        id: t.id,
        name: t.name,
        points: (stat.win || 0) * 3 + (stat.draw || 0),
        win: stat.win || 0,
        draw: stat.draw || 0,
      };
    }).sort(function(a, b) {
      // 主排序：积分；同分按净胜（暂缺）；全零分保持原始顺序不生产假排名
      var diff = b.points - a.points || b.win - a.win || b.draw - a.draw;
      if (diff === 0 && a.points === 0 && b.points === 0) {
        // 全零分不排位，按原始 id 顺序保持稳定
        return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
      }
      return diff;
    });

    // 只有确实存在有效积分时才设置排名（避免全零分生产假排名）
    var hasValidStandings = ranked.some(function(t) { return t.points > 0; });
    standings[g] = {
      winner: hasValidStandings && ranked[0] ? ranked[0].name : null,
      runnerUp: hasValidStandings && ranked[1] ? ranked[1].name : null,
      third: hasValidStandings && ranked[2] ? ranked[2].name : null,
    };
  }

  return standings;
}

/**
 * 解析所有淘汰赛对阵的实际球队名
 * @param {object} stateData - 当前 app-state.json 的 data 对象
 * @returns {object} { resolved: { matchId: { home, away } }, changes }
 */
function resolveAllKnockouts(stateData) {
  const wcData = loadMatchData();
  const matches = wcData.matches || [];
  const teams = wcData.teams || [];

  const teamStats = stateData.teamStats || {};
  const results = stateData.results || {};

  const groupStandings = computeGroupStandings(teamStats, teams);

  // 解析上下文
  const context = {
    groupStandings: groupStandings,
    matchResults: results,
    matches: matches,
  };

  const resolved = {};
  const changes = [];

  for (const match of matches) {
    if (!match.knockout) continue;

    const homeResolved = resolvePlaceholder(match.homePlaceholder, context);
    const awayResolved = resolvePlaceholder(match.awayPlaceholder, context);

    if (homeResolved || awayResolved) {
      resolved[match.id] = {
        home: homeResolved || match.home,
        away: awayResolved || match.away,
      };

      if (homeResolved && homeResolved !== match.home) {
        changes.push({
          matchId: match.id,
          side: "home",
          from: match.home,
          to: homeResolved,
        });
      }
      if (awayResolved && awayResolved !== match.away) {
        changes.push({
          matchId: match.id,
          side: "away",
          from: match.away,
          to: awayResolved,
        });
      }
    }
  }

  return { resolved, changes, groupStandings };
}

/**
 * 根据赛果计算各玩家的积分变化
 * @param {object} stateData - 当前 state data
 * @returns {Array} 活动日志条目
 */
function computeScoreChanges(stateData) {
  const wcData = loadMatchData();
  // 优先使用 state 中的 players，回退 data.js
  const players = (stateData.players && stateData.players.length > 0)
    ? stateData.players
    : (wcData.players || []);
  const matches = wcData.matches || [];
  const teams = wcData.teams || [];

  const results = stateData.results || {};
  const picks = stateData.picks || {};
  const matchPicks = stateData.matchPicks || {};
  const teamStats = stateData.teamStats || {};
  const scorerStats = stateData.scorerStats || {};

  const activities = [];
  const now = new Date().toLocaleString("zh-CN", {
    month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  });

  // 检查比赛结果变化
  for (const match of matches) {
    const result = results[match.id];
    if (!result) continue;

    for (const player of players) {
      const pick = typeof (matchPicks[player] || {})[match.id] === "string"
        ? matchPicks[player][match.id] : "";

      if (pick && pick === result) {
        // 检查是否已经记录过（用 player + matchId + "命中" 组合判重）
        const alreadyLogged = (stateData.activity || []).some(function(a) {
          return a.module === "auto-score" &&
            a.player === player &&
            a.text.indexOf(match.id) >= 0;
        });
        // 注意：上面 a.text.indexOf(match.id) 依赖 text 中包含 matchId
        // 下面生成 text 时已包含 matchId（如 "单场竞猜命中 +2 [g1]: ..."）
        if (!alreadyLogged) {
          activities.push({
            at: now,
            player: player,
            text: "单场竞猜命中 +2 [" + match.id + "]: " + match.home + " vs " + match.away,
            points: 2,
            module: "auto-score",
          });
        }
      }
    }
  }

  return activities;
}

module.exports = {
  resolveAllKnockouts,
  computeScoreChanges,
  computeGroupStandings,
  resolvePlaceholder,
};
