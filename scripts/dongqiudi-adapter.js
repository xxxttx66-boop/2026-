/**
 * 懂球帝数据适配器
 *
 * 从懂球帝 (dongqiudi.com) 抓取世界杯比赛数据
 * 无需注册、无需 API Key，国内直接访问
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

const DONGQIUDI = config.dongqiudi || {};

/**
 * 发起 HTTP/HTTPS 请求
 * 自动处理重定向和 JSON 解析
 */
function httpGet(urlStr, options = {}) {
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
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "Accept": "application/json, text/plain, */*",
        "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
        "Accept-Encoding": "gzip, deflate, br",
        "Cache-Control": "no-cache",
        "Pragma": "no-cache",
        "Sec-Ch-Ua": '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
        "Sec-Ch-Ua-Mobile": "?0",
        "Sec-Ch-Ua-Platform": '"Windows"',
        "Sec-Fetch-Dest": "empty",
        "Sec-Fetch-Mode": "cors",
        "Sec-Fetch-Site": "same-origin",
        "Referer": "https://www.dongqiudi.com/",
        "Origin": "https://www.dongqiudi.com",
        ...(options.headers || {})
      },
      timeout: 15000
    };

    if (config.debug) {
      console.log("[懂球帝] GET", urlStr);
    }

    const req = transport.request(reqOptions, (res) => {
      // 处理重定向
      if (res.statusCode === 301 || res.statusCode === 302) {
        const redirectUrl = res.headers.location;
        if (redirectUrl) {
          httpGet(redirectUrl, options).then(resolve).catch(reject);
          return;
        }
      }

      let data = "";
      res.on("data", (chunk) => { data += chunk; });
      res.on("end", () => {
        if (res.statusCode === 404) {
          reject(new Error(`懂球帝接口返回 404，可能比赛数据尚未发布`));
          return;
        }
        if (res.statusCode === 403) {
          reject(new Error(`懂球帝拒绝访问 (403)，可能需要更换 User-Agent`));
          return;
        }
        if (res.statusCode !== 200) {
          reject(new Error(`懂球帝返回状态码 ${res.statusCode}`));
          return;
        }
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          // 可能返回的是 HTML，尝试提取有用信息
          if (config.debug) {
            console.log("[懂球帝] 返回非 JSON 数据，前 200 字符:", data.slice(0, 200));
          }
          reject(new Error(`懂球帝返回数据解析失败: ${e.message}`));
        }
      });
    });

    req.on("error", (e) => {
      reject(new Error(`懂球帝网络请求失败: ${e.message}`));
    });

    req.on("timeout", () => {
      req.destroy();
      reject(new Error("懂球帝请求超时（15 秒）"));
    });

    req.end();
  });
}

/**
 * 搜索竞赛 ID
 * 在懂球帝中搜索 "2026世界杯" 获取 competition_id
 */
let cachedCompetitionId = null;

async function getCompetitionId() {
  if (cachedCompetitionId && cachedCompetitionId > 0) {
    return cachedCompetitionId;
  }

  // 如果配置中指定了 competitionId（手动设置）
  if (DONGQIUDI.competitionId > 0) {
    cachedCompetitionId = DONGQIUDI.competitionId;
    if (config.debug) console.log("[懂球帝] 使用手动设置的赛事 ID:", cachedCompetitionId);
    return cachedCompetitionId;
  }

  // 尝试多个搜索 URL 模式
  const keyword = encodeURIComponent(DONGQIUDI.searchKeyword || "世界杯");
  const searchUrls = [
    `${DONGQIUDI.baseUrl}search?keyword=${keyword}&type=competition`,
    `https://www.dongqiudi.com/api/v3/search?keyword=${keyword}&type=competition`,
    `https://dongqiudi.com/api/v3/search?keyword=${keyword}&type=competition`,
    `https://www.dongqiudi.com/api/search?keyword=${keyword}&type=competition`,
  ];

  for (const searchUrl of searchUrls) {
    try {
      const result = await httpGet(searchUrl);
      const competitions = extractList(result);

      if (config.debug && competitions.length > 0) {
        console.log(`[懂球帝] 搜索返回 ${competitions.length} 项结果`);
      }

      const worldCup = competitions.find((c) => {
        const name = String(c.name || c.title || c.cn_name || "").toLowerCase();
        return name.includes("2026") || name.includes("世界杯") || name.includes("world cup");
      });

      if (worldCup) {
        cachedCompetitionId = worldCup.id || worldCup.competition_id || worldCup.competitionId;
        if (config.debug) {
          console.log("[懂球帝] 找到赛事:", worldCup.name || worldCup.title, "ID:", cachedCompetitionId);
        }
        if (cachedCompetitionId > 0) return cachedCompetitionId;
      }

      // 如果没有匹配到，打印第一个结果帮助调试
      if (config.debug && competitions.length > 0) {
        console.log("[懂球帝] 第一个搜索结果:", JSON.stringify(competitions[0]).slice(0, 200));
      }
    } catch (e) {
      if (config.debug) console.log(`[懂球帝] 搜索 ${searchUrl} 失败:`, e.message);
    }
  }

  // 最终回退：尝试一个可能的已知 ID
  // 2022 世界杯在懂球帝的 ID 可以作为参考
  if (config.debug) {
    console.log("[懂球帝] 自动搜索未找到赛事 ID");
    console.log("[懂球帝] 请手动设置: 修改 scripts/fetch-config.js 中 dongqiudi.competitionId");
    console.log("[懂球帝] 如何获取: 打开 https://dongqiudi.com 搜索'2026世界杯'，从 URL 中提取 ID");
  }
  return 0;
}

