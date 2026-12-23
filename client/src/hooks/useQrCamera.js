import { useCallback, useEffect, useRef, useState } from "react";
import { Html5Qrcode } from "html5-qrcode";

/**
 * Keeps the camera on and calls `onCode(text)` for every code it reads, many
 * times a second while one is in view. Put an element with id `regionId` on
 * the page for the video. status: "off" | "starting" | "on" | "failed".
 */
export default function useQrCamera(regionId, onCode) {
  const [status, setStatus] = useState("off");
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;
  const session = useRef(null); // { scanner, started: Promise<boolean> }

  const stop = useCallback(async () => {
    const current = session.current;
    session.current = null;
    setStatus("off");
    if (!current) return;
    // The library can't stop a camera that is still starting.
    if (await current.started) {
      try {
        await current.scanner.stop();
        current.scanner.clear();
      } catch {
        /* already stopped */
      }
    }
  }, []);

  const start = useCallback(async () => {
    if (session.current) return;
    setStatus("starting");
    const scanner = new Html5Qrcode(regionId);
    const started = scanner
      .start(
        { facingMode: "environment" },
        {
          fps: 10,
          qrbox: (width, height) => {
            const side = Math.max(50, Math.floor(Math.min(width, height) * 0.75));
            return { width: side, height: side };
          },
        },
        (text) => onCodeRef.current(text),
        () => {}
      )
      .then(
        () => true,
        () => false
      );
    const mine = { scanner, started };
    session.current = mine;
    const ok = await started;
    if (session.current !== mine) return; // stopped meanwhile
    if (!ok) session.current = null;
    setStatus(ok ? "on" : "failed");
  }, [regionId]);

  useEffect(
    () => () => {
      stop();
    },
    [stop]
  );

  // Keep the screen awake while scanning, where the browser supports it. The
  // lock is lost whenever the page is hidden, so ask again when it's back.
  useEffect(() => {
    if (status !== "on" || !navigator.wakeLock) return undefined;
    let lock = null;
    let done = false;
    const request = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const l = await navigator.wakeLock.request("screen");
        if (done) l.release();
        else lock = l;
      } catch {
        /* low battery or not allowed: the screen may dim */
      }
    };
    request();
    document.addEventListener("visibilitychange", request);
    return () => {
      done = true;
      document.removeEventListener("visibilitychange", request);
      lock?.release().catch(() => {});
    };
  }, [status]);

  return { status, start, stop };
}
