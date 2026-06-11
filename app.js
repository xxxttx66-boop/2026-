const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

const STORAGE_KEY = "wc2026-three-player-league-v1";
const APP_CONFIG = {
  storageMode: "local",
  apiBaseUrl: "",
  supabaseUrl: "",
  supabaseAnonKey: "",
  supabaseTable: "app_state",
  supabaseRowId: "main",
  pollIntervalMs: 5000,
  debug: false,
  ...(window.APP_CONFIG || {})
};

let supabaseClient = null;
let cloudSaveTimer = null;
let syncPollTimer = null;
let lastSharedStateText = "";
let syncStatus = {
  mode: APP_CONFIG.storageMode,
  connected: APP_CONFIG.storageMode === "local",
  saving: false,
  error: "",
  lastSyncedAt: ""
};

const defaultState = {
  currentUser: "LLLewan",
  activeTab: "home",
  locked: false,
  adminUnlocked: false,
  adminTab: "matches",
  players: [...(window.WC_DATA?.players || [])],
  entryFee: 200,
  prizeSplit: [0.6, 0.3, 0.1],
  spotlightMatches: [],
  scoreHistory: [],       // [{ date, scores: { player: total } }]
  deadlines: {},
  picks: {},
  matchPicks: {},
  results: {},
  scorerStats: {},
  teamStats: {},
  activity: [
    { at: "赛前", player: "系统", text: "竞猜联赛已创建，每人进场 200 元。", points: 0, module: "system" }
  ]
};

/** 获取当前玩家列表（优先 state，回退 WC_DATA） */
function getPlayers() {
  if (state.players && state.players.length > 0) return state.players;
  return WC_DATA.players || [];
}

function loadState() {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (!saved) return structuredClone(defaultState);
  return { ...structuredClone(defaultState), ...JSON.parse(saved) };
}

let state = loadState();

function sharedStateSnapshot(source) {
  return {
    players: source.players || [],
    entryFee: source.entryFee || 200,
    prizeSplit: source.prizeSplit || [0.6, 0.3, 0.1],
    spotlightMatches: source.spotlightMatches || [],
    scoreHistory: source.scoreHistory || [],
    deadlines: source.deadlines || {},
    picks: source.picks || {},
    matchPicks: source.matchPicks || {},
    results: source.results || {},
    scorerStats: source.scorerStats || {},
    teamStats: source.teamStats || {},
    activity: source.activity || []
  };
}

function sharedStateText(shared) {
  return JSON.stringify(sharedStateSnapshot(shared || state));
}

function mergeSharedState(shared) {
  state = {
    ...state,
    ...shared,
    currentUser: state.currentUser,
    activeTab: state.activeTab,
    adminUnlocked: false,
    adminTab: state.adminTab
  };
}

let toastTimer = null;
function showToast(msg, type) {
  type = type || "info";
  var el = document.getElementById("toast");
  if (!el) { el = document.createElement("div"); el.id = "toast"; document.body.appendChild(el); }
  el.textContent = (type === "error" ? "⚠ " : type === "success" ? "✓ " : "") + msg;
  el.className = "toast toast-" + type + " toast-show";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function() { el.className = "toast toast-" + type; }, 2500);
}

function saveState(options = {}) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  if (options.sync !== false) scheduleCloudSave();
}

function isCloudEnabled() {
  return isSupabaseEnabled() || isApiEnabled();
}

function isSupabaseEnabled() {
  return APP_CONFIG.storageMode === "supabase" && APP_CONFIG.supabaseUrl && APP_CONFIG.supabaseAnonKey;
}

function isApiEnabled() {
  return APP_CONFIG.storageMode === "api";
}

function apiUrl(path) {
  const base = APP_CONFIG.apiBaseUrl || "";
  return `${base}${path}`;
}

function debugLog(...args) {
  if (APP_CONFIG.debug) console.log("[WorldCup]", ...args);
}

async function initCloudState() {
  if (isApiEnabled()) {
    await initApiState();
    return;
  }

  if (!isSupabaseEnabled()) {
    syncStatus = { ...syncStatus, mode: "local", connected: true, error: "" };
    return;
  }

  try {
    syncStatus = { ...syncStatus, mode: "supabase", connected: false, error: "连接中" };
    render();
    const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
    supabaseClient = createClient(APP_CONFIG.supabaseUrl, APP_CONFIG.supabaseAnonKey);
    const { data, error } = await supabaseClient
      .from(APP_CONFIG.supabaseTable)
      .select("data, updated_at")
      .eq("id", APP_CONFIG.supabaseRowId)
      .maybeSingle();

    if (error) throw error;
    if (data && data.data) {
      mergeSharedState(data.data);
      saveState({ sync: false });
    } else {
      await pushCloudState();
    }

    syncStatus = {
      mode: "supabase",
      connected: true,
      saving: false,
      error: "",
      lastSyncedAt: data && data.updated_at ? data.updated_at : new Date().toISOString()
    };
    debugLog("cloud state ready", syncStatus);
  } catch (error) {
    syncStatus = {
      ...syncStatus,
      connected: false,
      saving: false,
      error: error.message || "云端连接失败"
    };
    debugLog("cloud init failed", error);
  }
}

function scheduleCloudSave() {
  if (isApiEnabled()) {
    clearTimeout(cloudSaveTimer);
    cloudSaveTimer = setTimeout(() => {
      pushApiState();
    }, 450);
    return;
  }

  if (!isSupabaseEnabled() || !supabaseClient) return;
  clearTimeout(cloudSaveTimer);
  cloudSaveTimer = setTimeout(() => {
    pushCloudState();
  }, 450);
}

async function pushCloudState() {
  if (!isSupabaseEnabled() || !supabaseClient) return;
  try {
    syncStatus = { ...syncStatus, saving: true, error: "" };
    const payload = {
      id: APP_CONFIG.supabaseRowId,
      data: sharedStateSnapshot(state),
      updated_at: new Date().toISOString()
    };
    const { error } = await supabaseClient.from(APP_CONFIG.supabaseTable).upsert(payload);
    if (error) throw error;
    syncStatus = {
      ...syncStatus,
      connected: true,
      saving: false,
      lastSyncedAt: payload.updated_at,
      error: ""
    };
    render();
  } catch (error) {
    syncStatus = {
      ...syncStatus,
      connected: false,
      saving: false,
      error: error.message || "云端保存失败"
    };
    render();
  }
}

async function initApiState() {
  try {
    syncStatus = { ...syncStatus, mode: "api", connected: false, error: "连接中" };
    render();
    const response = await fetch(apiUrl("/api/state"), { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`API 读取失败：${response.status}`);
    const payload = await response.json();
    if (payload && payload.data) {
      mergeSharedState(payload.data);
      saveState({ sync: false });
      lastSharedStateText = sharedStateText(state);
    } else {
      await pushApiState();
    }
    syncStatus = {
      mode: "api",
      connected: true,
      saving: false,
      error: "",
      lastSyncedAt: payload && payload.updated_at ? payload.updated_at : new Date().toISOString()
    };
    lastSharedStateText = sharedStateText(state);
    startRealtimeSync();
  } catch (error) {
    syncStatus = {
      ...syncStatus,
      connected: false,
      saving: false,
      error: error.message || "API 连接失败"
    };
  }
}

async function pushApiState() {
  if (!isApiEnabled()) return;
  try {
    syncStatus = { ...syncStatus, mode: "api", saving: true, error: "" };
    const response = await fetch(apiUrl("/api/state"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "2026", data: sharedStateSnapshot(state) })
    });
    if (!response.ok) throw new Error(`API 保存失败：${response.status}`);
    const payload = await response.json();
    lastSharedStateText = sharedStateText(state);
    syncStatus = {
      mode: "api",
      connected: true,
      saving: false,
      error: "",
      lastSyncedAt: payload && payload.updated_at ? payload.updated_at : new Date().toISOString()
    };
    render();
  } catch (error) {
    syncStatus = {
      ...syncStatus,
      connected: false,
      saving: false,
      error: error.message || "API 保存失败"
    };
    render();
  }
}

function startRealtimeSync() {
  if (!isApiEnabled() || syncPollTimer || !APP_CONFIG.pollIntervalMs) return;
  syncPollTimer = setInterval(() => {
    pullApiState();
  }, APP_CONFIG.pollIntervalMs);
}

