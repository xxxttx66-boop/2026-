const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = Number(process.env.PORT || 4173);
const ROOT = __dirname;
const STORAGE_DIR = path.join(ROOT, "storage");
const STATE_FILE = path.join(STORAGE_DIR, "app-state.json");

// === 自动赛果抓取 ===
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "2026";
let fetchTask = null;
let fetchStatus = {
  enabled: false,
  running: false,
  lastFetchAt: "",
  lastFetchSummary: null,
  nextFetchAt: "",
  errorCount: 0
};

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".ico": "image/x-icon"
};

function ensureStorage() {
  fs.mkdirSync(STORAGE_DIR, { recursive: true });
  if (!fs.existsSync(STATE_FILE)) {
    writeState({ data: {}, updated_at: new Date().toISOString() });
  }
}

function readState() {
  ensureStorage();
  return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
}

function writeState(payload) {
  fs.mkdirSync(STORAGE_DIR, { recursive: true });
  const next = {
    data: payload.data || {},
    updated_at: payload.updated_at || new Date().toISOString()
  };
  const tempFile = `${STATE_FILE}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(next, null, 2));
  fs.renameSync(tempFile, STATE_FILE);
  return next;
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 2_000_000) {
        reject(new Error("Request body too large"));
        req.destroy();
      }
    });
    req.on("end", () => resolve(body));
    req.on("error", reject);
  });
}

function safeStaticPath(urlPath) {
  const cleanPath = decodeURIComponent(urlPath.split("?")[0]);
  const requested = cleanPath === "/" ? "/index.html" : cleanPath;
  const resolved = path.resolve(ROOT, `.${requested}`);
  if (!resolved.startsWith(ROOT)) return null;
  return resolved;
}

async function handleApi(req, res) {
  if (req.url.startsWith("/api/health")) {
    sendJson(res, 200, { ok: true, updated_at: readState().updated_at });
    return;
  }

  if (req.url.startsWith("/api/state") && req.method === "GET") {
    sendJson(res, 200, readState());
    return;
  }

  if (req.url.startsWith("/api/state") && req.method === "POST") {
    try {
      const body = await readBody(req);
      const payload = body ? JSON.parse(body) : {};
      // 写入保护：需口令
      if (!payload.password || payload.password !== ADMIN_PASSWORD) {
        sendJson(res, 403, { ok: false, error: "口令错误，写入被拒绝" });
        return;
      }
      sendJson(res, 200, writeState({ data: payload.data }));
    } catch (error) {
      sendJson(res, 400, { ok: false, error: error.message });
    }
    return;
  }

  // === 赛果抓取接口 ===

  // 获取抓取状态
  if (req.url.startsWith("/api/fetch-status")) {
    sendJson(res, 200, {
      ok: true,
      ...fetchStatus,
      serverTime: new Date().toISOString()
    });
    return;
  }

  // 手动触发抓取
  if (req.url.startsWith("/api/fetch-results") && req.method === "POST") {
      const body = await readBody(req);
      const payload = body ? JSON.parse(body) : {};
      const password = payload.password || "";

      if (password !== ADMIN_PASSWORD) {
        sendJson(res, 403, { ok: false, error: "口令错误" });
        return;
      }

      if (fetchStatus.running) {
        sendJson(res, 409, { ok: false, error: "抓取任务正在运行中，请稍后再试" });
        return;
      }

      let didSetRunning = false;
      try {
        // 异步执行抓取
        fetchStatus.running = true;
        didSetRunning = true;
        const dryRun = payload.dryRun === true;

        // 延迟加载抓取模块
        let summary;
        try {
          const { runFetch } = require("./scripts/fetch-match-results");
          summary = await runFetch({ dryRun });
        } catch (e) {
          summary = {
            startedAt: new Date().toISOString(),
            dryRun,
            apiOk: false,
            errors: ["抓取模块加载失败: " + e.message],
            details: []
          };
        }

        fetchStatus.running = false;
        didSetRunning = false;
        fetchStatus.lastFetchAt = new Date().toISOString();
        fetchStatus.lastFetchSummary = summary;
        if (summary.errors.length > 0) {
          fetchStatus.errorCount++;
        } else {
          fetchStatus.errorCount = 0;
        }

        computeNextFetchTime();
        sendJson(res, 200, { ok: true, summary });
      } catch (error) {
        if (didSetRunning) fetchStatus.running = false;
        sendJson(res, 500, { ok: false, error: error.message });
      }
      return;
  }

  sendJson(res, 404, { ok: false, error: "API not found" });
}

function handleStatic(req, res) {
  const filePath = safeStaticPath(req.url);
  if (!filePath || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }

  const ext = path.extname(filePath);
  res.writeHead(200, {
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    "Cache-Control": ext === ".html" ? "no-store" : "public, max-age=60"
  });
  fs.createReadStream(filePath).pipe(res);
}

/**
 * 判断当前是否在世界杯比赛期间
 */
function isDuringTournament() {
  const now = new Date();
  const start = new Date("2026-06-11T00:00:00+08:00");
  const end = new Date("2026-07-19T23:59:59+08:00");
  return now >= start && now <= end;
}

/**
 * 获取建议的抓取间隔（毫秒）
 */
function getFetchIntervalMs() {
  return isDuringTournament()
    ? 2 * 60 * 60 * 1000   // 比赛日：2 小时
    : 24 * 60 * 60 * 1000;  // 非比赛日：24 小时
}

/**
 * 计算下次抓取时间
 */
function computeNextFetchTime() {
  const interval = getFetchIntervalMs();
  fetchStatus.nextFetchAt = new Date(Date.now() + interval).toISOString();
}

/**
 * 启动定时抓取任务
 */
function startFetchScheduler() {
  if (fetchTask) return;

  // ESPN 和 dongqiudi 源不需要 API Key
  // 只有 api-football 源需要 FOOTBALL_API_KEY 环境变量
  fetchStatus.enabled = true;
  computeNextFetchTime();

  const runScheduledFetch = async () => {
    if (fetchStatus.running) {
      console.log("[Fetch] 上一轮抓取仍在运行，跳过本次");
      return;
    }

    try {
      console.log("[Fetch] 开始定时抓取...");
      fetchStatus.running = true;
      const { runFetch } = require("./scripts/fetch-match-results");
      const summary = await runFetch({ dryRun: false });

      fetchStatus.running = false;
      fetchStatus.lastFetchAt = new Date().toISOString();
      fetchStatus.lastFetchSummary = summary;
      if (summary.errors.length > 0) {
        fetchStatus.errorCount++;
        console.log("[Fetch] 抓取完成，有", summary.errors.length, "个错误");
      } else {
        fetchStatus.errorCount = 0;
        console.log("[Fetch] 抓取成功:", summary.resultsUpdated, "场赛果更新");
      }
    } catch (e) {
      fetchStatus.running = false;
      fetchStatus.errorCount++;
      console.error("[Fetch] 定时抓取异常:", e.message);
    }

    // 动态调整间隔
    computeNextFetchTime();
  };

  // 启动后延迟 60 秒执行第一次，然后每小时检查一次是否需要切换间隔
  setTimeout(runScheduledFetch, 60000);

  // 每小时检查一次是否需要抓取，并根据比赛期动态调整实际抓取间隔
  // 这样保证在比赛开始时（如揭幕战当天）不会错过赛果
  const CHECK_INTERVAL = 60 * 60 * 1000; // 每小时检查一次
  let lastFetchTime = 0;

  fetchTask = setInterval(() => {
    const now = Date.now();
    const desiredInterval = getFetchIntervalMs();
    // 距上次抓取超过期望间隔时才执行
    if (now - lastFetchTime >= desiredInterval) {
      lastFetchTime = now;
      runScheduledFetch();
    }
  }, CHECK_INTERVAL);

  console.log("[Fetch] 自动抓取已启动，比赛日间隔 2h，非比赛日 24h，检查频率 1h");
  computeNextFetchTime();
  console.log("[Fetch] 下次抓取:", fetchStatus.nextFetchAt);
}

const server = http.createServer((req, res) => {
  if (req.url.startsWith("/api/")) {
    handleApi(req, res);
    return;
  }
  handleStatic(req, res);
});

server.listen(PORT, () => {
  ensureStorage();
  console.log(`WorldCup app running at http://localhost:${PORT}`);
  startFetchScheduler();
});
