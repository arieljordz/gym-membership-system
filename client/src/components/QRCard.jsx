import { useEffect, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { formatDate, daysLeft } from "../utils/format.js";

const WINDOW_SECONDS = 30;
// Ignore a server clock offset bigger than this: it most likely comes from a
// cached (offline) response, not from the phone's clock being wrong.
const MAX_TRUSTED_OFFSET_MS = 5 * 60 * 1000;

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

// Live code: G2:<pass code>:<30-second window>:<HMAC prefix>, recomputed locally
// every window, so it works offline and screenshots stop working within a minute.
function useLiveCode(qrPass, serverTime) {
  const [state, setState] = useState({ text: "", secondsLeft: WINDOW_SECONDS, supported: true });

  useEffect(() => {
    if (!qrPass?.secret || !qrPass?.code) return undefined;
    if (!window.crypto?.subtle) {
      setState((s) => ({ ...s, supported: false }));
      return undefined;
    }
    let offset = serverTime ? Date.parse(serverTime) - Date.now() : 0;
    if (!Number.isFinite(offset) || Math.abs(offset) > MAX_TRUSTED_OFFSET_MS) offset = 0;

    let cancelled = false;
    let lastWindow = null;
    let keyPromise = window.crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(qrPass.secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );

    const tick = async () => {
      const nowSec = (Date.now() + offset) / 1000;
      const w = Math.floor(nowSec / WINDOW_SECONDS);
      const secondsLeft = Math.ceil(WINDOW_SECONDS - (nowSec % WINDOW_SECONDS));
      if (w !== lastWindow) {
        lastWindow = w;
        const key = await keyPromise;
        const sig = await window.crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${qrPass.code}:${w}`));
        if (!cancelled) setState({ text: `G2:${qrPass.code}:${w}:${hex(sig).slice(0, 20)}`, secondsLeft, supported: true });
      } else if (!cancelled) {
        setState((s) => ({ ...s, secondsLeft }));
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => {
      cancelled = true;
      keyPromise = null;
      clearInterval(id);
    };
  }, [qrPass?.secret, qrPass?.code, serverTime]);

  return state;
}

export default function QRCard({ qrPass, subscription, user, serverTime }) {
  const live = useLiveCode(qrPass, serverTime);
  const fixed = qrPass?.payload ? JSON.stringify(qrPass.payload) : "";
  const value = live.text || fixed;
  const frozen = subscription?.status === "frozen";
  const progress = live.secondsLeft / WINDOW_SECONDS;

  return (
    <div className="card shadow-sm border-0">
      <div className="card-body text-center">
        <h5 className="card-title mb-1">Digital Membership Pass</h5>
        <p className="text-muted small mb-3">
          {live.text ? "Live code: show this screen at the entrance" : "Present this QR code at the gym entrance"}
        </p>
        <div className="qr-frame mx-auto mb-2" style={{ opacity: frozen ? 0.35 : 1 }}>
          {value ? (
            <QRCodeCanvas value={value} size={220} level="M" marginSize={2} />
          ) : qrPass?.qrImage ? (
            <img src={qrPass.qrImage} alt="Membership QR" width={220} />
          ) : (
            <div className="text-muted small p-5">QR code unavailable</div>
          )}
        </div>
        {live.text && (
          <div className="d-flex align-items-center justify-content-center gap-2 small text-muted mb-2">
            <svg width="18" height="18" viewBox="0 0 36 36" aria-hidden="true">
              <circle cx="18" cy="18" r="15" fill="none" stroke="#e9ecef" strokeWidth="4" />
              <circle
                cx="18"
                cy="18"
                r="15"
                fill="none"
                stroke="#ffc107"
                strokeWidth="4"
                strokeDasharray={`${progress * 94.2} 94.2`}
                transform="rotate(-90 18 18)"
              />
            </svg>
            Refreshes in {live.secondsLeft}s · screenshots won't work
          </div>
        )}
        {!live.supported && !fixed && (
          <div className="alert alert-warning small py-2">
            Your browser can't generate the live code here. Open the app over https, or ask the front desk to check you
            in by name.
          </div>
        )}
        <h6 className="mb-0">
          {user?.firstName} {user?.lastName}
        </h6>
        <div className="text-muted small">{subscription?.plan?.name}</div>
        <div className="mt-2">
          {frozen ? (
            <span className="badge bg-info text-dark">Frozen</span>
          ) : (
            <span className="badge bg-success">Active</span>
          )}
          <span className="badge bg-secondary ms-1">Expires {formatDate(subscription?.endDate)}</span>
        </div>
        <div className="mt-1 small text-muted">{daysLeft(subscription?.endDate)} day(s) remaining</div>
      </div>
    </div>
  );
}