async function pullApiState() {
  if (!isApiEnabled() || syncStatus.saving) return;
  try {
    const response = await fetch(apiUrl("/api/state"), { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`API 同步失败：${response.status}`);
    const payload = await response.json();
    if (!payload || !payload.data) return;
    const nextText = sharedStateText(payload.data);
    if (nextText === lastSharedStateText) {
      syncStatus = {
        ...syncStatus,
        connected: true,
        error: "",
        lastSyncedAt: payload.updated_at || syncStatus.lastSyncedAt
      };
      return;
    }
    mergeSharedState(payload.data);
    lastSharedStateText = nextText;
    saveState({ sync: false });
    syncStatus = {
      mode: "api",
      connected: true,
      saving: false,
      error: "",
      lastSyncedAt: payload.updated_at || new Date().toISOString()
    };
    render();
  } catch (error) {
    syncStatus = {
      ...syncStatus,
      connected: false,
      error: error.message || "实时同步失败"
    };
    render();
  }
}

function deadlineValue(key, fallback) {
  return state.deadlines && state.deadlines[key] ? state.deadlines[key] : fallback;
}

function deadlineDate(key, fallback) {
  const value = deadlineValue(key, fallback);
  return value ? new Date(value) : null;
}

function isPastDeadline(key, fallback) {
  const date = deadlineDate(key, fallback);
  return date ? Date.now() >= date.getTime() : false;
}

function preTournamentDeadline() {
  return deadlineValue("preTournamentAt", WC_DATA.locks.preTournamentAt);
}

function matchDeadline(match) {
  return deadlineValue(`match:${match.id}`, match.kickoffAt);
}

function isPreTournamentLocked() {
  return isPastDeadline("preTournamentAt", WC_DATA.locks.preTournamentAt);
}

function isMatchLocked(match) {
  return isPastDeadline(`match:${match.id}`, match.kickoffAt);
}

function scoreDetailModal(player) {
  if (!player) { state._modalPlayer = null; return ""; }
  const pick = ensurePlayer(player);
  const preLocked = isPreTournamentLocked();
  const res = state.results || {};
  const sts = state.teamStats || {};
  const scs = state.scorerStats || {};
  const mp = state.matchPicks[player] || {};

  // 赛前隐藏，只显示提交状态
  if (!preLocked) {
    var totalFilled = (pick.champion?1:0)+(pick.runnerUp?1:0)+((pick.top4||[]).length>=4?1:0)+(pick.goldenBoot?1:0)+(pick.goldenBall?1:0)+((pick.teams||[]).length>=3?1:0)+((pick.scorers||[]).length>=5?1:0)+(pick.darkHorse?1:0);
    return '<div id="scoreModal" style="position:fixed;inset:0;background:rgba(0,0,0,0.6);z-index:1000;display:flex;align-items:center;justify-content:center" onclick="if(event.target===this)document.getElementById(\'scoreModal\').remove()"><div style="background:white;border-radius:18px;padding:16px;width:min(90%,320px);text-align:center"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px"><strong>'+player+'</strong><button onclick="document.getElementById(\'scoreModal\').remove()" style="border:0;background:none;font-size:20px;cursor:pointer">✕</button></div><p style="color:var(--muted);font-size:14px">🔒 赛前保密</p><p style="font-size:24px;font-weight:900;margin:8px 0">'+totalFilled+'/8 项已提交</p><p style="color:var(--muted);font-size:12px">截止后公开具体选择</p></div></div>';
  }

  // 预测明细
  var fd = [];
  if (pick.champion) fd.push("冠军 " + teamLabel(pick.champion) + (res.champion===pick.champion?" ✅ +20":" · 待揭晓"));
  if (pick.runnerUp) fd.push("亚军 " + teamLabel(pick.runnerUp) + (res.runnerUp===pick.runnerUp?" ✅ +10":" · 待揭晓"));
  if ((pick.top4||[]).length) fd.push("四强 " + pick.top4.map(teamLabel).join(" ") + (res.top4&&res.top4.length?" · 命中"+(pick.top4.filter(function(id){return(res.top4||[]).includes(id);}).length*2)+"分":" · 待揭晓"));
  if (pick.goldenBoot) fd.push("金靴 " + pick.goldenBoot + (res.goldenBoot===pick.goldenBoot?" ✅ +10":" · 待揭晓"));
  if (pick.goldenBall) fd.push("金球 " + pick.goldenBall + (res.goldenBall===pick.goldenBall?" ✅ +10":" · 待揭晓"));

  // 球队明细
  var td = [];
  (pick.teams||[]).forEach(function(tid) {
    var s = sts[tid]||{}; var pts = (s.win||0)*2+(s.draw||0)+(s.r16||0)*3+(s.qf||0)*5+(s.sf||0)*8+(s.runnerUp||0)*10+(s.champion||0)*15;
    var parts = []; if(s.win)parts.push(s.win+'胜'); if(s.draw)parts.push(s.draw+'平'); if(s.r16)parts.push('16强'); if(s.qf)parts.push('8强'); if(s.sf)parts.push('4强'); if(s.runnerUp)parts.push('亚军'); if(s.champion)parts.push('冠军');
    td.push(teamLabel(tid) + " " + parts.join(' ') + " = " + pts + "分");
  });

  // 射手明细
  var sd = [];
  (pick.scorers||[]).forEach(function(name) {
    var s = scs[name]||{}; var pts = (s.goals||0)*2+(s.assists||0)+(s.goldenBoot?10:0);
    if (pts>0||(s.goals||0)>0) sd.push(name + " " + (s.goals||0) + "球" + (s.assists||0) + "助 = " + pts + "分");
  });

  // 单场明细
  var md = [];
  var matchTotal = 0;
  Object.entries(mp).forEach(function(e) {
    var r = res[e[0]]; if (r && e[1]===r) { matchTotal+=2; md.push(e[0] + " 命中 +2"); }
  });

  return '<div id="scoreModal" style="position:fixed;inset:0;background:rgba(0,0,0,0.6);z-index:1000;display:flex;align-items:center;justify-content:center" onclick="if(event.target===this)document.getElementById(\'scoreModal\').remove()"><div style="background:white;border-radius:18px;padding:16px;width:min(90%,400px);max-height:80vh;overflow:auto"><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px"><strong>' + player + ' · 积分明细</strong><button onclick="document.getElementById(\'scoreModal\').remove()" style="border:0;background:none;font-size:20px;cursor:pointer">✕</button></div><div class="pick-block"><b>🏆 预测</b><p>' + fd.join('<br>') + '</p></div><div class="pick-block"><b>⚽ 球队经理人</b><p>' + (td.length?td.join('<br>'):'未选') + '</p></div><div class="pick-block"><b>👟 射手经理人</b><p>' + (sd.length?sd.join('<br>'):'未选') + '</p></div><div class="pick-block"><b>🎯 单场竞猜</b><p>' + (md.length?md.join('<br>')+'<br>小计 '+matchTotal+' 分':'暂无命中') + '</p></div>' + (pick.darkHorse?(function(){var dhStat=sts[pick.darkHorse]||{};var dhPts=0;if(dhStat.r16)dhPts+=3;if(dhStat.qf)dhPts+=5;if(dhStat.sf)dhPts+=8;if(dhStat.runnerUp)dhPts+=10;if(dhStat.champion)dhPts+=12;var dhParts=[];if(dhStat.r16)dhParts.push('16强+3');if(dhStat.qf)dhParts.push('8强+5');if(dhStat.sf)dhParts.push('4强+8');if(dhStat.runnerUp)dhParts.push('亚军+10');if(dhStat.champion)dhParts.push('夺冠+12');return '<div class=\"pick-block\"><b>🐴 黑马签</b><p>'+teamLabel(pick.darkHorse)+'<br>'+dhParts.join(' ')+(dhPts>0?' = '+dhPts+'分':' · 未晋级')+'</p></div>';})():'') + '</div></div>';
}

function relativeTime(atStr) {
  if (!atStr || atStr === "赛前") return atStr;
  var parts = atStr.match(/(\d{2})\/(\d{2})\s+(\d{2}):(\d{2})/);
  if (!parts) return atStr;
  var now = new Date();
  var d = new Date(now.getFullYear(), parseInt(parts[1]) - 1, parseInt(parts[2]), parseInt(parts[3]), parseInt(parts[4]));
  var diff = now - d;
  if (diff < 60000) return "刚刚";
  if (diff < 3600000) return Math.floor(diff / 60000) + "分钟前";
  if (diff < 86400000) return Math.floor(diff / 3600000) + "小时前";
  if (diff < 172800000) return "昨天";
  return atStr;
}

function formatDateTime(value) {
  if (!value) return "待设置";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(value));
}

function toDateTimeLocal(value) {
  if (!value) return "";
  const date = new Date(value);
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function teamByName(name) {
  const found = WC_DATA.teams.find((team) => team.name === name);
  if (found) return found;
  // 处理淘汰赛占位符，返回虚拟对象
  if (name && typeof name === "string" && name.includes(":")) {
    const parts = name.split(":");
    const labels = { W: "胜者", R: "第二", L: "败者", T: "第三" };
    return {
      id: name,
      name: name,
      zh: (labels[parts[0]] || "") + " " + parts[1],
      flag: "🏆",
      region: "",
      squad: []
    };
  }
  return { id: name || "?", name: name || "?", zh: name || "待定", flag: "❓", region: "", squad: [] };
}

function allPlayers() {
  return WC_DATA.teams.flatMap((team) => team.squad.map((name) => ({ name, team: team.name, teamId: team.id, teamZh: team.zh, flag: team.flag })));
}

function ensurePlayer(player) {
  // 确保玩家在 players 列表中
  if (state.players && !state.players.includes(player)) {
    state.players.push(player);
  }
  if (!state.picks[player]) {
    state.picks[player] = { champion: "", runnerUp: "", top4: [], goldenBoot: "", goldenBall: "", teams: [], scorers: [], darkHorse: "" };
  }
  if (!state.matchPicks[player]) state.matchPicks[player] = {};
  return state.picks[player];
}

function addActivity(player, text, points = 0, module = "manual") {
  state.activity.unshift({
    at: new Date().toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }),
    player,
    text,
    points,
    module
  });
  state.activity = state.activity.slice(0, 80);
}

function moduleScores(player) {
  const pick = ensurePlayer(player);
  let forecast = 0;
  const actual = state.results;
  if (actual.champion && pick.champion === actual.champion) forecast += 20;
  if (actual.runnerUp && pick.runnerUp === actual.runnerUp) forecast += 10;
  if (actual.top4 && actual.top4.length) forecast += pick.top4.filter((id) => actual.top4.includes(id)).length * 2;
  if (actual.goldenBoot && pick.goldenBoot === actual.goldenBoot) forecast += 10;
  if (actual.goldenBall && pick.goldenBall === actual.goldenBall) forecast += 10;

  const teams = pick.teams.reduce((sum, id) => {
    const stat = state.teamStats[id] || {};
    const groupPoints = (Number(stat.win) || 0) * 2 + (Number(stat.draw) || 0);
    const advancePoints = (Number(stat.r16)||0)*3 + (Number(stat.qf)||0)*5 + (Number(stat.sf)||0)*8 + (Number(stat.runnerUp)||0)*10 + (Number(stat.champion)||0)*15;
    return sum + groupPoints + advancePoints;
  }, 0);

  const scorers = pick.scorers.reduce((sum, name) => {
    const stat = state.scorerStats[name] || {};
    return sum + (Number(stat.goals) || 0) * 2 + (Number(stat.assists) || 0) + (stat.goldenBoot ? 10 : 0);
  }, 0);

  const allPlayers = getPlayers();
  const matches = Object.entries(state.matchPicks[player] || {}).reduce((sum, [matchId, pred]) => {
    const result = state.results[matchId];
    if (!result || typeof pred !== "string" || typeof result !== "string") return sum;
    var base = pred === result ? 2 : 0;
    // 冷门奖励：唯一猜中 +2
    if (base > 0) {
      var othersGuessed = allPlayers.filter(function(p) { return p !== player && (state.matchPicks[p]||{})[matchId] === result; }).length;
      if (othersGuessed === 0) base += 2;
    }
    return sum + base;
  }, 0);

  // 黑马签：选非种子队，按晋级加分
  var darkHorseScore = 0;
  if (pick.darkHorse) {
    var dhStat = state.teamStats[pick.darkHorse] || {};
    if (dhStat.r16) darkHorseScore += 3;
    if (dhStat.qf) darkHorseScore += 5;
    if (dhStat.sf) darkHorseScore += 8;
    if (dhStat.runnerUp) darkHorseScore += 10;
    if (dhStat.champion) darkHorseScore += 12;
  }

  return {
    forecast,
    teams,
    scorers,
    matches,
    darkHorse: darkHorseScore
  };
}

function standings() {
  return getPlayers().map((player) => {
    const scores = moduleScores(player);
    const total = Object.values(scores).reduce((sum, value) => sum + value, 0);
    return { player, scores, total };
  }).sort((a, b) => b.total - a.total || b.scores.teams - a.scores.teams || b.scores.scorers - a.scores.scorers || b.scores.matches - a.scores.matches || (b.scores.darkHorse||0) - (a.scores.darkHorse||0));
}

function optionList(items, selected, label = (item) => `${item.flag ? `${item.flag} ` : ""}${item.zh || item.name}`, value = (item) => item.id || item.name) {
  return items.map((item) => {
    const val = value(item);
    return `<option value="${val}" ${selected === val ? "selected" : ""}>${label(item)}</option>`;
  }).join("");
}

function outcomeLabel(value, match) {
  const home = teamByName(match.home).zh;
  const away = teamByName(match.away).zh;
  return { home: `${home}胜`, draw: "平局", away: `${away}胜` }[value] || "未选择";
}

function outcomePicker(match, selected, attr) {
  const locked = attr === "data-match" && isMatchLocked(match);
  return `
    <div class="outcome-picker">
      ${["home", "draw", "away"].map((value) => `
        <button class="${selected === value ? "active" : ""}" ${attr}="${match.id}" data-outcome="${value}" type="button" ${locked ? "disabled" : ""}>
          ${outcomeLabel(value, match)}
        </button>
      `).join("")}
    </div>
  `;
}

function teamLabel(id) {
  const team = WC_DATA.teams.find((item) => item.id === id);
  return team ? `${team.flag} ${team.zh}` : "未选";
}