/**
 * 从 API 响应中提取列表数据（兼容多种返回格式）
 */
function extractList(result) {
  if (!result) return [];
  if (Array.isArray(result)) return result;
  // 常见字段名
  return result.data || result.content || result.list || result.result || result.items || result.matches || [];
}

/**
 * 标准化球队名（去除空格、统一大小写）
 */
function normalizeTeamName(name) {
  return (name || "").trim().replace(/\s+/g, " ");
}

/**
 * 解析比赛状态
 * 懂球帝状态: 0=未开始, 1=进行中, 2=已结束, 3=延期, 4=取消
 */
function parseStatus(statusCode) {
  const map = {
    0: "scheduled",
    1: "live",
    2: "finished",
    3: "postponed",
    4: "cancelled"
  };
  return map[statusCode] || "scheduled";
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
 * 将懂球帝赛程数据映射为内部格式
 */
function mapDongqiudiFixture(item) {
  const homeTeam = item.team_A_name || item.home_team_name || (item.team_A || {}).name || "";
  const awayTeam = item.team_B_name || item.away_team_name || (item.team_B || {}).name || "";
  const homeGoals = item.fs_A != null ? Number(item.fs_A) : (item.home_score != null ? Number(item.home_score) : null);
  const awayGoals = item.fs_B != null ? Number(item.fs_B) : (item.away_score != null ? Number(item.away_score) : null);
  const status = item.status != null ? parseStatus(item.status) : "scheduled";
  const matchDate = (item.start_time || item.match_time || item.start_play || "").slice(0, 10);
  const stage = item.round_name || item.stage || item.competition_round || "小组赛";

  return {
    apiFixtureId: item.id || item.match_id,
    date: matchDate,
    status,
    stage,
    home: normalizeTeamName(homeTeam),
    away: normalizeTeamName(awayTeam),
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
  const compId = await getCompetitionId();
  if (!compId) {
    throw new Error("无法确定懂球帝赛事 ID，请手动配置 dongqiudi.competitionId");
  }

  // 懂球帝赛程接口（支持多种可能的 URL 格式）
  const urls = [
    `${DONGQIUDI.baseUrl}archive/schedule?competition_id=${compId}&date=${dateStr}`,
    `${DONGQIUDI.baseUrl}competition/${compId}/schedule?date=${dateStr}`,
    `${DONGQIUDI.baseUrl}data/schedule?competition_id=${compId}&date=${dateStr}`
  ];

  let lastError = null;
  for (const url of urls) {
    try {
      const result = await httpGet(url);
      const list = result.data || result.content || result.matches || [];
      const fixtures = (Array.isArray(list) ? list : []).map(mapDongqiudiFixture);

      if (config.debug) {
        console.log(`[懂球帝] ${dateStr} 获取到 ${fixtures.length} 场比赛`);
      }
      return fixtures;
    } catch (e) {
      lastError = e;
      if (config.debug) console.log(`[懂球帝] 尝试 ${url} 失败:`, e.message);
    }
  }

  // 如果所有 URL 都失败
  if (config.debug) {
    console.log(`[懂球帝] ${dateStr} 所有接口尝试均失败，可能 API 结构已变更`);
  }
  // 返回空数组而不是抛错，让调用方继续处理
  return [];
}

/**
 * 获取日期范围内的所有比赛
 * @param {string} from - "YYYY-MM-DD"
 * @param {string} to - "YYYY-MM-DD"
 */
async function fetchFixturesInRange(from, to) {
  // 懂球帝没有直接的日期范围接口，按天获取
  const allFixtures = [];
  const start = new Date(from);
  const end = new Date(to);
  const seen = new Set();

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
    } catch (e) {
      if (config.debug) console.log(`[懂球帝] ${dateStr} 获取失败:`, e.message);
    }
  }

  if (config.debug) {
    console.log(`[懂球帝] ${from} ~ ${to} 共获取到 ${allFixtures.length} 场比赛`);
  }
  return allFixtures;
}

