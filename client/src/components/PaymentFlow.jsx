import { useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";
import api, { getErrorMessage } from "../api/axios.js";
import { PAYMENT_ACCOUNTS } from "../config.js";
import { METHOD_LABEL, PAYMENT_METHODS } from "../utils/constants.js";
import { formatDate, peso, plural } from "../utils/format.js";
import { discountFor } from "../utils/promos.js";
import Modal from "./Modal.jsx";

const STEPS = ["review", "pay", "proof"];
const NEXT_ICON = { review: "bi-arrow-right", pay: "bi-check-lg", proof: "bi-send", done: "bi-check-lg" };
const TITLES = {
  review: "Review your plan",
  pay: "Send your payment",
  proof: "Upload your proof",
  done: "Waiting for approval",
};
// Same limits as the server.
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function CopyButton({ text, label }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return undefined;
    const id = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(id);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      toast.error("Couldn't copy it. Press and hold the text to copy it instead.");
    }
  };
  return (
    <button type="button" className="btn btn-outline-secondary btn-sm" onClick={copy} aria-label={`Copy ${label}`}>
      <i className={`bi ${copied ? "bi-check-lg" : "bi-copy"} me-1`} aria-hidden="true" />
      <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
    </button>
  );
}

function PriceSummary({ name, days, basePrice, discount, promoName, total }) {
  return (
    <dl className="summary mb-0">
      <div>
        <dt>
          {name}
          {days ? <span className="text-muted fw-normal"> · {plural(days, "day")}</span> : null}
        </dt>
        <dd>{peso(basePrice)}</dd>
      </div>
      {discount > 0 && (
        <div>
          <dt className="fw-normal">{promoName || "Discount"}</dt>
          <dd>−{peso(discount)}</dd>
        </div>
      )}
      <div className="summary-total">
        <dt>Total to pay</dt>
        <dd>{peso(total)}</dd>
      </div>
    </dl>
  );
}

/**
 * Buying a plan, step by step: review → send the payment → upload the proof →
 * waiting for approval. Give it a `plan` (with its `promo`) to start a new
 * subscription, or an unpaid `subscription` to continue one.
 */