function playerPickSummary(player) {
  const pick = ensurePlayer(player);
  const matchPicks = state.matchPicks[player] || {};
  const preLocked = isPreTournamentLocked();

  // 赛前：只显示提交状态
  if (!preLocked) {
    var totalFilled = (pick.champion?1:0) + (pick.runnerUp?1:0) + ((pick.top4||[]).length>=4?1:0) + (pick.goldenBoot?1:0) + (pick.goldenBall?1:0) + ((pick.teams||[]).length>=3?1:0) + ((pick.scorers||[]).length>=5?1:0) + (pick.darkHorse?1:0);
    var totalSlots = 8;
    return `
    <details class="pick-detail">
      <summary>${player}</summary>
      <div class="pick-block"><p>${totalFilled}/${totalSlots} 项已提交${totalFilled===totalSlots?' ✅':''}</p></div>
    </details>`;
  }

  // 截止后：显示实际选择
  const forecast = [
    `冠军：${teamLabel(pick.champion)}`,
    `亚军：${teamLabel(pick.runnerUp)}`,
    `四强：${pick.top4.length ? pick.top4.map(teamLabel).join("、") : "未选"}`,
    `金靴：${pick.goldenBoot || "未选"}`,
    `金球：${pick.goldenBall || "未选"}`
  ];
  const teams = pick.teams.length ? pick.teams.map(teamLabel).join("、") : "未选";
  const scorers = pick.scorers.length ? pick.scorers.join("、") : "未选";
  const darkHorse = pick.darkHorse ? teamLabel(pick.darkHorse) : "未选";
  // 只显示已投注的比赛（有 pick 的），避免104场全展开
  const nowDate = new Date().toISOString().slice(0, 10);
  const pickedMatches = WC_DATA.matches.filter((m) => {
    const picked = typeof matchPicks[m.id] === "string" && matchPicks[m.id] !== "";
    const isResolved = !m.knockout || (!m.home.includes(":") && !m.away.includes(":"));
    // 显示：已投注的 + 最近 3 场即将开始的焦点战
    return (picked && isResolved) || (!m.knockout && m.spotlight && m.date >= nowDate && !picked);
  }).slice(0, 15); // 最多15场
  const matches = pickedMatches.map((match) => {
    const selected = typeof matchPicks[match.id] === "string" ? matchPicks[match.id] : "";
    const hasPick = selected !== "";
    return `${teamByName(match.home).flag}${teamByName(match.home).zh} vs ${teamByName(match.away).zh}${teamByName(match.away).flag}：${hasPick ? outcomeLabel(selected, match) : "未选"}`;
  });

  return `
    <details class="pick-detail">
      <summary>${player}</summary>
      <div class="pick-block"><b>世界杯预测</b><p>${forecast.join("；")}</p></div>
      <div class="pick-block"><b>球队经理人</b><p>${teams}</p></div>
      <div class="pick-block"><b>射手经理人</b><p>${scorers}</p></div>
      <div class="pick-block"><b>黑马签</b><p>${darkHorse}</p></div>
      <div class="pick-block"><b>单场竞猜</b><p>${matches.join("；")}</p></div>
    </details>
  `;
}

function multiPicker(title, limit, items, selected, field, labelFn) {
  const locked = isPreTournamentLocked();
  const selectedItems = items.filter((item) => selected.includes(item.id || item.name));
  return `
    <section class="panel">
      <div class="section-title">
        <div>
          <p>${title}</p>
          <strong>${selected.length}/${limit}</strong>
        </div>
        <span>${locked ? "已截止" : `${formatDateTime(preTournamentDeadline())} 截止`}</span>
      </div>
      <div class="selected-scorers">
        ${Array.from({ length: limit }, (_, i) => {
          const item = selectedItems[i];
          return item
            ? `<button class="selected-scorer filled" data-remove-pick="${item.id||item.name}" data-field="${field}" type="button" ${locked ? "disabled" : ""}><b>${labelFn(item)}</b><small>点击移除</small></button>`
            : `<div class="selected-scorer"><b>第 ${i+1} 位</b><small>待选择</small></div>`;
        }).join("")}
      </div>
      <details class="pick-detail" style="margin-top:8px">
        <summary style="padding:8px 12px;font-size:13px;color:var(--muted)">展开全部 ${items.length} 队选择 ▾</summary>
        <div class="chip-grid" data-limit="${limit}" data-field="${field}" style="margin-top:8px">
          ${items.map((item) => {
            const id = item.id || item.name;
            return `<button class="chip ${selected.includes(id) ? "active" : ""}" data-value="${id}" type="button" ${locked ? "disabled" : ""}>${labelFn(item)}</button>`;
          }).join("")}
        </div>
      </details>
    </section>
  `;
}

function scorerPicker(pick) {
  const locked = isPreTournamentLocked();
  const teamFilter = state.scorerTeamFilter || "";
  const query = (state.scorerSearch || "").trim().toLowerCase();
  const players = allPlayers().filter((player) => {
    const matchesTeam = !teamFilter || player.teamId === teamFilter;
    const text = `${player.name} ${player.teamZh} ${player.team}`.toLowerCase();
    return matchesTeam && (!query || text.includes(query));
  });
  const selected = pick.scorers.map((name) => allPlayers().find((player) => player.name === name) || { name, teamZh: "已选择", flag: "☆" });

  return `
    <section class="panel scorer-panel">
      <div class="section-title">
        <div>
          <p>射手经理人</p>
          <strong>${pick.scorers.length}/5</strong>
        </div>
        <span>按球队或搜索选择</span>
      </div>
      <div class="selected-scorers">
        ${Array.from({ length: 5 }, (_, index) => {
          const player = selected[index];
          return player
            ? `<button class="selected-scorer filled" data-remove-scorer="${player.name}" type="button" ${locked ? "disabled" : ""}><b>${player.name}</b><small>${player.flag || ""} ${player.teamZh}</small></button>`
            : `<div class="selected-scorer"><b>第 ${index + 1} 位</b><small>待选择</small></div>`;
        }).join("")}
      </div>
      <div class="filter-bar">
        <label>国家队
          <select id="scorerTeamFilter">
            <option value="">全部球队</option>
            ${optionList(WC_DATA.teams, teamFilter)}
          </select>
        </label>
        <label>搜索球员
          <input id="scorerSearch" value="${state.scorerSearch || ""}" placeholder="输入球员或国家，例如 姆巴佩 / 法国" />
        </label>
      </div>
      <div class="player-list" data-limit="5" data-field="scorers">
        ${players.map((player) => `
          <button class="player-option ${pick.scorers.includes(player.name) ? "active" : ""}" data-value="${player.name}" data-search-text="${player.name} ${player.teamZh} ${player.team}" type="button" ${locked ? "disabled" : ""}>
            <span>${player.flag}</span>
            <div><strong>${player.name}</strong><small>${player.teamZh}</small></div>
          </button>
        `).join("") || `<p class="empty-hint">没有匹配的球员，换个关键词试试。</p>`}
      </div>
    </section>
  `;
}

function header() {
  const current = state.currentUser;
  const rank = standings().findIndex((row) => row.player === current) + 1;
  const totalRow = standings().find((row) => row.player === current);
  const total = totalRow ? totalRow.total : 0;
  const playerCount = getPlayers().length;
  const entryFee = state.entryFee || 200;
  const prizeSplit = state.prizeSplit || [0.6, 0.3, 0.1];
  const prizePool = playerCount * entryFee;
  const syncText = syncStatus.mode === "local"
    ? "本地调试"
    : syncStatus.saving ? "实时保存中" : syncStatus.connected ? "实时已同步" : "同步异常";
  return `
    <header class="hero">
      <div class="topbar">
        <div class="brand">
          <span class="logo">26</span>
          <div>
            <p>Canada · Mexico · USA</p>
            <h1>世界杯竞猜联赛</h1>
          </div>
        </div>
        <select id="userSelect" class="user-select" aria-label="选择登录角色">
          ${getPlayers().map((player) => `<option ${player === current ? "selected" : ""}>${player}</option>`).join("")}
        </select>
      </div>
      <div class="sync-line" style="justify-content:space-between">
        <span class="${syncStatus.error ? "error" : ""}">${syncText}</span>
        <span id="countdownDisplay" style="font-weight:900;background:rgba(246,196,83,0.28);padding:4px 10px;border-radius:999px">${countdownText()}</span>
      </div>
      <div class="hero-grid">
        <div>
          <span class="eyebrow">当前身份</span>
          <h2>${current}</h2>
          <p>第 ${rank}/${playerCount} 名 · ${total} 分 · 奖池 ${prizePool} 元</p>
        </div>
        <div class="prize-card">
          <span>冠军 ${Math.round(prizeSplit[0]*100)}%</span>
          <strong>${Math.round(prizePool * prizeSplit[0])}元</strong>
          <small>第二 ${Math.round(prizePool * prizeSplit[1])}元 / 第三 ${Math.round(prizePool * prizeSplit[2])}元</small>
        </div>
      </div>
    </header>
  `;
}

