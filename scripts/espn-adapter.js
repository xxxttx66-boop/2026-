/**
 * ESPN 公开 API 适配器
 *
 * 使用 ESPN 免费公开 API 获取世界杯比赛数据
 * 无需注册、无需 API Key、全球可访问
 *
 * API 文档（非官方）：
 *   https://github.com/akeaswaran/espn-fantasy-api
 *
 * 数据接口（与 api-football-adapter.js 保持一致）：
 *   - fetchFixturesByDate(dateStr)  → [{ home, away, homeGoals, awayGoals, status, stage }]
 *   - fetchFixturesInRange(from, to) → [{ home, away, homeGoals, awayGoals, status, stage, date }]
 *   - fetchStandings()              → [{ teamName, group, win, draw, loss, points }]
 *   - fetchTopScorers()             → [{ playerName, teamName, goals, assists }]
 */

const https = require("https");
const http = require("http");
const config = require("./fetch-config");

// ESPN 世界杯 API 基础 URL
const ESPN_BASE = "https://site.api.espn.com/apis/site/v2/sports/soccer/fifa.world";

/**
 * 发起 HTTP/HTTPS GET 请求（零依赖）
 */
function httpGet(urlStr) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlStr);
    const isHttps = url.protocol === "https:";
    const transport = isHttps ? https : http;

    const reqOptions = {
      hostname: url.hostname,
      port: url.port || (isHttps ? 443 : 80),
      path: url.pathname + url.search,
      method: "GET",
      headers: {
        "User-Agent": "WorldCupApp/1.0",
        "Accept": "application/json",
        "Accept-Language": "zh-CN,en;q=0.9",
      },
      timeout: 15000
    };

    if (config.debug) {
      console.log("[ESPN] GET", url.pathname + url.search);
    }

    const req = transport.request(reqOptions, (res) => {
      // 处理重定向
      if (res.statusCode === 301 || res.statusCode === 302) {
        const redirectUrl = res.headers.location;
        if (redirectUrl) {
          httpGet(redirectUrl).then(resolve).catch(reject);
          return;
        }
      }

      let data = "";
      res.on("data", (chunk) => { data += chunk; });
      res.on("end", () => {
        if (res.statusCode !== 200) {
          reject(new Error(`ESPN 返回状态码 ${res.statusCode}: ${data.slice(0, 200)}`));
          return;
        }
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(new Error(`ESPN 返回数据解析失败: ${e.message}`));
        }
      });
    });

    req.on("error", (e) => reject(new Error(`ESPN 网络请求失败: ${e.message}`)));
    req.on("timeout", () => { req.destroy(); reject(new Error("ESPN 请求超时（15 秒）")); });
    req.end();
  });
}

/**
 * 根据进球数计算结果
 */
function outcomeFromGoals(homeGoals, awayGoals) {
  if (homeGoals == null || awayGoals == null) return null;
  if (homeGoals > awayGoals) return "home";
  if (homeGoals < awayGoals) return "away";
  return "draw";
}

/**
 * 解析比赛状态
 * ESPN status.type.state: "pre" | "in" | "post"
 */
function parseStatus(state, completed) {
  if (completed || state === "post") return "finished";
  if (state === "in") return "live";
  return "scheduled";
}

/**
 * 将 ESPN event 对象映射为内部格式
 */
function mapEspnEvent(event) {
  const competition = (event.competitions || [])[0] || {};
  const competitors = competition.competitors || [];
  const home = competitors.find((c) => c.homeAway === "home") || {};
  const away = competitors.find((c) => c.homeAway === "away") || {};

  const homeTeam = (home.team || {}).displayName || "";
  const awayTeam = (away.team || {}).displayName || "";
  const homeGoals = home.score != null ? Number(home.score) : null;
  const awayGoals = away.score != null ? Number(away.score) : null;

  const statusType = (event.status || {}).type || {};

  return {
    apiFixtureId: event.id,
    date: (event.date || "").slice(0, 10),
    status: parseStatus(statusType.state, statusType.completed),
    stage: (event.group || event.round || competition.type || {}).name || "小组赛",
    home: (homeTeam || "").trim(),
    away: (awayTeam || "").trim(),
    homeGoals,
    awayGoals,
    outcome: outcomeFromGoals(homeGoals, awayGoals)
  };
}

/**
 * 获取某一天的所有比赛
 * @param {string} dateStr - "YYYY-MM-DD" 格式
 */
async function fetchFixturesByDate(dateStr) {
  // ESPN date 参数格式: YYYYMMDD
  const espnDate = dateStr.replace(/-/g, "");
  const url = `${ESPN_BASE}/scoreboard?dates=${espnDate}`;

  try {
    const result = await httpGet(url);
    const events = result.events || [];
    const fixtures = events.map(mapEspnEvent);

    if (config.debug) {
      console.log(`[ESPN] ${dateStr} 获取到 ${fixtures.length} 场比赛`);
    }
    return fixtures;
  } catch (e) {
    if (config.debug) console.log(`[ESPN] ${dateStr} 获取失败:`, e.message);
    return [];
  }
}

