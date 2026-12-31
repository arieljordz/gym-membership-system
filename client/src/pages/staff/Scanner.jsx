import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";
import api, { getErrorMessage } from "../../api/axios.js";
import MemberSearch from "../../components/MemberSearch.jsx";
import Modal from "../../components/Modal.jsx";
import useQrCamera from "../../hooks/useQrCamera.js";
import { SCAN_RESULT } from "../../utils/constants.js";
import { formatDate, formatTime } from "../../utils/format.js";
import { playResult, unlockSound } from "../../utils/sound.js";

const REGION_ID = "qr-reader";
const RESULT_MS = 3000;
// A pass counts as gone once the camera hasn't seen it for this long. Until
// then it's ignored, so a member who lingers isn't checked straight back out.
const GONE_MS = 5000;
const RETRY_MS = 3000;
const RECENT_LIMIT = 6;

const ACTION_TITLE = { checkin: "Checked in", checkout: "Checked out", duplicate: "Already scanned" };
const titleOf = (r) => {
  if (r.access) return ACTION_TITLE[r.action] || "Allowed";
  if (r.result === "not_found") return "Code not accepted"; // expired, old or not ours
  return SCAN_RESULT[r.result]?.label || "Access denied";
};
const nameOf = (r) => (r.member ? `${r.member.firstName} ${r.member.lastName}` : "");
// The part of a live code that stays the same while the code itself changes.
const passOf = (text) => /^G2:([^:]+):/.exec(text)?.[1] || text;

function ResultOverlay({ result, onClose }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <button type="button" className={`scan-result ${result.access ? "ok" : "stop"}`} onClick={onClose}>
      <i className={`bi ${result.access ? "bi-check-circle-fill" : "bi-x-octagon-fill"}`} aria-hidden="true" />
      <span className="scan-result-title">{titleOf(result)}</span>
      {result.member && <span className="scan-result-name">{nameOf(result)}</span>}
      {!result.access && <span>{result.message}</span>}
      {result.access && result.expiryDate && <span>Membership ends {formatDate(result.expiryDate)}</span>}
      <span className="scan-result-hint">Tap to continue</span>
    </button>
  );
}