function homeView() {
  const rows = standings();
  const playerCount = rows.length;
  const current = rows.find((row) => row.player === state.currentUser) || rows[0] || { player: state.currentUser, scores: {}, total: 0 };
  const pick = ensurePlayer(state.currentUser);
  const now = Date.now();

  // 待办统计
  const todos = [];
  if (!pick.champion) todos.push({ txt: "冠军预测", link: "picks" });
  if (!pick.runnerUp) todos.push({ txt: "亚军预测", link: "picks" });
  if ((pick.top4||[]).length < 4) todos.push({ txt: "四强预测 (" + (pick.top4||[]).length + "/4)", link: "picks" });
  if ((pick.teams||[]).length < 3) todos.push({ txt: "球队经理 (" + (pick.teams||[]).length + "/3)", link: "picks" });
  if ((pick.scorers||[]).length < 5) todos.push({ txt: "射手经理 (" + (pick.scorers||[]).length + "/5)", link: "picks" });

  // 今日/下一场单场
  const upcoming = WC_DATA.matches
    .filter(function(m) { return (m.spotlight||m.knockout) && (!m.knockout||(!m.home.includes(":")&&!m.away.includes(":"))); })
    .sort(function(a,b) { return a.kickoffAt.localeCompare(b.kickoffAt); });
  const nextMatch = upcoming.find(function(m) { return new Date(m.kickoffAt).getTime() > now; });
  if (nextMatch) {
    const mp = state.matchPicks[state.currentUser] || {};
    const hasPick = typeof mp[nextMatch.id] === "string" && mp[nextMatch.id] !== "";
    const ht = teamByName(nextMatch.home); const at = teamByName(nextMatch.away);
    const diff = new Date(nextMatch.kickoffAt).getTime() - now;
    const hLeft = Math.floor(diff / 3600000);
    const mLeft = Math.floor((diff % 3600000) / 60000);
    todos.push({
      txt: "单场 " + ht.zh + " vs " + at.zh + " (" + (hLeft > 0 ? hLeft + "h" + mLeft + "m" : "已截止") + ")",
      link: "matches",
      done: hasPick
    });
  }

  const doneCount = todos.filter(function(t) { return t.done; }).length;
  const totalTodos = todos.length;

  // 距上一名差几分
  const myIdx = rows.findIndex(function(r) { return r.player === state.currentUser; });
  const gapText = myIdx > 0 ? "距上一名差 " + (rows[myIdx-1].total - current.total) + " 分 · " : myIdx === 0 ? "👑 领先第2名 " + (current.total - (rows[1]||current).total) + " 分 · " : "";

  // 今日涨分
  const sh = state.scoreHistory || [];
  const todayGain = sh.length >= 2
    ? (sh[sh.length-1].scores[state.currentUser]||0) - (sh[sh.length-2].scores[state.currentUser]||0)
    : 0;
  const gainText = sh.length >= 2 ? (todayGain > 0 ? "今日 +" + todayGain : todayGain < 0 ? "今日 " + todayGain : "今日 ±0") : "";

  return `
    <main class="content">
      <section class="panel" style="text-align:center;padding:12px">
        <span style="font-size:12px;color:var(--muted)">${state.currentUser}</span>
        <div style="font-size:36px;font-weight:900;line-height:1.1">${current.total} <small style="font-size:13px;color:var(--muted)">分</small></div>
        <p style="margin:2px 0 0;font-size:12px;color:var(--muted);line-height:1.4">第 ${myIdx+1}/${playerCount} 名 · ${gapText}${gainText}</p>
      </section>
      <section class="score-strip" style="grid-template-columns:repeat(5,1fr)">
        ${WC_DATA.modules.map((mod) => `<div style="padding:8px 4px"><span>${mod.name}</span><strong>${current.scores[mod.key]}</strong><small>分</small></div>`).join("")}
      </section>
      <section class="panel">
        <div class="section-title"><div><p>实时总榜</p><strong>按总分排序 · 点击分数看明细</strong></div><span>Live</span></div>
        <div class="standings">
          ${rows.map((row, index) => {
            const prevTotal = index > 0 ? rows[index - 1].total : 0;
            const gapToPrev = index > 0 ? prevTotal - row.total : 0;
            const gapHtml = gapToPrev > 0 ? '<span style="font-size:10px;color:var(--red)">差' + gapToPrev + '</span>' : index === 0 ? '<span style="font-size:10px;color:var(--green)">👑</span>' : '';
            const diff = sh.length >= 2 ? ((sh[sh.length-1].scores[row.player]||0) - (sh[sh.length-2].scores[row.player]||0)) : 0;
            const trendHtml = diff > 0 ? '<span class="trend-up">↑' + diff + '</span>' : diff < 0 ? '<span class="trend-down">↓' + Math.abs(diff) + '</span>' : '';
            const mods = WC_DATA.modules;
            const maxMod = Math.max(...mods.map(function(m) { return row.scores[m.key] || 0; }), 1);
            const barColors = { forecast: 'var(--blue)', teams: 'var(--red)', scorers: 'var(--green)', matches: 'var(--gold)', darkHorse: '#8b5cf6' };
            const bars = mods.map(function(m) {
              const w = Math.max(2, ((row.scores[m.key]||0) / maxMod) * 40);
              return '<span style="display:inline-block;width:' + w + 'px;height:8px;background:' + (barColors[m.key]||'#ccc') + ';border-radius:2px;margin-right:1px" title="' + m.name + ':' + (row.scores[m.key]||0) + '"></span>';
            }).join('');
            return `
            <article class="standing-row ${row.player === state.currentUser ? "me" : ""}">
              <div class="rank">${index === 0 ? "🥇" : index === 1 ? "🥈" : index === 2 ? "🥉" : index + 1}</div>
              <div class="grow">
                <strong>${row.player} ${trendHtml} ${gapHtml}</strong>
                <div style="margin-top:3px">${bars}</div>
              </div>
              <b data-score-detail="${row.player}" style="cursor:pointer" title="点击查看积分明细">${row.total}</b>
            </article>
          `;}).join("")}
        </div>
      </section>
      ${nextMatch ? `
      <section class="panel">
        <div class="section-title"><div><p>今日焦点</p><strong>下一场比赛</strong></div><span data-tab="matches" style="cursor:pointer">去竞猜 →</span></div>
        <div style="display:flex;align-items:center;gap:10px">
          <div style="font-size:30px">${teamByName(nextMatch.home).flag}</div>
          <div style="flex:1;text-align:center">
            <strong style="font-size:15px">${teamByName(nextMatch.home).zh} vs ${teamByName(nextMatch.away).zh}</strong>
            <p class="match-note">${nextMatch.date} · ${nextMatch.kickoffAt.slice(11,16)} · ${Math.floor((new Date(nextMatch.kickoffAt).getTime()-Date.now())/3600000)}h${Math.floor(((new Date(nextMatch.kickoffAt).getTime()-Date.now())%3600000)/60000)}m</p>
            <p style="margin:2px 0 0;font-size:12px;font-weight:700;color:${(state.matchPicks[state.currentUser]||{})[nextMatch.id]?'var(--green)':'var(--red)'}">${(state.matchPicks[state.currentUser]||{})[nextMatch.id]?'✅ 已竞猜':'⚠️ 还未猜'}</p>
          </div>
          <div style="font-size:30px">${teamByName(nextMatch.away).flag}</div>
        </div>
      </section>` : ""}
      <section class="panel">
        <div class="section-title"><div><p>我的待办</p><strong>${totalTodos === 0 ? '全部完成 🎉' : doneCount + '/' + totalTodos + ' 已完成'}</strong></div><span data-tab="picks" style="cursor:pointer">去填写 →</span></div>
        ${totalTodos === 0 ? '<p class="match-note" style="text-align:center;padding:8px">所有预测已提交，坐等开赛！</p>' :
        `<div style="display:flex;flex-wrap:wrap;gap:6px">${todos.map(function(t) {
          return '<span style="padding:6px 12px;border-radius:20px;font-size:12px;font-weight:700;' +
            (t.done ? 'background:#e6f7ee;color:var(--green)' : 'background:#ffe6e9;color:var(--red)') +
            '">' + (t.done ? '✅ ' : '📝 ') + t.txt + '</span>';
        }).join('')}</div>`}
      </section>
      <section class="panel">
        <div class="section-title"><div><p>积分走势</p><strong>每日自动记录</strong></div><span>${sh.length} 天</span></div>
        ${(() => {
          const sh = state.scoreHistory || [];
          if (sh.length < 1) return '<p class="match-note" style="text-align:center;padding:16px">暂无数据，赛果更新后自动生成</p>';
          const players = getPlayers();
          const colors = ['var(--blue)','var(--red)','var(--green)','var(--gold)','#8b5cf6','#ec4899'];
          // 取最近 14 条
          const data = sh.slice(-14);
          const maxScore = Math.max(...data.flatMap(d => Object.values(d.scores||{})), 1);
          const chartH = 140;
          return `
            <div style="display:flex;align-items:flex-end;gap:3px;height:${chartH+30}px;padding:4px 0">
              ${data.map((entry, i) => `
                <div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;min-width:0">
                  <div style="display:flex;gap:1px;align-items:flex-end;height:${chartH}px;width:100%">
                    ${players.map((p, pi) => {
                      const s = entry.scores[p] || 0;
                      const h = Math.max(4, (s / maxScore) * chartH);
                      return `<div title="${p}: ${s}分" style="width:${Math.floor(100/players.length)}%;height:${h}px;background:${colors[pi%colors.length]};border-radius:3px 3px 0 0;min-width:3px"></div>`;
                    }).join('')}
                  </div>
                  <small style="font-size:9px;color:var(--muted);margin-top:4px;writing-mode:vertical-rl">${entry.date.slice(5)}</small>
                </div>
              `).join('')}
            </div>
            <div style="display:flex;gap:10px;justify-content:center;margin-top:8px;flex-wrap:wrap">
              ${players.map((p, pi) => `<span style="font-size:11px;color:var(--muted)"><span style="display:inline-block;width:10px;height:10px;background:${colors[pi%colors.length]};border-radius:2px;margin-right:3px;vertical-align:middle"></span>${p}</span>`).join('')}
            </div>`;
        })()}
      </section>
      <section class="panel">
        <div class="section-title"><div><p>最新战报</p><strong>最近积分变化</strong></div><span>${(state.activity||[]).filter(function(a){return a.module!=='system'||a.points!==0;}).length} 条</span></div>
        <div class="activity-list">
          ${(state.activity||[]).filter(function(a){return a.module!=='system'||a.points!==0;}).slice(0,6).map((item) => `
            <article>
              <span>${relativeTime(item.at)}</span>
              <div><strong>${item.player}</strong><p>${item.text}</p></div>
              <b class="${item.points>=0?'plus':'minus'}">${item.points?`${item.points>0?'+':''}${item.points}`:'·'}</b>
            </article>
          `).join("")||'<p class="match-note" style="text-align:center;padding:8px">暂无战报</p>'}
        </div>
      </section>
      <section class="panel">
        <div class="section-title"><div><p>选择概览</p><strong>可折叠查看${getPlayers().length}人选择</strong></div><span>公开</span></div>
        <div class="pick-overview">
          ${getPlayers().map((player) => playerPickSummary(player)).join("")}
        </div>
      </section>
    </main>
  `;
}