export default function PaymentFlow({ plan, promo, coverageEnd, subscription: unpaid, onClose, onChanged }) {
  const [subscription, setSubscription] = useState(unpaid || null);
  const [step, setStep] = useState(unpaid ? "pay" : "review");
  const [method, setMethod] = useState(PAYMENT_ACCOUNTS[0]?.method || "gcash");
  const [reference, setReference] = useState("");
  const [proof, setProof] = useState(null);
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const stepRef = useRef(null);
  const shownStep = useRef(step);

  // Move screen readers and the scroll position to the new step.
  useEffect(() => {
    if (step === shownStep.current) return;
    shownStep.current = step;
    stepRef.current?.focus();
  }, [step]);

  useEffect(() => {
    if (!proof) {
      setPreview("");
      return undefined;
    }
    const url = URL.createObjectURL(proof);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [proof]);

  const chooseProof = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type)) return setError("Choose a PNG, JPG, WebP or GIF image.");
    if (file.size > MAX_IMAGE_BYTES) return setError("That image is over 5 MB. Choose a smaller one.");
    setError("");
    setProof(file);
  };

  const startSubscription = async () => {
    const { data } = await api.post("/subscriptions", { planId: plan._id });
    setSubscription(data.data);
    setStep("pay");
  };

  const sendProof = async () => {
    const fd = new FormData();
    fd.append("subscriptionId", subscription._id);
    fd.append("amount", subscription.finalPrice);
    fd.append("method", method);
    fd.append("referenceNumber", reference.trim());
    fd.append("proof", proof);
    await api.post("/payments", fd);
    setStep("done");
  };

  const next = async (e) => {
    e.preventDefault();
    if (step === "done") return onClose();
    if (step === "pay") return setStep("proof");
    if (step === "proof" && !proof) return setError("Add a photo or screenshot of your payment.");
    setBusy(true);
    setError("");
    try {
      await (step === "review" ? startSubscription() : sendProof());
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
      onChanged(); // the page behind shows the new state, also after a conflict
    }
  };

  const back = () => {
    setError("");
    setStep("pay");
  };

  const accounts = PAYMENT_ACCOUNTS.filter((a) => a.method === method);
  const discount = plan ? discountFor(plan, promo) : 0;
  const number = STEPS.indexOf(step) + 1;
  const nextLabel = {
    review: busy ? "Starting..." : "Continue to payment",
    pay: "I've sent the payment",
    proof: busy ? "Submitting..." : "Submit for approval",
    done: "Done",
  }[step];

  return (
    <Modal
      title={TITLES[step]}
      size="flow"
      closeOnBackdrop={false}
      onClose={onClose}
      onSubmit={next}
      footer={
        <>
          {step === "proof" && (
            <button type="button" className="btn btn-outline-secondary" onClick={back} disabled={busy}>
              <i className="bi bi-arrow-left me-2" aria-hidden="true" />
              Back
            </button>
          )}
          <button className="btn btn-primary flex-grow-1" disabled={busy}>
            <i className={`bi ${NEXT_ICON[step]} me-2`} aria-hidden="true" />
            {nextLabel}
          </button>
        </>
      }
    >
      <div ref={stepRef} tabIndex={-1} className="flow-step">
        {number > 0 && (
          <div className="mb-3">
            <div className="flow-progress" aria-hidden="true">
              {STEPS.map((s, i) => (
                <span key={s} className={i < number ? "done" : ""} />
              ))}
            </div>
            <div className="small text-muted mt-2">
              Step {number} of {STEPS.length}
            </div>
          </div>
        )}

        {step === "review" && (
          <>
            <PriceSummary
              name={plan.name}
              days={plan.durationDays}
              basePrice={plan.price}
              discount={discount}
              promoName={promo?.promoName}
              total={plan.price - discount}
            />
            <p className="text-muted mt-3 mb-0">
              {coverageEnd
                ? `You're covered until ${formatDate(coverageEnd)}. This plan starts right after, so you won't lose any days.`
                : "Your membership starts as soon as the gym approves your payment."}
            </p>
          </>
        )}

        {step === "pay" && (
          <>
            <div className="mb-3">
              <label className="form-label" htmlFor="pay-method">
                How are you paying?
              </label>
              <select id="pay-method" className="form-select" value={method} onChange={(e) => setMethod(e.target.value)}>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {METHOD_LABEL[m]}
                  </option>
                ))}
              </select>
            </div>
            <div className="pay-box">
              <div className="small text-muted">Send exactly</div>
              <div className="d-flex align-items-center justify-content-between gap-2">
                <span className="pay-amount">{peso(subscription.finalPrice)}</span>
                <CopyButton text={String(subscription.finalPrice)} label="amount" />
              </div>
              {accounts.map((a) => (
                <div key={a.number} className="d-flex align-items-center justify-content-between gap-2 mt-3">
                  <div>
                    <div className="small text-muted">
                      {METHOD_LABEL[a.method]} · {a.name}
                    </div>
                    <div className="fs-5 fw-semibold">{a.number}</div>
                  </div>
                  <CopyButton text={a.number.replace(/\s/g, "")} label={`${METHOD_LABEL[a.method]} number`} />
                </div>
              ))}
              {accounts.length === 0 && (
                <p className="mt-3 mb-0">
                  <i className="bi bi-info-circle me-2" aria-hidden="true" />
                  Ask the front desk for payment details.
                </p>
              )}
            </div>
            <p className="text-muted mt-3 mb-0">
              Take a screenshot or photo of your receipt. You'll upload it next. You can also close this and come back
              later.
            </p>
          </>
        )}

        {step === "proof" && (
          <>
            <input
              id="pay-proof"
              type="file"
              accept={IMAGE_TYPES.join(",")}
              className="visually-hidden proof-input"
              onChange={chooseProof}
              aria-describedby="pay-proof-help"
            />
            <label htmlFor="pay-proof" className="proof-drop">
              {preview ? (
                <>
                  <img src={preview} alt="Your proof of payment" />
                  <span className="fw-semibold">Choose a different image</span>
                </>
              ) : (
                <>
                  <i className="bi bi-cloud-arrow-up fs-1" aria-hidden="true" />
                  <span className="fw-semibold">Choose a screenshot or photo</span>
                </>
              )}
              <span className="small text-muted" id="pay-proof-help">
                PNG, JPG, WebP or GIF, up to 5 MB
              </span>
            </label>
            <div className="mt-3">
              <label className="form-label" htmlFor="pay-reference">
                Reference number (optional)
              </label>
              <input
                id="pay-reference"
                className="form-control"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                autoComplete="off"
              />
              <div className="form-text">It helps the gym find your payment faster.</div>
            </div>
          </>
        )}

        {step === "done" && (
          <div className="text-center py-3">
            <i className="bi bi-hourglass-split empty-icon" aria-hidden="true" />
            <p className="mt-3 mb-1 fw-semibold">
              We got your proof of payment for {subscription.plan?.name || plan?.name} ({peso(subscription.finalPrice)}).
            </p>
            <p className="text-muted mb-0">
              The gym will check it. You'll get a notification when it's approved and your membership is active.
            </p>
          </div>
        )}

        {error && (
          <div className="alert alert-danger mt-3 mb-0" role="alert">
            {error}
          </div>
        )}
      </div>
    </Modal>
  );
}
