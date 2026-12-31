// The server is stopped after a quiet period and needs up to about a minute to
// start again. Until it has answered once, GET requests are watched here: they
// are retried while the server can't be reached, and AppNotices tells the
// visitor what is going on. After the first answer requests are left alone.

export const SLOW_MS = 4000;
export const RETRY_DELAYS = [1000, 2000, 4000, 8000]; // the last one repeats
export const MAX_RETRIES = 12;

const HOST_ERRORS = [502, 503, 504];
const NETWORK_ERRORS = ["ERR_NETWORK", "ECONNABORTED", "ETIMEDOUT"];

const contentType = (response) => String(response.headers?.["content-type"] || "");

/** True when the response comes from our server, not from the hosting in front of it. */
const isFromServer = (response, config) => {
  if (HOST_ERRORS.includes(response.status)) return false;
  // No content, and the plain text answer of the server's request limit.
  if (response.status === 204 || response.status === 429) return true;
  if (config.responseType === "blob") return !contentType(response).includes("text/html");
  return contentType(response).includes("json");
};

// Set by the service worker (public/sw.js) on answers it saved earlier.
const isSavedCopy = (response) => Boolean(response.headers?.["x-saved-copy"]);

export function createServerWatch({ isOnline = () => globalThis.navigator?.onLine !== false } = {}) {
  const waiting = new Set(); // one entry per watched request: { status, resume }
  const listeners = new Set();
  const backListeners = new Set();
  let awake = false;
  let notice = null; // null | "waking" | "retrying" | "offline" | "stopped"
  let missed = 0;

  const update = () => {
    const statuses = [...waiting].map((entry) => entry.status).filter(Boolean);
    let next = null;
    if (statuses.length > 0) {
      next = isOnline() ? ["retrying", "stopped", "waking"].find((s) => statuses.includes(s)) : "offline";
    }
    if (next === notice) return;
    notice = next;
    listeners.forEach((fn) => fn());
  };

  const setStatus = (entry, status) => {
    entry.status = status;
    update();
  };

  /** Ends every pause, so the waiting requests are sent again now. */
  const retryNow = () => {
    [...waiting].forEach((entry) => {
      if (!entry.resume) return;
      entry.status = "retrying";
      entry.resume();
    });
    update();
  };

  const serverAnswered = () => {
    if (awake) return;
    awake = true;
    retryNow();
    backListeners.forEach((fn) => fn());
    backListeners.clear();
  };

  // Without `ms` the pause lasts until retryNow() or until the request is cancelled.
  const pause = (entry, ms, signal) =>
    new Promise((resolve) => {
      let timer;
      const done = () => {
        clearTimeout(timer);
        signal?.removeEventListener?.("abort", done);
        entry.resume = null;
        resolve();
      };
      if (ms) timer = setTimeout(done, ms);
      signal?.addEventListener?.("abort", done);
      entry.resume = done;
    });

  const sendOnce = async (send, config) => {
    let response;
    let error;
    try {
      response = await send(config);
    } catch (e) {
      error = e;
      response = e.response;
    }
    const saved = Boolean(response) && isSavedCopy(response);
    const answered = Boolean(response) && !saved && isFromServer(response, config);
    const unreachable = response ? !saved && !answered : NETWORK_ERRORS.includes(error.code);
    return { response, error, saved, answered, unreachable };
  };

  const sendUntilAnswered = async (send, config) => {
    const entry = { status: null, resume: null };
    waiting.add(entry);
    let failures = 0;
    try {
      for (;;) {
        const slow = setTimeout(() => setStatus(entry, "waking"), SLOW_MS);
        const result = await sendOnce(send, config);
        clearTimeout(slow);
        if (!result.unreachable) return result;

        if (!isOnline()) {
          setStatus(entry, "retrying");
          await pause(entry, null, config.signal);
          continue;
        }
        failures += 1;
        // Once we have given up, new requests get a single try.
        if (failures > MAX_RETRIES || notice === "stopped") {
          setStatus(entry, "stopped");
          await pause(entry, null, config.signal);
          failures = 0;
        } else {
          setStatus(entry, "retrying");
          await pause(entry, RETRY_DELAYS[Math.min(failures, RETRY_DELAYS.length) - 1], config.signal);
        }
      }
    } finally {
      waiting.delete(entry);
      update();
    }
  };

  return {
    /**
     * Wraps an axios adapter. Only GET requests are ever sent again. Use
     * `{ wakeRetry: false }` for one the page can do without.
     */
    wrap: (send) => async (config) => {
      if (awake) return send(config);
      const isGet = (config.method || "get").toLowerCase() === "get";
      const watched = isGet && config.wakeRetry !== false;
      const result = await (watched ? sendUntilAnswered : sendOnce)(send, config);
      if (result.answered) serverAnswered();
      else if (isGet && (result.saved || result.unreachable)) missed += 1;
      if (result.error) throw result.error;
      return result.response;
    },
    retryNow,
    connectionChanged: () => (isOnline() ? retryNow() : update()),
    getNotice: () => notice,
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    /** How many answers were a saved copy, or missing because the server was away. */
    missedAnswers: () => missed,
    /** Calls `fn` once, as soon as the server has answered. Returns a function that cancels it. */
    onServerBack: (fn) => {
      if (awake) fn();
      else backListeners.add(fn);
      return () => backListeners.delete(fn);
    },
  };
}

const serverWatch = createServerWatch();

if (typeof window !== "undefined") {
  window.addEventListener("online", serverWatch.connectionChanged);
  window.addEventListener("offline", serverWatch.connectionChanged);
}

export default serverWatch;