function picksView() {
  const pick = ensurePlayer(state.currentUser);
  const players = allPlayers();
  const locked = isPreTournamentLocked();
  // 提交进度
  var progressItems = [
    { label: "冠军", done: !!pick.champion },
    { label: "亚军", done: !!pick.runnerUp },
    { label: "四强", done: (pick.top4||[]).length >= 4, detail: (pick.top4||[]).length + "/4" },
    { label: "金靴", done: !!pick.goldenBoot },
    { label: "金球", done: !!pick.goldenBall },
    { label: "球队经理", done: (pick.teams||[]).length >= 3, detail: (pick.teams||[]).length + "/3" },
    { label: "射手经理", done: (pick.scorers||[]).length >= 5, detail: (pick.scorers||[]).length + "/5" },
    { label: "黑马签", done: !!pick.darkHorse },
  ];
  var doneCount = progressItems.filter(function(p){return p.done;}).length;
  var totalItems = progressItems.length;
  return `
    <main class="content form-stack">
      <section class="panel" style="${locked?'opacity:0.7':''}">
        <div class="section-title"><div><p>提交进度</p><strong>${doneCount}/${totalItems} 已完成${doneCount===totalItems?' 🎉':''}</strong></div><span>${locked?'🔒 已截止':'🟢 可修改'}</span></div>
        <div style="height:6px;background:var(--line);border-radius:3px;margin:8px 0">
          <div style="height:6px;width:${Math.round(doneCount/totalItems*100)}%;background:${doneCount===totalItems?'var(--green)':'var(--blue)'};border-radius:3px;transition:width 0.3s"></div>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:4px">
          ${progressItems.map(function(p){return '<span style="padding:2px 8px;border-radius:10px;font-size:11px;font-weight:700;'+(p.done?'background:#e6f7ee;color:var(--green)':'background:#ffe6e9;color:var(--red)')+'">'+(p.done?'✅':'📝')+' '+p.label+(p.detail?' '+p.detail:'')+'</span>';}).join('')}
        </div>
      </section>
      <button id="btnExportPicks" class="primary" type="button" style="width:100%;margin-bottom:8px;background:var(--blue);font-size:13px">📸 导出我的竞猜为图片</button>
      <section class="panel lock-panel">
        <div>
          <p>赛前选择截止</p>
          <strong>${locked ? "已截止，不能修改" : `${formatDateTime(preTournamentDeadline())} 前可修改`}</strong>
        </div>
        <span class="deadline-pill" style="background:${locked?'#ffe6e9':'#eaf1ff'};color:${locked?'var(--red)':'var(--blue)'}">${locked ? "🔒 已截止" : "🟢 开放中"}</span>
      </section>
      <section class="panel" style="background:${locked?'rgba(255,230,233,0.3)':'inherit'}">
        <div class="section-title"><div><p>提交状态</p><strong>赛前预测</strong></div></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${['champion','runnerUp','goldenBoot','goldenBall'].map(function(f){var v=pick[f]||'';var labels={champion:'冠军',runnerUp:'亚军',goldenBoot:'金靴',goldenBall:'金球奖'};return '<span style="padding:4px 10px;border-radius:12px;font-size:11px;font-weight:700;'+(v?'background:#e6f7ee;color:var(--green)':'background:#ffe6e9;color:var(--red)')+'">'+(v?'✅ ':'📝 ')+labels[f]+(v?' 已提交':' 未提交')+'</span>';}).join('')}
          <span style="padding:4px 10px;border-radius:12px;font-size:11px;font-weight:700;background:${(pick.top4||[]).length>=4?'#e6f7ee':'#ffe6e9'};color:${(pick.top4||[]).length>=4?'var(--green)':'var(--red)'}">${(pick.top4||[]).length>=4?'✅':'📝'} 四强 (${(pick.top4||[]).length}/4)</span>
          <span style="padding:4px 10px;border-radius:12px;font-size:11px;font-weight:700;background:${(pick.teams||[]).length>=3?'#e6f7ee':'#ffe6e9'};color:${(pick.teams||[]).length>=3?'var(--green)':'var(--red)'}">${(pick.teams||[]).length>=3?'✅':'📝'} 球队经理 (${(pick.teams||[]).length}/3)</span>
          <span style="padding:4px 10px;border-radius:12px;font-size:11px;font-weight:700;background:${(pick.scorers||[]).length>=5?'#e6f7ee':'#ffe6e9'};color:${(pick.scorers||[]).length>=5?'var(--green)':'var(--red)'}">${(pick.scorers||[]).length>=5?'✅':'📝'} 射手经理 (${(pick.scorers||[]).length}/5)</span>
        </div>
      </section>
      <section class="panel">
        <div class="section-title"><div><p>世界杯预测</p><strong>赛前提交，开赛锁定</strong></div></div>
        <label>冠军预测<select data-pick="champion" ${locked ? "disabled" : ""}><option value="">请选择</option>${optionList(WC_DATA.teams, pick.champion)}</select></label>
        <label>亚军预测<select data-pick="runnerUp" ${locked ? "disabled" : ""}><option value="">请选择</option>${optionList(WC_DATA.teams, pick.runnerUp)}</select></label>
        <label>金靴预测<select data-pick="goldenBoot" ${locked ? "disabled" : ""}><option value="">请选择</option>${optionList(players, pick.goldenBoot, (p) => `${p.flag} ${p.name} · ${p.teamZh}`, (p) => p.name)}</select></label>
        <label>金球奖预测<select data-pick="goldenBall" ${locked ? "disabled" : ""}><option value="">请选择</option>${optionList(players, pick.goldenBall, (p) => `${p.flag} ${p.name} · ${p.teamZh}`, (p) => p.name)}</select></label>
      </section>
      ${multiPicker("四强预测", 4, WC_DATA.teams, pick.top4, "top4", (team) => `${team.flag} ${team.zh}`)}
      <section class="panel">
        <div class="section-title"><div><p>黑马签</p><strong>选1支非种子队 · 晋级加分</strong></div></div>
        <label>黑马球队<select data-pick="darkHorse" ${locked ? "disabled" : ""}><option value="">请选择</option>${optionList(WC_DATA.teams.filter(t=>!t.seed), pick.darkHorse, (t) => `${t.flag} ${t.zh}`)}</select></label>
        <p class="match-note">进16强+3 · 8强+5 · 4强+8 · 亚军+10 · 夺冠+12 · 冠军不叠加亚军（夺冠累计28分）</p>
      </section>
      ${multiPicker("球队经理人", 3, WC_DATA.teams, pick.teams, "teams", (team) => `${team.flag} ${team.zh}`)}
      ${scorerPicker(pick)}
      <div id="exportArea" style="display:none">
        <div style="width:420px;padding:24px;background:linear-gradient(180deg,#0c1f3f 0%,#1a3a6b 100%);font-family:'Noto Sans SC',sans-serif;color:#fff;border-radius:16px">
          <div style="text-align:center;padding-bottom:16px;border-bottom:2px solid rgba(255,255,255,0.15)">
            <div style="display:flex;align-items:center;justify-content:center;gap:10px;margin-bottom:8px">
              <svg width="50" height="56" viewBox="0 0 50 56" xmlns="http://www.w3.org/2000/svg">
                <rect x="0" y="0" width="50" height="50" rx="12" fill="#f6c453"/>
                <text x="25" y="37" text-anchor="middle" font-size="28" font-weight="900" fill="#0c1f3f" font-family="sans-serif">26</text>
                <path d="M18 16 C18 10, 32 10, 32 16 L31 20 L29 20 L30 17 C30 13, 20 13, 20 17 L21 20 L19 20 Z" fill="#0c1f3f" opacity="0.5"/>
                <ellipse cx="25" cy="8" rx="3" ry="2" fill="#f6c453"/>
              </svg>
              <div style="text-align:left;line-height:1.2">
                <div style="font-size:8px;color:rgba(255,255,255,0.6);letter-spacing:1.5px">CANADA · MEXICO · USA</div>
                <div style="font-size:12px;color:rgba(255,255,255,0.85);font-weight:800;letter-spacing:1px">FIFA WORLD CUP</div>
                <div style="font-size:8px;color:#f6c453;font-weight:700;letter-spacing:2px;margin-top:1px">WE ARE 26</div>
              </div>
            </div>
            <div style="font-size:22px;font-weight:900;margin:4px 0;background:linear-gradient(90deg,#f6c453,#e8a838);-webkit-background-clip:text;-webkit-text-fill-color:transparent">${state.currentUser} 的竞猜卡</div>
            <div style="font-size:11px;color:rgba(255,255,255,0.4)">世界杯竞猜联赛 · ${new Date().toLocaleDateString('zh-CN')}</div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;padding-top:14px">
            <div style="background:rgba(255,255,255,0.08);border-radius:10px;padding:10px">
              <div style="font-size:10px;color:rgba(255,255,255,0.5);margin-bottom:4px">🏆 冠军</div>
              <div style="font-size:16px;font-weight:900">${pick.champion?teamLabel(pick.champion):'<span style="color:rgba(255,255,255,0.3)">未选</span>'}</div>
            </div>
            <div style="background:rgba(255,255,255,0.08);border-radius:10px;padding:10px">
              <div style="font-size:10px;color:rgba(255,255,255,0.5);margin-bottom:4px">🥈 亚军</div>
              <div style="font-size:16px;font-weight:900">${pick.runnerUp?teamLabel(pick.runnerUp):'<span style="color:rgba(255,255,255,0.3)">未选</span>'}</div>
            </div>
            <div style="background:rgba(255,255,255,0.08);border-radius:10px;padding:10px">
              <div style="font-size:10px;color:rgba(255,255,255,0.5);margin-bottom:4px">👟 金靴</div>
              <div style="font-size:16px;font-weight:900">${pick.goldenBoot||'<span style="color:rgba(255,255,255,0.3)">未选</span>'}</div>
            </div>
            <div style="background:rgba(255,255,255,0.08);border-radius:10px;padding:10px">
              <div style="font-size:10px;color:rgba(255,255,255,0.5);margin-bottom:4px">⚽ 金球</div>
              <div style="font-size:16px;font-weight:900">${pick.goldenBall||'<span style="color:rgba(255,255,255,0.3)">未选</span>'}</div>
            </div>
          </div>
          <div style="background:rgba(246,196,83,0.12);border-radius:10px;padding:10px;margin-top:10px">
            <div style="font-size:10px;color:rgba(255,255,255,0.5);margin-bottom:4px">🔲 四强</div>
            <div style="font-size:14px;font-weight:700">${(pick.top4||[]).length?pick.top4.map(teamLabel).join('  '):'<span style="color:rgba(255,255,255,0.3)">未选</span>'}</div>
          </div>
          <div style="background:rgba(255,255,255,0.08);border-radius:10px;padding:10px;margin-top:6px">
            <div style="font-size:10px;color:rgba(255,255,255,0.5);margin-bottom:4px">⚽ 球队经理人（3队）</div>
            <div style="font-size:14px;font-weight:700">${(pick.teams||[]).length?pick.teams.map(teamLabel).join('  '):'<span style="color:rgba(255,255,255,0.3)">未选</span>'}</div>
          </div>
          <div style="background:rgba(255,255,255,0.08);border-radius:10px;padding:10px;margin-top:6px">
            <div style="font-size:10px;color:rgba(255,255,255,0.5);margin-bottom:4px">👟 射手经理人（5人）</div>
            <div style="font-size:14px;font-weight:700">${(pick.scorers||[]).length?pick.scorers.join('  '):'<span style="color:rgba(255,255,255,0.3)">未选</span>'}</div>
          </div>
          <div style="background:rgba(246,196,83,0.12);border:1px solid rgba(246,196,83,0.3);border-radius:10px;padding:10px;margin-top:6px">
            <div style="font-size:10px;color:rgba(255,255,255,0.5);margin-bottom:4px">🐴 黑马签</div>
            <div style="font-size:16px;font-weight:900">${pick.darkHorse?teamLabel(pick.darkHorse):'<span style="color:rgba(255,255,255,0.3)">未选</span>'}</div>
          </div>
        </div>
      </div>
    </main>
  `;
}

function teamsView() {
  const query = (state.teamSearch || "").trim().toLowerCase();
  const filteredGroups = query
    ? WC_DATA.groups.map(([group, ...names]) => [group, ...names.filter((n) => {
        const t = teamByName(n);
        return t.zh.includes(query) || t.name.toLowerCase().includes(query) || t.squad.some((s) => s.includes(query));
      })]).filter((g) => g.length > 1)
    : WC_DATA.groups;
  return `
    <main class="content">
      <section class="panel">
        <div class="section-title"><div><p>48 队数据库</p><strong>12 组，每组 4 队</strong></div><span>Seed Data</span></div>
        <input id="teamSearch" placeholder="搜索球队或球员..." value="${state.teamSearch||''}" style="margin-bottom:10px" />
        <div class="group-list">
          ${filteredGroups.map(([group, ...names]) => `
            <article class="group-card">
              <h3>Group ${group}</h3>
              ${names.map((name) => {
                const team = teamByName(name);
                return `<div class="team-line"><span>${team.flag}</span><div><strong>${team.zh}</strong><small>${team.squad.join(" · ")}</small></div></div>`;
              }).join("")}
            </article>
          `).join("")}
        </div>
      </section>
    </main>
  `;
}

function matchesView() {
  const playerPicks = state.matchPicks[state.currentUser] || {};
  const nowDate = new Date().toISOString().slice(0, 10);

  // 小组赛焦点战：管理员推送的 + 静态标记的，按时间排序
  const adminSpotlight = new Set(state.spotlightMatches || []);
  const groupMatches = WC_DATA.matches
    .filter((m) => !m.knockout && (m.spotlight || adminSpotlight.has(m.id)))
    .sort((a, b) => a.kickoffAt.localeCompare(b.kickoffAt));
  // 淘汰赛全部
  const koMatches = WC_DATA.matches.filter((m) => m.knockout);

  // 小组赛：取出最近 3 场（今天及之后的最早3场）
  const upcoming = groupMatches.filter((m) => m.date >= nowDate);
  const recentGroup = upcoming.slice(0, 3);
  const foldedGroup = groupMatches.filter((m) => !recentGroup.includes(m));
  const hasFoldedGroup = foldedGroup.length > 0;

  // 淘汰赛何时展开：已到达淘汰赛首日
  const koStartDate = koMatches[0] ? koMatches[0].date : "9999";
  const koVisible = nowDate >= koStartDate;

  function renderMatchCard(match) {
    const pick = typeof playerPicks[match.id] === "string" ? playerPicks[match.id] : "";
    const result = typeof state.results[match.id] === "string" ? state.results[match.id] : "";
    const earned = result && pick === result ? 2 : 0;
    const locked = isMatchLocked(match);
    const isUpcoming = match.date >= nowDate;
    const homeTeam = teamByName(match.home);
    const awayTeam = teamByName(match.away);
    const isResolved = !match.knockout || (!match.home.includes(":") && !match.away.includes(":"));

    // 紧迫度着色
    const kickoffMs = new Date(match.kickoffAt).getTime();
    const hoursLeft = (kickoffMs - Date.now()) / 3600000;
    let urgencyClass = "";
    if (locked) urgencyClass = "urgency-locked";
    else if (hoursLeft < 3) urgencyClass = "urgency-soon";
    else if (hoursLeft < 24) urgencyClass = "urgency-today";

    // 赛果反馈
    let feedbackHtml = "";
    if (result && pick) {
      if (pick === result) {
        feedbackHtml = `<span class="feedback-hit">✅ +${earned} 命中</span>`;
      } else {
        feedbackHtml = `<span class="feedback-miss">❌ 未中</span>`;
      }
    } else if (result && !pick) {
      feedbackHtml = '<span class="feedback-miss">— 未猜</span>';
    }

    return `
      <article class="match-card ${match.knockout ? "knockout" : ""} ${!isResolved ? "unresolved" : ""} ${urgencyClass}">
        <div class="match-head"><span>${match.stage}${match.group ? " " + match.group + "组" : ""}</span><b>${locked ? "已截止" : isUpcoming ? "即将开始" : "可竞猜"} ${hoursLeft>0&&!locked?Math.round(hoursLeft)+'h':''}</b></div>
        <strong>${homeTeam.flag} ${homeTeam.zh} vs ${awayTeam.zh} ${awayTeam.flag} ${feedbackHtml}</strong>
        ${match.knockout && !isResolved ? '<p class="match-note">⚠️ 对阵待小组赛结果确定</p>' : outcomePicker(match, pick, "data-match")}
        <p class="match-note">${match.date} · 截止：${formatDateTime(matchDeadline(match))}</p>
        <p class="match-note">官方赛果：${result ? outcomeLabel(result, match) : "待录入"} · 本场得分：${result ? earned : "待开奖"}</p>
      </article>
    `;
  }

  // 下一场焦点大卡片
  const nextUpcoming = groupMatches.filter(function(m) { return m.date >= nowDate && new Date(m.kickoffAt).getTime() > Date.now(); })[0];
  return `
    <main class="content">
      ${nextUpcoming ? `
      <section class="panel" style="text-align:center;border:2px solid var(--gold);background:linear-gradient(135deg,rgba(246,196,83,0.12),rgba(246,196,83,0.04))">
        <div class="section-title"><div><p>今晚焦点</p><strong>下一场可竞猜</strong></div><span id="cardCountdown" style="background:var(--red);color:#fff;font-weight:900">${(()=>{const d=new Date(nextUpcoming.kickoffAt).getTime()-Date.now();const h=Math.floor(d/3600000);const m=Math.floor((d%3600000)/60000);return h+'h'+m+'m';})()}</span></div>
        <div style="display:flex;align-items:center;justify-content:center;gap:16px;padding:8px 0">
          <div><span style="font-size:40px">${teamByName(nextUpcoming.home).flag}</span><p style="font-weight:900;margin:2px 0">${teamByName(nextUpcoming.home).zh}</p></div>
          <div style="font-size:24px;font-weight:900;color:var(--muted)">VS</div>
          <div><span style="font-size:40px">${teamByName(nextUpcoming.away).flag}</span><p style="font-weight:900;margin:2px 0">${teamByName(nextUpcoming.away).zh}</p></div>
        </div>
        <p class="match-note">${nextUpcoming.date} · ${nextUpcoming.kickoffAt.slice(11,16)} · ${nextUpcoming.group}组</p>
        ${(()=>{const mp=state.matchPicks[state.currentUser]||{};const picked=typeof mp[nextUpcoming.id]==='string'&&mp[nextUpcoming.id]!=='';const allPicks=getPlayers().map(p=>(state.matchPicks[p]||{})[nextUpcoming.id]).filter(Boolean);const unique=picked&&allPicks.filter(function(x){return x===mp[nextUpcoming.id];}).length===1;return picked?'<p style="font-weight:900;color:var(--green)">✅ 已猜'+(unique?' 🔥 唯一选择！等你通杀':'')+'</p>':'<p style="font-weight:900;color:var(--red)">⚠️ 还未猜</p>';})()}
        ${outcomePicker(nextUpcoming, (state.matchPicks[state.currentUser]||{})[nextUpcoming.id]||"", "data-match")}
        <p class="match-note">猜对 +2 · 唯一猜中额外 +2 <span style="cursor:pointer;color:var(--blue)" data-tab="matches">刷新</span></p>
      </section>` : ""}
      <section class="panel">
        <div class="section-title"><div><p>单场竞猜</p><strong>小组赛每天1场焦点战</strong></div><span>${groupMatches.length} 场</span></div>
        <div class="match-list">${recentGroup.map(renderMatchCard).join("")}</div>
        ${hasFoldedGroup ? `
        <details class="pick-detail" style="margin-top:8px">
          <summary><div class="section-title" style="margin:0"><div><p>更多小组赛</p><strong>已过期 / 未来场次</strong></div><span>${foldedGroup.length} 场</span></div></summary>
          <div class="match-list" style="margin-top:12px">${foldedGroup.map(renderMatchCard).join("")}</div>
        </details>` : ""}
      </section>
      <section class="panel">
        <details class="pick-detail" ${koVisible ? "open" : ""}>
          <summary>
            <div class="section-title" style="margin:0">
              <div><p>淘汰赛竞猜</p><strong>32 场全部开放</strong></div>
              <span>${koMatches.length} 场 · ${koVisible ? "已展开" : "点击展开"}</span>
            </div>
          </summary>
          <div class="match-list" style="margin-top:12px">${koMatches.map(renderMatchCard).join("")}</div>
        </details>
        ${!koVisible ? '<p class="match-note" style="text-align:center;padding:8px">🔒 淘汰赛对阵待小组赛结束后公布，届时自动展开</p>' : ""}
      </section>
    </main>
  `;
}