export default function Scanner() {
  const [result, setResult] = useState(null);
  const [recent, setRecent] = useState([]);
  const [occupancy, setOccupancy] = useState(null);
  const [showPeople, setShowPeople] = useState(false);
  const [typed, setTyped] = useState("");
  const [searchKey, setSearchKey] = useState(0);
  const [checkingIn, setCheckingIn] = useState(null);
  const [sound, setSound] = useState(() => localStorage.getItem("scannerSound") === "on");
  const searchRef = useRef(null);
  const busy = useRef(false);
  const ignored = useRef(null); // { pass, text, wholePass, until }

  const occupancyRequests = useRef(0);
  const loadOccupancy = useCallback(async () => {
    occupancyRequests.current += 1;
    try {
      const { data } = await api.get("/attendance/occupancy");
      setOccupancy(data.data);
    } catch {
      /* not critical */
    }
    occupancyRequests.current -= 1;
  }, []);

  useEffect(() => {
    loadOccupancy();
    const id = setInterval(() => {
      if (occupancyRequests.current === 0) loadOccupancy(); // else still waiting for the server
    }, 60_000);
    return () => clearInterval(id);
  }, [loadOccupancy]);

  const closeResult = useCallback(() => setResult(null), []);
  useEffect(() => {
    if (!result) return undefined;
    const id = setTimeout(closeResult, RESULT_MS);
    return () => clearTimeout(id);
  }, [result, closeResult]);

  const showResult = ({ data, message }) => {
    const outcome = { ...data, message, at: Date.now() };
    setResult(outcome);
    setRecent((list) => [outcome, ...list].slice(0, RECENT_LIMIT));
    if (sound) playResult(outcome.access);
    loadOccupancy();
    return outcome;
  };

  /** Sends a code to the server. Resolves to the outcome, or null on an error. */
  const check = async (text) => {
    busy.current = true;
    try {
      const { data } = await api.post("/attendance/scan", { qr: text });
      return showResult(data);
    } catch (e) {
      toast.error(getErrorMessage(e));
      return null;
    } finally {
      busy.current = false;
    }
  };

  const onCode = async (text) => {
    const now = Date.now();
    const pass = passOf(text);
    const skip = ignored.current;
    if (skip && now < skip.until && (skip.wholePass ? skip.pass === pass : skip.text === text)) {
      if (skip.extend) skip.until = now + GONE_MS; // still in view
      return;
    }
    if (busy.current || result) return;
    const outcome = await check(text);
    ignored.current = {
      pass,
      text,
      // After "expired code" the member shows a fresh code from the same pass.
      wholePass: Boolean(outcome) && outcome.result !== "not_found",
      extend: Boolean(outcome),
      until: Date.now() + (outcome ? GONE_MS : RETRY_MS),
    };
  };
  const camera = useQrCamera(REGION_ID, onCode);

  const startCamera = () => {
    if (sound) unlockSound();
    camera.start();
  };
  const toggleSound = () => {
    const next = !sound;
    setSound(next);
    localStorage.setItem("scannerSound", next ? "on" : "off");
    if (next) unlockSound();
  };

  const submitTyped = async (e) => {
    e.preventDefault();
    const text = typed.trim();
    if (!text || busy.current) return;
    setTyped("");
    await check(text);
  };

  const checkInByName = async (member) => {
    setCheckingIn(member._id);
    try {
      const { data } = await api.post("/attendance/check-in", { memberId: member._id });
      showResult(data);
      setSearchKey((k) => k + 1);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setCheckingIn(null);
    }
  };

  const running = camera.status === "on" || camera.status === "starting";

  return (
    <>
      <div className="d-flex justify-content-between align-items-center gap-2 mb-3">
        <h1 className="page-title mb-0">Scanner</h1>
        <button type="button" className="btn btn-outline-secondary" onClick={() => setShowPeople(true)} disabled={!occupancy}>
          <i className="bi bi-people me-2" aria-hidden="true" />
          {occupancy ? occupancy.count : "-"} in the gym
        </button>
      </div>

      <div className="desk-grid">
        <section className="card border-0 shadow-sm" aria-label="QR scanner">
          <div className="card-body">
            <div className={`scan-view ${running ? "running" : ""}`}>
              <div id={REGION_ID} />
              {!running && (
                <div className="scan-idle">
                  <i className={`bi ${camera.status === "failed" ? "bi-camera-video-off" : "bi-qr-code-scan"}`} aria-hidden="true" />
                  {camera.status === "failed" ? (
                    <p role="alert">
                      The camera can't be used. Allow camera access in your browser and try again, or check members in by
                      name.
                    </p>
                  ) : (
                    <p>The camera stays on between members.</p>
                  )}
                  <button type="button" className="btn btn-primary btn-lg" onClick={startCamera}>
                    <i className={`bi ${camera.status === "failed" ? "bi-arrow-clockwise" : "bi-camera-video"} me-2`} aria-hidden="true" />
                    {camera.status === "failed" ? "Try again" : "Start scanning"}
                  </button>
                </div>
              )}
            </div>
            <div className="d-flex flex-wrap gap-2 mt-3">
              <button
                type="button"
                className="btn btn-outline-secondary flex-fill d-lg-none"
                onClick={() => searchRef.current?.focus()}
              >
                <i className="bi bi-person-check me-2" aria-hidden="true" />
                Check in by name
              </button>
              <button type="button" className="btn btn-outline-secondary flex-fill" onClick={toggleSound} aria-pressed={sound}>
                <i className={`bi ${sound ? "bi-volume-up" : "bi-volume-mute"} me-2`} aria-hidden="true" />
                Sound {sound ? "on" : "off"}
              </button>
              {running && (
                <button type="button" className="btn btn-outline-secondary flex-fill" onClick={camera.stop}>
                  <i className="bi bi-stop-circle me-2" aria-hidden="true" />
                  Stop camera
                </button>
              )}
            </div>
            <details className="mt-3">
              <summary className="text-muted">Use a handheld scanner</summary>
              <form onSubmit={submitTyped} className="mt-2">
                <label className="form-label" htmlFor="typed-code">
                  Click here, then scan the member's code
                </label>
                <div className="d-flex gap-2">
                  <input
                    id="typed-code"
                    className="form-control"
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                    autoComplete="off"
                  />
                  <button className="btn btn-outline-secondary">
                    <i className="bi bi-check-lg me-2" aria-hidden="true" />
                    Check
                  </button>
                </div>
              </form>
            </details>
          </div>
        </section>

        <div className="d-grid gap-3">
          <section className="card border-0 shadow-sm">
            <div className="card-body">
              <h2 className="h4 mb-1">Check in by name</h2>
              <p className="text-muted">For members without their phone. Check their photo ID first.</p>
              <MemberSearch
                key={searchKey}
                inputRef={searchRef}
                action={(m) => (
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => checkInByName(m)}
                    disabled={checkingIn !== null}
                    aria-label={`Check in or out ${m.firstName} ${m.lastName}`}
                  >
                    <i className="bi bi-person-check me-1" aria-hidden="true" />
                    {checkingIn === m._id ? "Checking..." : "Check in / out"}
                  </button>
                )}
              />
            </div>
          </section>

          <section className="card border-0 shadow-sm">
            <div className="card-body">
              <h2 className="h4 mb-2">Latest here</h2>
              {recent.length === 0 ? (
                <p className="text-muted mb-0">Members you check in on this device show up here.</p>
              ) : (
                <ul className="row-list">
                  {recent.map((r) => (
                    <li key={r.at}>
                      <div>
                        <div className="fw-semibold">{nameOf(r) || "Unknown code"}</div>
                        <div className="small text-muted">{r.access ? titleOf(r) : r.message}</div>
                      </div>
                      <div className="text-end flex-shrink-0">
                        <span className={`badge bg-${r.access ? "success" : "danger"}`}>{r.access ? "Allowed" : "Denied"}</span>
                        <div className="small text-muted mt-1">{formatTime(r.at)}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Always present, so screen readers announce what appears in it. */}
      <div role="alert">{result && <ResultOverlay result={result} onClose={closeResult} />}</div>

      {showPeople && occupancy && (
        <Modal title={`In the gym now: ${occupancy.count}`} size="sm" onClose={() => setShowPeople(false)}>
          {occupancy.people.length === 0 ? (
            <p>Nobody is checked in right now.</p>
          ) : (
            <ul className="row-list mb-3">
              {occupancy.people.map((p) => (
                <li key={p.logId}>
                  <span className="fw-medium">{p.member ? nameOf(p) : "Deleted member"}</span>
                  <span className="text-muted text-end">
                    since {formatTime(p.since)}
                    {p.method === "manual" && ", by name"}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="small text-muted mb-0">
            Members who don't scan out are counted for up to {occupancy.presentHours} hours.
          </p>
        </Modal>
      )}
    </>
  );
}
