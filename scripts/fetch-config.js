/**
 * 赛果抓取配置
 * 支持多数据源切换，优先使用国内可访问的源
 *
 * 数据源选项：
 *   "dongqiudi"  - 懂球帝（推荐国内使用，无需注册）
 *   "api-football" - API-Football v3（需注册获取 API Key）
 *   "sina"       - 新浪体育（HTML 爬虫，备用）
 */

const path = require("path");

module.exports = {
  // === 当前使用的数据源 ===
  // 修改此值切换数据源：espn | dongqiudi | api-football
  // espn: ESPN 公开 API，免费无需注册，全球可访问（推荐）
  // dongqiudi: 懂球帝，国内数据全但反爬严格
  // api-football: 需注册 API Key
  source: process.env.FETCH_SOURCE || "espn",

  // === API-Football 配置（source = "api-football" 时生效）===
  apiFootball: {
    apiKey: process.env.FOOTBALL_API_KEY || "",
    baseUrl: "https://v3.football.api-sports.io",
    leagueId: 1,
    season: 2026,
  },

  // === 懂球帝配置（source = "dongqiudi" 时生效）===
  // 不需要注册，不需要 API Key，国内直接访问
  dongqiudi: {
    // 懂球帝 API 基础地址
    baseUrl: "https://dongqiudi.com/api/v3/",
    // 备用：移动端 API
    mobileBaseUrl: "https://dongqiudi.com/api/v3/",
    // 2026 世界杯的 competition_id（赛前会自动发现）
    competitionId: 0,  // 0 表示自动搜索
    searchKeyword: "世界杯",
    searchYear: 2026,
  },

  // === 新浪体育配置（source = "sina" 时生效）===
  sina: {
    baseUrl: "https://sports.sina.com.cn/",
    worldCupUrl: "https://sports.sina.com.cn/global/worldcup2026/",
  },

  // === 世界杯赛事标识 ===
  season: 2026,
  tournamentStart: "2026-06-11",
  tournamentEnd: "2026-07-19",

  // === 文件路径 ===
  rootDir: path.resolve(__dirname, ".."),
  stateFile: path.resolve(__dirname, "..", "storage", "app-state.json"),
  logFile: path.resolve(__dirname, "..", "storage", "fetch-log.txt"),
  dataFile: path.resolve(__dirname, "..", "data.js"),

  // === 抓取策略 ===
  matchDayIntervalMs: 2 * 60 * 60 * 1000,  // 比赛日：每 2 小时
  offDayIntervalMs: 24 * 60 * 60 * 1000,   // 非比赛日：每 24 小时

  // === 日志 ===
  maxLogLines: 500,

  // === 调试 ===
  debug: process.env.FETCH_DEBUG === "1" || false
};