function adminView() {
  if (!state.adminUnlocked) {
    return `
      <main class="content form-stack">
        <section class="panel admin-lock">
          <div class="section-title"><div><p>管理员权限</p><strong>赛果录入需要解锁</strong></div><span>Admin</span></div>
          <p>为避免玩家误改官方数据，录入页需要管理员口令。当前各位玩家只能在其他页面提交自己的竞猜。</p>
          <label>管理员口令<input id="adminPassword" type="password" placeholder="输入口令" /></label>
          <button id="adminLogin" class="primary" type="button">进入录入页</button>
        </section>
      </main>
    `;
  }

  const tab = state.adminTab || "matches";
  const tabs = [
    ["dashboard", "总览"],
    ["matches", "赛果管理"],
    ["spotlight", "焦点战"],
    ["players", "玩家奖金"],
    ["log", "快速记录"],
  ];

  return `
    <main class="content form-stack">
      <section class="panel lock-panel">
        <div>
          <p>管理员模式</p>
          <strong>${tabs.find(t=>t[0]===tab)?.[1]||''}</strong>
        </div>
        <button id="adminLogout" class="primary small" type="button">退出</button>
      </section>
      <nav class="bottom-nav" style="position:static;width:100%;margin:4px 0;grid-template-columns:repeat(5,1fr)">
        ${tabs.map(([key,label]) => `<button class="${tab===key?'active':''}" data-admin-tab="${key}" type="button" style="font-size:12px">${label}</button>`).join("")}
      </nav>
      ${tab==="dashboard" ? adminDashboardTab() : ""}
      ${tab==="matches" ? adminMatchesTab() : ""}
      ${tab==="spotlight" ? adminSpotlightTab() : ""}
      ${tab==="players" ? adminPlayersTab() : ""}
      ${tab==="log" ? adminLogTab() : ""}
    </main>
  `;
}

function adminDashboardTab() {
  const now = Date.now();
  const pendingResults = WC_DATA.matches.filter(function(m) {
    const ko = new Date(m.kickoffAt).getTime();
    return ko < now && !(state.results||{})[m.id] && (!m.knockout || (!m.home.includes(":")&&!m.away.includes(":")));
  }).slice(0, 5);

  const upcomingToday = WC_DATA.matches.filter(function(m) {
    const ko = new Date(m.kickoffAt).getTime();
    return ko > now && ko - now < 86400000 && (!m.knockout || (!m.home.includes(":")&&!m.away.includes(":")));
  });

  const players = getPlayers();
  const preLocked = isPreTournamentLocked();
  const incompletePlayers = players.filter(function(p) {
    const pick = state.picks&&state.picks[p]||{};
    return !pick.champion||!pick.runnerUp||(pick.top4||[]).length<4||!pick.goldenBoot||!pick.goldenBall||(pick.teams||[]).length<3||(pick.scorers||[]).length<5||!pick.darkHorse;
  });

  return `
      <section class="panel">
        <div class="section-title"><div><p>管理总览</p><strong>一键掌握全局状态</strong></div></div>
      </section>
      <div class="score-strip">
        <div><span>待录赛果</span><strong>${pendingResults.length}</strong><small>场</small></div>
        <div><span>今日比赛</span><strong>${upcomingToday.length}</strong><small>场</small></div>
        <div><span>未完成提交</span><strong>${incompletePlayers.length}</strong><small>人</small></div>
        <div><span>总玩家</span><strong>${players.length}</strong><small>人</small></div>
      </div>
      ${pendingResults.length > 0 ? `
      <section class="panel">
        <div class="section-title"><div><p>⚠️ 待录入赛果</p><strong>已过开球时间但无结果</strong></div></div>
        <div class="match-list">${pendingResults.map(function(m){var ht=teamByName(m.home);var at=teamByName(m.away);return '<article class="match-card"><div class="match-head"><span>'+m.date+'</span><b>'+m.stage+'</b></div><strong>'+ht.flag+' '+ht.zh+' vs '+at.zh+' '+at.flag+'</strong><p class="match-note">开球：'+m.kickoffAt.slice(11,16)+' · 已过截止</p></article>';}).join('')}</div>
      </section>` : '<section class="panel"><p class="match-note" style="text-align:center;padding:12px">✅ 暂无待录入赛果</p></section>'}
      ${!preLocked && incompletePlayers.length > 0 ? `
      <section class="panel">
        <div class="section-title"><div><p>📝 未完成提交</p><strong>赛前截止前提醒</strong></div></div>
        <div style="display:flex;flex-wrap:wrap;gap:4px">${incompletePlayers.map(function(p){var pick=state.picks&&state.picks[p]||{};var missing=[];if(!pick.champion)missing.push('冠军');if(!pick.runnerUp)missing.push('亚军');if((pick.top4||[]).length<4)missing.push('四强');if(!pick.goldenBoot)missing.push('金靴');if(!pick.goldenBall)missing.push('金球');if(!pick.darkHorse)missing.push('黑马');if((pick.teams||[]).length<3)missing.push('球队');if((pick.scorers||[]).length<5)missing.push('射手');return '<span style="padding:4px 10px;background:#ffe6e9;color:var(--red);border-radius:12px;font-size:12px;font-weight:700">'+p+' 缺：'+missing.join('/')+'</span>';}).join('')}</div>
      </section>` : ''}
      <section class="panel">
        <div class="section-title"><div><p>快速操作</p></div></div>
        <div class="quick-log">
          <button data-admin-tab="matches" class="primary" style="background:var(--blue)" type="button">录入赛果</button>
          <button data-admin-tab="spotlight" class="primary" style="background:var(--green)" type="button">推送焦点战</button>
          <button data-admin-tab="players" class="primary" type="button">管理玩家</button>
        </div>
      </section>`;
}

function adminMatchesTab() {
  // 球队晋级状态
  const teamStatOptions = WC_DATA.teams.map((t) => {
    const s = state.teamStats && state.teamStats[t.id] ? state.teamStats[t.id] : {};
    return { id: t.id, flag: t.flag, zh: t.zh, group: t.group, win: s.win||0, draw: s.draw||0, r16: s.r16||0, qf: s.qf||0, sf: s.sf||0, runnerUp: s.runnerUp||0, champion: s.champion||0 };
  }).sort((a, b) => a.group.localeCompare(b.group) || a.zh.localeCompare(b.zh));

  return `
      <section class="panel">
        <div class="section-title"><div><p>球队晋级状态</p><strong>设置小组战绩 + 淘汰赛晋级</strong></div></div>
        <p class="match-note">点击 +1/-1 调整，小组胜/平，淘汰赛晋级/夺冠</p>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:6px;max-height:50vh;overflow:auto">
          ${teamStatOptions.map((t) => `
            <div style="background:var(--wash);border-radius:10px;padding:8px;display:flex;align-items:center;gap:6px">
              <span style="font-size:18px">${t.flag}</span>
              <div style="flex:1;min-width:0">
                <strong style="font-size:11px">${t.zh}</strong>
                <div style="display:flex;gap:2px;margin-top:3px;flex-wrap:wrap">
                  <button data-team-stat="${t.id}" data-field="win" style="font-size:10px;padding:1px 4px;border-radius:4px;border:1px solid var(--line);background:white">胜${t.win}</button>
                  <button data-team-stat="${t.id}" data-field="draw" style="font-size:10px;padding:1px 4px;border-radius:4px;border:1px solid var(--line);background:white">平${t.draw}</button>
                  <button data-team-stat="${t.id}" data-field="r16" style="font-size:10px;padding:1px 4px;border-radius:4px;border:1px solid var(--line);background:${t.r16?'var(--green)':'white'};color:${t.r16?'white':'inherit'}">16强${t.r16||0}</button>
                  <button data-team-stat="${t.id}" data-field="qf" style="font-size:10px;padding:1px 4px;border-radius:4px;border:1px solid var(--line);background:${t.qf?'var(--green)':'white'};color:${t.qf?'white':'inherit'}">8强${t.qf||0}</button>
                  <button data-team-stat="${t.id}" data-field="sf" style="font-size:10px;padding:1px 4px;border-radius:4px;border:1px solid var(--line);background:${t.sf?'var(--green)':'white'};color:${t.sf?'white':'inherit'}">4强${t.sf||0}</button>
                  <button data-team-stat="${t.id}" data-field="runnerUp" style="font-size:10px;padding:1px 4px;border-radius:4px;border:1px solid var(--line);background:${t.runnerUp?'#c0c0c0':'white'}">亚军${t.runnerUp||0}</button>
                  <button data-team-stat="${t.id}" data-field="champion" style="font-size:10px;padding:1px 4px;border-radius:4px;border:1px solid var(--line);background:${t.champion?'var(--gold)':'white'}">冠军${t.champion||0}</button>
                </div>
              </div>
            </div>
          `).join('')}
        </div>
      </section>
      <section class="panel">
        <div class="section-title"><div><p>最终奖项</p><strong>冠军/亚军/金靴/金球奖</strong></div></div>
        <label>冠军<select data-result-field="champion"><option value="">待定</option>${optionList(WC_DATA.teams, state.results.champion)}</select></label>
        <label>亚军<select data-result-field="runnerUp"><option value="">待定</option>${optionList(WC_DATA.teams, state.results.runnerUp)}</select></label>
        <label>金靴<select data-result-field="goldenBoot"><option value="">待定</option>${optionList(allPlayers(), state.results.goldenBoot, (p) => `${p.flag} ${p.name} · ${p.teamZh}`, (p) => p.name)}</select></label>
        <label>金球奖<select data-result-field="goldenBall"><option value="">待定</option>${optionList(allPlayers(), state.results.goldenBall, (p) => `${p.flag} ${p.name} · ${p.teamZh}`, (p) => p.name)}</select></label>
      </section>
      <section class="panel">
        <div class="section-title"><div><p>截止时间</p><strong>超过截止时间自动锁定</strong></div></div>
        <label>赛前模块截止<input type="datetime-local" data-deadline="preTournamentAt" value="${toDateTimeLocal(preTournamentDeadline())}" /></label>
        <div class="deadline-list">
          ${WC_DATA.matches.filter((m) => !m.knockout || (!m.home.includes(":") && !m.away.includes(":"))).map((match) => `
            <label>${teamByName(match.home).flag} ${teamByName(match.home).zh} vs ${teamByName(match.away).zh} ${teamByName(match.away).flag}
              <input type="datetime-local" data-deadline="match:${match.id}" value="${toDateTimeLocal(matchDeadline(match))}" />
            </label>
          `).join("")}
        </div>
      </section>
      <section class="panel">
        <div class="section-title"><div><p>赛果录入</p><strong>90分钟内胜/平/负</strong></div></div>
        <div class="match-list" style="max-height:60vh;overflow:auto">
          ${WC_DATA.matches.filter((m) => !m.knockout || (!m.home.includes(":") && !m.away.includes(":"))).sort((a,b) => a.date.localeCompare(b.date)).map((match) => {
            const result = typeof state.results[match.id] === "string" ? state.results[match.id] : "";
            return `
              <article class="match-card">
                <div class="match-head"><span>${match.date} ${match.group||''}组</span><b>${match.stage}</b></div>
                <strong>${teamByName(match.home).flag} ${teamByName(match.home).zh} vs ${teamByName(match.away).zh} ${teamByName(match.away).flag}</strong>
                ${outcomePicker(match, result, "data-result")}
              </article>
            `;
          }).join("")}
        </div>
      </section>`;
}

