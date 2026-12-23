import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";
import { Html5Qrcode } from "html5-qrcode";
import api, { getErrorMessage } from "../../api/axios.js";
import { SCAN_RESULT, STATUS_BADGE } from "../../utils/constants.js";
import { formatDate } from "../../utils/format.js";

const timeOf = (d) => new Date(d).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

export default function Scanner() {
  const [result, setResult] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [paste, setPaste] = useState("");
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState([]);
  const [occupancy, setOccupancy] = useState(null);
  const [showPeople, setShowPeople] = useState(false);
  const scannerRef = useRef(null);
  const regionId = "qr-reader";

  const loadOccupancy = useCallback(async () => {
    try {
      const { data } = await api.get("/attendance/occupancy");
      setOccupancy(data.data);
    } catch {
      /* not critical */
    }
  }, []);

  useEffect(() => {
    loadOccupancy();
    const id = setInterval(loadOccupancy, 60_000);
    return () => clearInterval(id);
  }, [loadOccupancy]);

  const showOutcome = (data) => {
    setResult({ ...data.data, message: data.message });
    if (data.data.action === "duplicate") toast.info(data.message);
    else if (data.data.access) toast.success(data.message);
    else toast.warning(data.message);
    loadOccupancy();
  };

  const handleScan = async (text) => {
    try {
      const { data } = await api.post("/attendance/scan", { qr: text });
      showOutcome(data);
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  };

  const checkInByName = async (member) => {
    try {
      const { data } = await api.post("/attendance/check-in", { memberId: member._id });
      showOutcome(data);
      setQuery("");
      setMatches([]);
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  };

  // Debounced member search for "forgot phone" check-ins.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setMatches([]);
      return undefined;
    }
    const id = setTimeout(async () => {
      try {
        const { data } = await api.get(`/front-desk/members?q=${encodeURIComponent(q)}`);
        setMatches(data.data);
      } catch (e) {
        toast.error(getErrorMessage(e));
      }
    }, 300);
    return () => clearTimeout(id);
  }, [query]);

  const stopCamera = async () => {
    try {
      if (scannerRef.current) {
        await scannerRef.current.stop();
        scannerRef.current.clear();
        scannerRef.current = null;
      }
    } catch {
      /* ignore */
    }
    setScanning(false);
  };

  const startCamera = async () => {
    setScanning(true);
    const html5 = new Html5Qrcode(regionId);
    scannerRef.current = html5;
    try {
      await html5.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: 250 },
        async (decodedText) => {
          await stopCamera();
          await handleScan(decodedText);
        },
        () => {}
      );
    } catch {
      toast.error("Unable to access camera. Check the member in by name instead.");
      setScanning(false);
    }
  };

  useEffect(() => () => {
    stopCamera();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submitPaste = async (e) => {
    e.preventDefault();
    if (!paste.trim()) return;
    await handleScan(paste.trim());
    setPaste("");
  };

  const meta = result ? SCAN_RESULT[result.result] : null;

  return (
    <div>
      <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3">
        <h1 className="page-title mb-0">Gym Entry Scanner</h1>
        {occupancy && (
          <button className="btn btn-outline-secondary btn-sm" onClick={() => setShowPeople((v) => !v)}>
            <i className="bi bi-people-fill me-1" />
            In the gym now: <strong>{occupancy.count}</strong>
            <i className={`bi ms-1 ${showPeople ? "bi-chevron-up" : "bi-chevron-down"}`} />
          </button>
        )}
      </div>

      {showPeople && occupancy && (
        <div className="card border-0 shadow-sm mb-3">
          <div className="card-body py-2">
            {occupancy.people.length === 0 ? (
              <span className="text-muted small">Nobody is checked in right now.</span>
            ) : (
              <div className="d-flex flex-wrap gap-2">
                {occupancy.people.map((p) => (
                  <span key={p.logId} className="badge bg-light text-dark border fw-normal">
                    {p.member?.firstName} {p.member?.lastName} · since {timeOf(p.since)}
                    {p.method === "manual" && <i className="bi bi-person-check ms-1" title="Checked in by name" />}
                  </span>
                ))}
              </div>
            )}
            <div className="small text-muted mt-1">
              Members who don't scan out are counted for up to {occupancy.presentHours} hours.
            </div>
          </div>
        </div>
      )}

      <div className="row g-4">
        <div className="col-lg-6">
          <div className="card border-0 shadow-sm mb-4">
            <div className="card-header bg-transparent fw-semibold">Scan QR Code</div>
            <div className="card-body">
              <div id={regionId} style={{ width: "100%", minHeight: scanning ? 280 : 0 }} />
              <div className="d-flex gap-2 mt-2">
                {!scanning ? (
                  <button className="btn btn-primary" onClick={startCamera}>
                    <i className="bi bi-camera-video me-1" /> Start Camera
                  </button>
                ) : (
                  <button className="btn btn-outline-danger" onClick={stopCamera}>
                    <i className="bi bi-stop-circle me-1" /> Stop
                  </button>
                )}
              </div>
              <details className="mt-3">
                <summary className="small text-muted">Paste a code (for USB/handheld scanners or testing)</summary>
                <form onSubmit={submitPaste} className="d-flex gap-2 mt-2">
                  <input className="form-control form-control-sm" value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="G2:GYM-...:...:..." />
                  <button className="btn btn-outline-secondary btn-sm">Check</button>
                </form>
              </details>
            </div>
          </div>

          <div className="card border-0 shadow-sm">
            <div className="card-header bg-transparent fw-semibold">Forgot their phone? Check in by name</div>
            <div className="card-body">
              <input className="form-control" placeholder="Search name, email or phone" value={query} onChange={(e) => setQuery(e.target.value)} />
              <div className="list-group mt-2">
                {matches.map((m) => (
                  <div key={m._id} className="list-group-item d-flex justify-content-between align-items-center">
                    <div>
                      <div className="fw-semibold">
                        {m.firstName} {m.lastName}
                      </div>
                      <div className="small text-muted">
                        {m.email}
                        {m.contactNumber ? ` · ${m.contactNumber}` : ""}
                      </div>
                      {m.membership ? (
                        <span className={`badge bg-${STATUS_BADGE[m.membership.status] || "secondary"}`}>
                          {m.membership.status} until {formatDate(m.membership.endDate)}
                        </span>
                      ) : (
                        <span className="badge bg-light text-dark">no current membership</span>
                      )}
                    </div>
                    <button className="btn btn-sm btn-primary" onClick={() => checkInByName(m)}>
                      Check in / out
                    </button>
                  </div>
                ))}
                {query.trim().length >= 2 && matches.length === 0 && (
                  <div className="small text-muted p-2">No members found.</div>
                )}
              </div>
              <p className="small text-muted mt-2 mb-0">Check their photo ID. Manual check-ins are marked in the attendance log.</p>
            </div>
          </div>
        </div>

        <div className="col-lg-6">
          <div className="card border-0 shadow-sm h-100">
            <div className="card-header bg-transparent fw-semibold">Result</div>
            <div className="card-body d-flex flex-column align-items-center justify-content-center text-center">
              {!result && <p className="text-muted my-5">Scan a QR code or check a member in by name.</p>}
              {result && meta && (
                <>
                  <i className={`bi ${meta.icon} text-${meta.color}`} style={{ fontSize: "3.5rem" }} />
                  <h4 className={`text-${meta.color} mt-2`}>{meta.label}</h4>
                  {result.member && (
                    <h5 className="mb-1">
                      {result.member.firstName} {result.member.lastName}
                    </h5>
                  )}
                  {result.access && result.action && (
                    <span className={`badge text-uppercase ${result.action === "duplicate" ? "bg-info text-dark" : "bg-success"}`}>
                      {result.action === "duplicate" ? "Already scanned" : result.action}
                    </span>
                  )}
                  {!result.access && result.message && <p className="small mt-2 mb-0">{result.message}</p>}
                  {result.expiryDate && (
                    <p className="text-muted small mt-2 mb-0">Expires: {formatDate(result.expiryDate)}</p>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
