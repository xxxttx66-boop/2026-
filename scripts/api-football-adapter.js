/**
 * API-Football v3 适配器
 * 将 API-Football 的返回数据转换为内部统一格式
 *
 * 接口方法（fetcher.js 定义）：
 *   - fetchFixturesByDate(dateStr)  → [{ home, away, homeGoals, awayGoals, status, stage }]
 *   - fetchFixturesInRange(from, to) → [{ home, away, homeGoals, awayGoals, status, stage, date }]
 *   - fetchStandings()              → [{ teamName, group, win, draw, loss, points }]
 *   - fetchTopScorers()             → [{ playerName, teamName, goals, assists }]
 */

const https = require("https");
const config = require("./fetch-config");
const API_CFG = config.apiFootball || {};

/**
 * 发起 HTTPS GET 请求（零依赖，仅用 Node.js 内置模块）
 */
function apiGet(path) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, API_CFG.baseUrl);

    const options = {
      hostname: url.hostname,
      port: 443,
      path: url.pathname + url.search,
      method: "GET",
      headers: {
        "x-rapidapi-key": API_CFG.apiKey,
        "x-rapidapi-host": url.hostname,
        "Accept": "application/json"
      },
      timeout: 15000
    };

    if (config.debug) {
      console.log("[API-Football] GET", url.pathname + url.search);
    }

    const req = https.request(options, (res) => {
      let data = "";
      res.on("data", (chunk) => { data += chunk; });
      res.on("end", () => {
        if (res.statusCode === 403 || res.statusCode === 401) {
          reject(new Error("API Key 无效或已过期，请检查 FOOTBALL_API_KEY 环境变量"));
          return;
        }
        if (res.statusCode === 429) {
          reject(new Error("API 请求频率超限，请稍后重试"));
          return;
        }
        if (res.statusCode !== 200) {
          reject(new Error(`API 返回状态码 ${res.statusCode}: ${data.slice(0, 200)}`));
          return;
        }
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(new Error(`API 返回数据解析失败: ${e.message}`));
        }
      });
    });

    req.on("error", (e) => {
      reject(new Error(`网络请求失败: ${e.message}`));
    });

    req.on("timeout", () => {
      req.destroy();
      reject(new Error("请求超时（15 秒）"));
    });

    req.end();
  });
}

/**
 * 将 API-Football 的比赛状态转换为内部标识
 */
function fixtureStatus(apiStatus) {
  // API-Football status.short: "FT" | "AET" | "PEN" | "LIVE" | "HT" | "NS" | "PST" | "SUSP" | ...
  switch (apiStatus) {
    case "FT":  // Full Time
    case "AET": // After Extra Time
    case "PEN": // Penalties
      return "finished";
    case "LIVE":
    case "HT":  // Half Time
      return "live";
    case "PST": // Postponed
      return "postponed";
    case "SUSP": // Suspended
      return "suspended";
    default:
      return "scheduled";
  }
}

/**
 * 根据 90 分钟内比分计算胜平负结果
 * 返回 "home" | "draw" | "away"
 */
function outcomeFromGoals(homeGoals, awayGoals) {
  if (homeGoals == null || awayGoals == null) return null;
  if (homeGoals > awayGoals) return "home";
  if (homeGoals < awayGoals) return "away";
  return "draw";
}

/**
 * 获取某一天的所有比赛
 * @param {string} dateStr - "YYYY-MM-DD" 格式
 * @returns {Promise<Array>}
 */
async function fetchFixturesByDate(dateStr) {
  const result = await apiGet(`/fixtures?league=${API_CFG.leagueId}&season=${API_CFG.season}&date=${dateStr}`);
  const fixtures = (result.response || []).map(mapFixture);
  if (config.debug) {
    console.log(`[API-Football] ${dateStr} 获取到 ${fixtures.length} 场比赛`);
  }
  return fixtures;
}

/**
 * 获取一个日期范围内的所有比赛
 * @param {string} from - "YYYY-MM-DD" 格式
 * @param {string} to - "YYYY-MM-DD" 格式
 * @returns {Promise<Array>}
 */
async function fetchFixturesInRange(from, to) {
  const result = await apiGet(`/fixtures?league=${API_CFG.leagueId}&season=${API_CFG.season}&from=${from}&to=${to}`);
  const fixtures = (result.response || []).map(mapFixture);
  if (config.debug) {
    console.log(`[API-Football] ${from} ~ ${to} 获取到 ${fixtures.length} 场比赛`);
  }
  return fixtures;
}

/**
 * 将 API-Football fixture 对象映射为内部格式
 */
function mapFixture(apiItem) {
  const fix = apiItem.fixture || {};
  const teams = apiItem.teams || {};
  const goals = apiItem.goals || {};
  const league = apiItem.league || {};

  return {
    apiFixtureId: fix.id,
    date: (fix.date || "").slice(0, 10),        // "2026-06-11"
    status: fixtureStatus(fix.status ? fix.status.short : ""),
    stage: league.round || "小组赛",
    home: (teams.home || {}).name || "",
    away: (teams.away || {}).name || "",
    homeGoals: goals.home,
    awayGoals: goals.away,
    outcome: outcomeFromGoals(goals.home, goals.away)
  };
}

/**
 * 获取小组积分榜
 * @returns {Promise<Array>}
 */
async function fetchStandings() {
  const result = await apiGet(`/standings?league=${API_CFG.leagueId}&season=${API_CFG.season}`);
  const allTeams = [];

  const standingsList = result.response || [];
  for (const groupData of standingsList) {
    const leagueData = groupData.league || {};
    const groupName = (leagueData.name || "").replace("Group ", ""); // "Group A" → "A"
    const entries = leagueData.standings || [];

    for (const row of entries[0] || entries) {
      // API-Football v3 standings structure: league.standings[0][...]
      const rows = Array.isArray(row) ? row : [row];
      for (const team of rows) {
        allTeams.push({
          teamName: (team.team || {}).name || "",
          group: groupName || "",
          win: team.all ? team.all.win || 0 : 0,
          draw: team.all ? team.all.draw || 0 : 0,
          loss: team.all ? team.all.lose || 0 : 0,
          points: team.points || 0
        });
      }
    }
  }

  if (config.debug) {
    console.log(`[API-Football] 获取到 ${allTeams.length} 支球队的积分榜数据`);
  }
  return allTeams;
}

/**
 * 获取射手榜
 * @returns {Promise<Array>}
 */
async function fetchTopScorers() {
  const result = await apiGet(`/players/topscorers?league=${API_CFG.leagueId}&season=${API_CFG.season}`);

  const scorers = (result.response || []).map((item) => {
    const player = item.player || {};
    const statistics = (item.statistics || [])[0] || {};
    const team = statistics.team || {};

    return {
      playerName: `${player.firstname || ""} ${player.lastname || ""}`.trim(),
      teamName: team.name || "",
      goals: statistics.goals ? statistics.goals.total || 0 : 0,
      assists: statistics.goals ? statistics.goals.assists || 0 : 0
    };
  });

  if (config.debug) {
    console.log(`[API-Football] 获取到 ${scorers.length} 名射手数据`);
  }
  return scorers;
}

module.exports = {
  fetchFixturesByDate,
  fetchFixturesInRange,
  fetchStandings,
  fetchTopScorers
};