function adminSpotlightTab() {
  return `
      <section class="panel">
        <div class="section-title"><div><p>焦点战推送</p><strong>推送后显示在竞猜页，未推送则折叠</strong></div><span>${(state.spotlightMatches||[]).length} 场已推送</span></div>
        <div class="match-list" style="max-height:70vh;overflow:auto">
          ${WC_DATA.matches.filter((m) => !m.knockout).sort((a, b) => a.kickoffAt.localeCompare(b.kickoffAt)).map((m) => {
            const isSpot = (state.spotlightMatches || []).includes(m.id) || m.spotlight;
            const ht = teamByName(m.home); const at = teamByName(m.away);
            return `<article class="match-card" style="opacity:${isSpot?'1':'0.55'}">
              <div class="match-head"><span>${m.date} ${m.group}组</span><b>${isSpot ? '🔔 已推送' : '折叠中'}</b></div>
              <strong>${ht.flag} ${ht.zh} vs ${at.zh} ${at.flag}</strong>
              <button class="${isSpot ? 'primary' : ''}" data-spotlight="${m.id}" type="button" style="width:100%;padding:8px;border-radius:10px;font-weight:700;${isSpot ? '' : 'background:var(--wash);border:1px solid var(--line)'}">${isSpot ? '✓ 取消推送' : '📢 推送为焦点战'}</button>
            </article>`;
          }).join("")}
        </div>
      </section>`;
}

function adminPlayersTab() {
  const pls = getPlayers();
  return `
      <section class="panel">
        <div class="section-title"><div><p>玩家管理</p><strong>添加/移除玩家</strong></div><span>${pls.length} 人</span></div>
        <div class="quick-log" style="margin-bottom:8px">
          <input id="newPlayerName" placeholder="新玩家名" />
          <button id="addPlayer" class="primary" style="background:var(--green)" type="button">添加</button>
        </div>
        <p class="match-note">点击已有玩家名可移除（至少保留1人）</p>
        <div class="chip-grid" style="margin-bottom:12px" data-field="adminPlayers" data-limit="100">
          ${pls.map((p) => `<button class="chip active" data-value="${p}" type="button" title="点击移除">${p} ✕</button>`).join("")}
        </div>
      </section>
      <section class="panel">
        <div class="section-title"><div><p>奖金配置</p><strong>进场费 + 分成比例</strong></div></div>
        <label>每人进场费（元）
          <input id="entryFee" type="number" value="${state.entryFee || 200}" min="1" />
        </label>
        <label>分成比例（必须合计100%）
          <div class="score-strip" style="margin-top:6px">
            <input id="split0" type="number" value="${Math.round((state.prizeSplit||[0.6,0.3,0.1])[0]*100)}" min="1" max="98" style="text-align:center" />
            <input id="split1" type="number" value="${Math.round((state.prizeSplit||[0.6,0.3,0.1])[1]*100)}" min="1" max="98" style="text-align:center" />
            <input id="split2" type="number" value="${Math.round((state.prizeSplit||[0.6,0.3,0.1])[2]*100)}" min="1" max="98" style="text-align:center" />
          </div>
        </label>
        <p class="match-note">奖池：${pls.length}人 × ${state.entryFee||200}元 = <b>${pls.length*(state.entryFee||200)}元</b> · 冠军 ${Math.round((state.prizeSplit||[0.6,0.3,0.1])[0]*100)}% = ${Math.round(pls.length*(state.entryFee||200)*(state.prizeSplit||[0.6,0.3,0.1])[0])}元</p>
      </section>`;
}

function adminLogTab() {
  return `
      <section class="panel">
        <div class="section-title"><div><p>快速加分</p><strong>手动录入额外积分</strong></div></div>
        <div class="quick-log">
          <select id="logPlayer">${getPlayers().map((player) => `<option>${player}</option>`).join("")}</select>
          <input id="logText" placeholder="事件描述？" />
          <input id="logPoints" type="number" step="0.5" placeholder="+分" />
          <button id="addLog" class="primary" type="button">记录</button>
        </div>
      </section>
      <section class="panel">
        <div class="section-title"><div><p>最近记录</p><strong>最近20条</strong></div></div>
        <div class="activity-list">
          ${(state.activity||[]).filter(a=>a.module==='manual'||a.module==='admin').slice(0,20).map((item) => `
            <article>
              <span>${relativeTime(item.at)}</span>
              <div><strong>${item.player}</strong><p>${item.text}</p></div>
              <b class="${item.points>=0?'plus':'minus'}">${item.points?`${item.points>0?'+':''}${item.points}`:'·'}</b>
            </article>
          `).join("")||'<p class="match-note">暂无记录</p>'}
        </div>
      </section>`;
}

function rulesView() {
  const playerCount = getPlayers().length;
  const entryFee = state.entryFee || 200;
  const prizePool = playerCount * entryFee;
  const split = state.prizeSplit || [0.6, 0.3, 0.1];
  return `
    <main class="content">
      <section class="panel rules">
        <div class="section-title"><div><p>联赛规则 V2.0</p><strong>可扩展奖金池模式</strong></div></div>
        <h3>一、基本信息</h3>
        <p>参赛人数 ${playerCount} 人；每人进场 ${entryFee} 元；奖池 ${prizePool} 元；竞猜周期为世界杯开赛至决赛结束；最终排名按总积分排序。</p>

        <h3>二、奖金分配</h3>
        <div class="rule-grid">
          <span>第一名 ${Math.round(split[0]*100)}%</span><b>${Math.round(prizePool * split[0])} 元</b>
          <span>第二名 ${Math.round(split[1]*100)}%</span><b>${Math.round(prizePool * split[1])} 元</b>
          <span>第三名 ${Math.round(split[2]*100)}%</span><b>${Math.round(prizePool * split[2])} 元</b>
        </div>
        <h3>三、玩家扩展</h3>
        <p>管理员可随时新增或移除玩家。新增玩家需要支付 ${entryFee} 元进场费加入奖池，奖池自动增加。新增玩家可以立即参与竞猜（未超截止时间的项目均可填报）。已移除玩家的竞猜数据保留但不参与排名和分奖。</p>

        <h3>四、世界杯预测</h3>
        <p>赛前提交一次，揭幕战开始前锁定。冠军猜中 +20，亚军猜中 +10，四强每猜中 1 队 +2，金靴猜中 +10，金球猜中 +10。所有项目按实际命中累计，不设置最高分上限。</p>

        <h3>五、球队经理人</h3>
        <p>每人选择 3 支国家队，允许与预测冠军重复。小组赛胜 +2，平 +1，负 +0；晋级 16 强 +3，8 强 +5，4 强 +8，亚军 +10，冠军 +15。冠军不叠加亚军。三支球队累计计分，不设置最高分上限。</p>

        <h3>六、射手经理人</h3>
        <p>每人选择 5 名球员。每进 1 球 +2，每助攻 1 次 +1，获得金靴 +10。点球大战进球不计，五名球员累计计分，不设置最高分上限。</p>

        <h3>七、单场竞猜 + 冷门奖励</h3>
        <p>小组赛每天开放 1 场焦点赛事；淘汰赛全部比赛开放竞猜。每场只猜 90 分钟内胜 / 平 / 负，含伤停补时，不含加时赛和点球大战。猜中 +2。如果某场比赛有且仅有一人猜中（冷门），额外 +2。按开放场次累计计分，不设置最高分上限。</p>

        <h3>八、黑马签</h3>
        <p>每人选择 1 支非种子球队。晋级累计：16强 +3，8强 +5，4强 +8，亚军 +10，夺冠 +12。冠军不叠加亚军，夺冠累计 3+5+8+12=28 分，亚军 3+5+8+10=26 分。非种子队共 ${WC_DATA.teams.filter(function(t){return !t.seed;}).length} 支。</p>

        <h3>九、平分规则</h3>
        <p>总积分相同，依次比较：球队经理人积分、射手经理人积分、单场竞猜积分、黑马签积分、决赛 90 分钟胜平负是否猜中。如仍相同，则并列或由管理员赛前约定加赛规则。</p>

        <h3>十、锁定与数据来源</h3>
        <p>世界杯预测、球队经理人、射手经理人均在揭幕战实际开球前锁定；单场竞猜在对应比赛实际开球前锁定。截止时间由管理员按官方赛程配置，页面会自动判断是否还能填报。所有计分以 FIFA 世界杯官方统计数据作为唯一依据。</p>
      </section>
    </main>
  `;
}

function nav() {
  const tabs = [
    ["home", "总榜"],
    ["picks", "竞猜"],
    ["teams", "球队"],
    ["matches", "单场"],
    ["admin", "录入"],
    ["rules", "规则"]
  ];
  return `<nav class="bottom-nav">${tabs.map(([key, label]) => `<button class="${state.activeTab === key ? "active" : ""}" data-tab="${key}" type="button">${label}</button>`).join("")}</nav>`;
}

function render() {
  const views = { home: homeView, picks: picksView, teams: teamsView, matches: matchesView, admin: adminView, rules: rulesView };
  $("#app").innerHTML = header() + views[state.activeTab]() + nav();
  bindEvents();
}