/**
 * 获取小组积分榜
 */
async function fetchStandings() {
  const compId = await getCompetitionId();
  if (!compId) return [];

  const urls = [
    `${DONGQIUDI.baseUrl}data/standing?competition_id=${compId}`,
    `${DONGQIUDI.baseUrl}competition/${compId}/standing`,
    `${DONGQIUDI.baseUrl}archive/standing?competition_id=${compId}`
  ];

  for (const url of urls) {
    try {
      const result = await httpGet(url);
      const groups = result.data || result.content || result.standings || [];

      const allTeams = [];
      for (const group of groups) {
        const groupName = group.group || group.group_name || group.name || "";
        const teams = group.rows || group.team_list || group.teams || [];

        for (const team of teams) {
          allTeams.push({
            teamName: normalizeTeamName(team.team_name || team.name || (team.team || {}).name || ""),
            group: groupName.replace("Group ", "").replace("组", ""),
            win: Number(team.win || team.won || team.w || 0),
            draw: Number(team.draw || team.drawn || team.d || 0),
            loss: Number(team.loss || team.lost || team.l || 0),
            points: Number(team.points || team.pts || team.pt || 0)
          });
        }
      }

      if (allTeams.length > 0) {
        if (config.debug) console.log(`[懂球帝] 获取到 ${allTeams.length} 支球队积分`);
        return allTeams;
      }
    } catch (e) {
      if (config.debug) console.log(`[懂球帝] 积分榜接口 ${url} 失败:`, e.message);
    }
  }

  return [];
}

/**
 * 获取射手榜
 */
async function fetchTopScorers() {
  const compId = await getCompetitionId();
  if (!compId) return [];

  const urls = [
    `${DONGQIUDI.baseUrl}data/person/ranking?competition_id=${compId}&type=goals`,
    `${DONGQIUDI.baseUrl}competition/${compId}/player-ranking?type=goals`,
    `${DONGQIUDI.baseUrl}data/scorers?competition_id=${compId}`
  ];

  for (const url of urls) {
    try {
      const result = await httpGet(url);
      const list = result.data || result.content || result.players || result.ranking || [];

      const scorers = (Array.isArray(list) ? list : []).map((item) => ({
        playerName: (item.person_name || item.player_name || item.name || item.cn_name || "").trim(),
        teamName: normalizeTeamName(item.team_name || (item.team || {}).name || ""),
        goals: Number(item.goals || item.goal || item.count || 0),
        assists: Number(item.assists || item.assist || 0)
      }));

      if (scorers.length > 0) {
        if (config.debug) console.log(`[懂球帝] 获取到 ${scorers.length} 名射手数据`);
        return scorers;
      }
    } catch (e) {
      if (config.debug) console.log(`[懂球帝] 射手榜接口 ${url} 失败:`, e.message);
    }
  }

  return [];
}

/**
 * 诊断接口：测试懂球帝 API 连通性
 * 显示各 API 端点的原始响应摘要，帮助定位问题
 */
async function testConnection() {
  const results = { testedUrls: [], summary: {} };

  // 1. 测试搜索接口
  const keyword = encodeURIComponent("世界杯");
  const searchTestUrls = [
    `https://www.dongqiudi.com/api/v3/search?keyword=${keyword}&type=competition`,
    `https://dongqiudi.com/api/v3/search?keyword=${keyword}&type=competition`,
  ];

  for (const url of searchTestUrls) {
    try {
      const result = await httpGet(url);
      const list = extractList(result);
      results.testedUrls.push({ url, status: "ok", itemCount: list.length, sample: list.length > 0 ? JSON.stringify(list[0]).slice(0, 200) : "空" });
    } catch (e) {
      results.testedUrls.push({ url, status: "error", error: e.message });
    }
  }

  // 2. 汇总
  const workingUrls = results.testedUrls.filter((u) => u.status === "ok");
  results.summary = {
    totalTested: results.testedUrls.length,
    workingCount: workingUrls.length,
    hasData: workingUrls.some((u) => u.itemCount > 0),
    suggestion: workingUrls.length === 0
      ? "所有 API 均不可达，请检查懂球帝网站是否可访问 (https://dongqiudi.com)"
      : !workingUrls.some((u) => u.itemCount > 0)
        ? "API 可达但搜索无结果，2026 世界杯赛事可能尚未发布，请等开赛后再试，或手动设置 competitionId"
        : "API 正常，可以自动搜索赛事"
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