/**
 * 获取日期范围内的所有比赛
 * ESPN 的 scoreboard 接口默认返回近期比赛，我们按天获取
 */
async function fetchFixturesInRange(from, to) {
  // ESPN 的 scoreboard 默认返回当周比赛，可能包含整个日期范围
  // 先试一次性获取
  try {
    const url = `${ESPN_BASE}/scoreboard`;
    const result = await httpGet(url);
    const events = result.events || [];
    const allFixtures = events
      .map(mapEspnEvent)
      .filter((f) => f.date >= from && f.date <= to);

    if (config.debug) {
      console.log(`[ESPN] ${from} ~ ${to} 一次获取到 ${allFixtures.length} 场比赛`);
    }
    // 只有当有数据时才直接返回，空 events 降级到按天查询
    if (allFixtures.length > 0) return allFixtures;
    if (config.debug) console.log(`[ESPN] 批量查询返回空，降级到按天查询`);
  } catch (e) {
    if (config.debug) console.log(`[ESPN] 批量获取失败:`, e.message);
  }

  // 回退：按天获取
  const allFixtures = [];
  const seen = new Set();
  const start = new Date(from);
  const end = new Date(to);

  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const dateStr = d.toISOString().slice(0, 10);
    try {
      const fixtures = await fetchFixturesByDate(dateStr);
      for (const f of fixtures) {
        if (!seen.has(f.apiFixtureId)) {
          seen.add(f.apiFixtureId);
          allFixtures.push(f);
        }
      }
    } catch (_) { /* skip */ }
  }

  return allFixtures;
}

/**
 * 获取小组积分榜
 * ESPN standings API
 */
async function fetchStandings() {
  try {
    const url = `${ESPN_BASE}/standings`;
    const result = await httpGet(url);

    const allTeams = [];
    const standingsGroups = result.children || result.standings || [];

    for (const group of standingsGroups) {
      const groupName = group.name || group.group || "";
      const entries = group.standings || group.entries || [];

      for (const entry of entries) {
        const team = entry.team || {};
        const stats = entry.stats || [];

        // 从 stats 数组中提取 win/draw/loss
        const getStat = (name) => {
          const s = stats.find((s) => s.name === name || s.abbreviation === name);
          return s ? Number(s.value || s.displayValue || 0) : 0;
        };

        allTeams.push({
          teamName: (team.displayName || team.name || "").trim(),
          group: groupName.replace("Group ", "").replace("组", ""),
          win: getStat("wins") || getStat("W") || entry.win || 0,
          draw: getStat("draws") || getStat("D") || entry.draw || 0,
          loss: getStat("losses") || getStat("L") || entry.loss || 0,
          points: getStat("points") || getStat("P") || entry.points || 0
        });
      }
    }

    if (config.debug) {
      console.log(`[ESPN] 获取到 ${allTeams.length} 支球队积分`);
    }
    return allTeams;
  } catch (e) {
    if (config.debug) console.log(`[ESPN] 积分榜获取失败:`, e.message);
    return [];
  }
}

/**
 * 获取射手榜
 * ESPN 的 scorer 数据在 summary 接口中
 * 注意：ESPN 没有直接的全球射手榜 API，需要从每场比赛摘要中汇总
 * 这里返回空数组，射手数据建议从其他源获取或手动录入
 */
async function fetchTopScorers() {
  // ESPN 公开 API 不直接提供射手榜
  // 射手数据可后续通过比赛摘要汇总获取
  if (config.debug) {
    console.log("[ESPN] ESPN API 不直接提供射手榜，建议使用其他数据源或手动维护");
  }
  return [];
}

/**
 * 诊断接口：测试 ESPN API 连通性
 */
async function testConnection() {
  const results = { tested: [], summary: {} };

  const tests = [
    { name: "scoreboard", url: `${ESPN_BASE}/scoreboard` },
    { name: "standings", url: `${ESPN_BASE}/standings` },
  ];

  for (const test of tests) {
    try {
      const result = await httpGet(test.url);
      const eventCount = (result.events || []).length;
      const groupCount = (result.children || result.standings || []).length;
      results.tested.push({
        name: test.name,
        status: "ok",
        events: eventCount,
        groups: groupCount,
        sample: eventCount > 0
          ? JSON.stringify(mapEspnEvent(result.events[0]))
          : groupCount > 0
            ? `共 ${groupCount} 个小组`
            : "空数据（世界杯尚未开赛？）"
      });
    } catch (e) {
      results.tested.push({ name: test.name, status: "error", error: e.message });
    }
  }

  const allOk = results.tested.every((t) => t.status === "ok");
  results.summary = {
    espnAccessible: allOk,
    suggestion: allOk
      ? "ESPN API 正常可用，可以自动获取比赛数据"
      : "ESPN API 不可达，建议尝试其他数据源或检查网络"
  };

  return results;
}

module.exports = {
  fetchFixturesByDate,
  fetchFixturesInRange,
  fetchStandings,
  fetchTopScorers,
  testConnection
};