function bindEvents() {
  $("#userSelect").addEventListener("change", (event) => {
    state.currentUser = event.target.value;
    saveState();
    render();
  });

  $$("[data-tab]").forEach((el) => el.addEventListener("click", () => {
    state.activeTab = el.dataset.tab;
    saveState();
    render();
  }));

  $$("[data-pick]").forEach((select) => select.addEventListener("change", () => {
    if (isPreTournamentLocked()) return render();
    ensurePlayer(state.currentUser)[select.dataset.pick] = select.value;
    saveState();
  }));

  $$(".chip-grid").forEach((grid) => grid.addEventListener("click", (event) => {
    const chip = event.target.closest(".chip");
    if (!chip || isPreTournamentLocked()) return;
    event.stopPropagation();
    const pick = ensurePlayer(state.currentUser);
    const field = grid.dataset.field;
    const limit = Number(grid.dataset.limit);
    const selected = new Set(pick[field] || []);
    if (selected.has(chip.dataset.value)) {
      selected.delete(chip.dataset.value);
    } else if (selected.size < limit) {
      selected.add(chip.dataset.value);
    }
    pick[field] = Array.from(selected);
    saveState();
    render();
  }));

  $$(".player-list").forEach((list) => list.addEventListener("click", (event) => {
    const option = event.target.closest(".player-option");
    if (!option || isPreTournamentLocked()) return;
    const pick = ensurePlayer(state.currentUser);
    const selected = new Set(pick.scorers);
    selected.has(option.dataset.value) ? selected.delete(option.dataset.value) : selected.add(option.dataset.value);
    pick.scorers = Array.from(selected).slice(0, 5);
    saveState();
    render();
  }));

  // 导出竞猜图片
  const btnExport = $("#btnExportPicks");
  if (btnExport) btnExport.addEventListener("click", function() {
    var el = document.getElementById("exportArea");
    if (!el || typeof html2canvas === "undefined") { showToast("导出失败，请刷新后重试", "error"); return; }
    el.style.display = "block";
    html2canvas(el.firstElementChild, { scale: 2, backgroundColor: "#ffffff" }).then(function(canvas) {
      el.style.display = "none";
      var link = document.createElement("a");
      link.download = "worldcup-picks-" + (state.currentUser||"me") + ".png";
      link.href = canvas.toDataURL("image/png");
      link.click();
      showToast("图片已下载", "success");
    }).catch(function() {
      el.style.display = "none";
      showToast("导出失败", "error");
    });
  });

  // 积分明细弹层
  $$("[data-score-detail]").forEach((el) => el.addEventListener("click", () => {
    document.getElementById("scoreModal")?.remove();
    const html = scoreDetailModal(el.dataset.scoreDetail);
    const div = document.createElement("div");
    div.innerHTML = html;
    document.body.appendChild(div.firstElementChild);
  }));

  // 移除已选球队/四强
  $$("[data-remove-pick]").forEach((button) => button.addEventListener("click", (event) => {
    event.stopPropagation();
    if (isPreTournamentLocked()) return;
    const pick = ensurePlayer(state.currentUser);
    const field = button.dataset.field;
    pick[field] = (pick[field] || []).filter((v) => v !== button.dataset.removePick);
    saveState();
    render();
  }));

  $$("[data-remove-scorer]").forEach((button) => button.addEventListener("click", () => {
    if (isPreTournamentLocked()) return;
    const pick = ensurePlayer(state.currentUser);
    pick.scorers = pick.scorers.filter((name) => name !== button.dataset.removeScorer);
    saveState();
    render();
  }));

  const scorerTeamFilter = $("#scorerTeamFilter");
  if (scorerTeamFilter) {
    scorerTeamFilter.addEventListener("change", (event) => {
      state.scorerTeamFilter = event.target.value;
      saveState();
      render();
    });
  }

  const teamSearch = $("#teamSearch");
  if (teamSearch) {
    teamSearch.addEventListener("input", () => {
      state.teamSearch = teamSearch.value;
      saveState();
      render();
    });
  }

  const scorerSearch = $("#scorerSearch");
  if (scorerSearch) {
    scorerSearch.addEventListener("input", (event) => {
      state.scorerSearch = event.target.value;
      saveState();
      const query = event.target.value.trim().toLowerCase();
      $$(".player-option").forEach((option) => {
        option.hidden = query && !option.dataset.searchText.toLowerCase().includes(query);
      });
    });
  }

  $$("[data-match]").forEach((button) => button.addEventListener("click", () => {
    const match = WC_DATA.matches.find((item) => item.id === button.dataset.match);
    if (!match || isMatchLocked(match)) return render();
    const map = state.matchPicks[state.currentUser] || (state.matchPicks[state.currentUser] = {});
    map[button.dataset.match] = button.dataset.outcome;
    saveState();
    render();
  }));

  $$("[data-result]").forEach((button) => button.addEventListener("click", () => {
    if (!state.adminUnlocked) return render();
    state.results[button.dataset.result] = button.dataset.outcome;
    const matchCard = button.closest(".match-card");
    const matchTitle = matchCard && matchCard.querySelector("strong") ? matchCard.querySelector("strong").textContent : "单场比赛";
    addActivity("系统", `录入赛果：${matchTitle} = ${button.textContent.trim()}`, 0, "result");
    saveState();
    render();
  }));

  $$("[data-result-field]").forEach((select) => select.addEventListener("change", () => {
    if (!state.adminUnlocked) return render();
    state.results[select.dataset.resultField] = select.value;
    addActivity("系统", `更新官方结果：${select.dataset.resultField} = ${select.selectedOptions[0].textContent}`, 0, "result");
    saveState();
  }));

  $$("[data-deadline]").forEach((input) => input.addEventListener("change", () => {
    if (!state.adminUnlocked) return render();
    state.deadlines = state.deadlines || {};
    state.deadlines[input.dataset.deadline] = input.value;
    addActivity("系统", `更新截止时间：${input.dataset.deadline} = ${formatDateTime(input.value)}`, 0, "deadline");
    saveState();
    render();
  }));

  const adminLogin = $("#adminLogin");
  if (adminLogin) {
    adminLogin.addEventListener("click", () => {
      const passwordInput = $("#adminPassword");
      const password = passwordInput ? passwordInput.value : "";
      if (password !== "2026") {
        addActivity("系统", "管理员口令错误，录入页未解锁。", 0, "admin");
        render();
        return;
      }
      state.adminUnlocked = true;
      addActivity("系统", "管理员已解锁录入页。", 0, "admin");
      saveState();
      render();
    });
  }

  const adminLogout = $("#adminLogout");
  if (adminLogout) {
    adminLogout.addEventListener("click", () => {
      state.adminUnlocked = false;
      addActivity("系统", "管理员已退出录入页。", 0, "admin");
      saveState();
      render();
    });
  }

  const addLog = $("#addLog");
  if (addLog) {
    addLog.addEventListener("click", () => {
      if (!state.adminUnlocked) return render();
      const player = $("#logPlayer").value;
      const text = $("#logText").value.trim();
      const points = Number($("#logPoints").value || 0);
      if (!text) return;
      addActivity(player, text, points, "manual");
      saveState();
      render();
    });
  }

  // === 玩家管理 ===
  const addPlayer = $("#addPlayer");
  if (addPlayer) {
    addPlayer.addEventListener("click", () => {
      if (!state.adminUnlocked) return render();
      const name = ($("#newPlayerName").value || "").trim();
      if (!name) return;
      if (!state.players) state.players = [...getPlayers()];
      if (!state.players.includes(name)) {
        state.players.push(name);
        ensurePlayer(name);
        addActivity("系统", `管理员添加了玩家：${name}`, 0, "admin");
        saveState();
        render();
      }
    });
  }

  // 点击已有玩家名移除
  $$('[data-field="adminPlayers"] .chip').forEach((chip) => chip.addEventListener("click", () => {
    if (!state.adminUnlocked) return render();
    if (getPlayers().length <= 1) return; // 至少保留 1 人
    const name = chip.dataset.value;
    state.players = (state.players || getPlayers()).filter((p) => p !== name);
    addActivity("系统", `管理员移除了玩家：${name}`, 0, "admin");
    saveState();
    render();
  }));

  // 进场费变更
  const entryFeeInput = $("#entryFee");
  if (entryFeeInput) {
    entryFeeInput.addEventListener("change", () => {
      if (!state.adminUnlocked) return;
      const val = parseInt(entryFeeInput.value, 10);
      if (val >= 1) {
        state.entryFee = val;
        addActivity("系统", `调整进场费为 ${val} 元/人`, 0, "admin");
        saveState();
        render();
      }
    });
  }

  // 管理员子导航
  $$("[data-admin-tab]").forEach((btn) => btn.addEventListener("click", () => {
    state.adminTab = btn.dataset.adminTab;
    saveState();
    render();
  }));

  // 球队晋级状态调整
  $$("[data-team-stat]").forEach((btn) => btn.addEventListener("click", () => {
    if (!state.adminUnlocked) return;
    const tid = btn.dataset.teamStat;
    const field = btn.dataset.field;
    state.teamStats = state.teamStats || {};
    state.teamStats[tid] = state.teamStats[tid] || {};
    // 胜平负类字段累加，晋级类字段切换
    if (field === "win" || field === "draw") {
      state.teamStats[tid][field] = ((state.teamStats[tid][field] || 0) + 1) % 4;
    } else {
      state.teamStats[tid][field] = (state.teamStats[tid][field] || 0) ? 0 : 1;
    }
    const team = WC_DATA.teams.find((t) => t.id === tid);
    addActivity("系统", `更新${team.zh} ${field}=${state.teamStats[tid][field]}`, 0, "admin");
    saveState();
    render();
  }));

  // 焦点战推送切换
  $$("[data-spotlight]").forEach((btn) => btn.addEventListener("click", () => {
    if (!state.adminUnlocked) return;
    const mid = btn.dataset.spotlight;
    if (!state.spotlightMatches) state.spotlightMatches = [];
    const idx = state.spotlightMatches.indexOf(mid);
    if (idx >= 0) {
      state.spotlightMatches.splice(idx, 1);
      addActivity("系统", `取消焦点战推送：${mid}`, 0, "admin");
    } else {
      state.spotlightMatches.push(mid);
      addActivity("系统", `推送焦点战：${mid}`, 0, "admin");
    }
    saveState();
    render();
  }));

  // 奖金比例变更
  ["split0", "split1", "split2"].forEach((id, i) => {
    const el = $("#" + id);
    if (!el) return;
    el.addEventListener("change", () => {
      if (!state.adminUnlocked) return;
      const vals = [parseInt($("#split0").value, 10) || 60, parseInt($("#split1").value, 10) || 30, parseInt($("#split2").value, 10) || 10];
      const total = vals[0] + vals[1] + vals[2];
      if (total !== 100) return; // 必须合计 100%
      state.prizeSplit = vals.map((v) => v / 100);
      addActivity("系统", `调整奖金比例为 ${vals[0]}%/${vals[1]}%/${vals[2]}%`, 0, "admin");
      saveState();
      render();
    });
  });
}

function countdownText() {
  const now = Date.now();
  const upcoming = WC_DATA.matches
    .filter((m) => new Date(m.kickoffAt).getTime() > now)
    .sort((a, b) => a.kickoffAt.localeCompare(b.kickoffAt));
  if (!upcoming.length) return "全部比赛已结束";

  const next = upcoming[0];
  const kickoff = new Date(next.kickoffAt).getTime();
  const diff = kickoff - now;

  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  const mins = Math.floor((diff % 3600000) / 60000);
  const secs = Math.floor((diff % 60000) / 1000);

  const ht = teamByName(next.home);
  const at = teamByName(next.away);
  const matchLabel = `${ht.flag}${ht.zh} vs ${at.zh}${at.flag}`;
  const timeStr = days > 0 ? `${days}天${hours}时` : `${hours}时${mins}分${secs}秒`;

  return `⏱ 下一场 ${matchLabel} · ${timeStr}`;
}

let countdownTimer = null;
function startCountdown() {
  if (countdownTimer) clearInterval(countdownTimer);
  const el = () => document.getElementById("countdownDisplay");
  countdownTimer = setInterval(() => {
    const e = el();
    if (e) e.textContent = countdownText();
  }, 1000);
}

async function boot() {
  render();
  await initCloudState();
  render();
  startCountdown();
}

boot();
