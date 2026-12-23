import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { formatDate } from "../utils/format.js";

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

// The pass members show at the entrance. Fills the screen on phones; the code
// stays black on white in both themes so scanners can read it.
export default function QRCard({ qrPass, subscription, user, serverTime }) {
  const live = useLiveCode(qrPass, serverTime);
  const fixed = qrPass?.payload ? JSON.stringify(qrPass.payload) : "";
  const value = live.text || fixed;
  const frozen = subscription?.status === "frozen";
  const progress = live.secondsLeft / WINDOW_SECONDS;

  return (
    <section className="pass" aria-label="Membership pass">
      <div className="pass-head">
        <div>
          <div className="pass-name">
            {user?.firstName} {user?.lastName}
          </div>
          <div>{subscription?.plan?.name}</div>
        </div>
        <span className={`pass-status ${frozen ? "frozen" : ""}`}>{frozen ? "Frozen" : "Active"}</span>
      </div>

      <div className={`pass-code ${frozen ? "frozen" : ""}`}>
        {value ? (
          <QRCodeSVG value={value} level="M" marginSize={2} title="Membership QR code" />
        ) : qrPass?.qrImage ? (
          <img src={qrPass.qrImage} alt="Membership QR code" />
        ) : (
          <p className="pass-missing">
            {live.supported
              ? "Your code isn't available right now. Ask the front desk to check you in by name."
              : "Your browser can't create the live code here. Open the app over https, or ask the front desk to check you in by name."}
          </p>
        )}
      </div>

      <div className="pass-foot">
        {live.text && (
          <div className="pass-timer">
            <svg width="18" height="18" viewBox="0 0 36 36" aria-hidden="true">
              <circle cx="18" cy="18" r="15" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="5" />
              <circle
                cx="18"
                cy="18"
                r="15"
                fill="none"
                stroke="var(--fz-brand)"
                strokeWidth="5"
                strokeDasharray={`${progress * 94.2} 94.2`}
                transform="rotate(-90 18 18)"
              />
            </svg>
            New code in {live.secondsLeft}s
          </div>
        )}
        {live.text && <div>Screenshots won't work</div>}
        <div>
          Valid until <strong>{formatDate(subscription?.endDate)}</strong>
        </div>
      </div>
    </section>
  );
}
