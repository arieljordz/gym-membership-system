import { useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";
import api, { getErrorMessage } from "../../api/axios.js";
import { LoadError } from "../../components/EmptyState.jsx";
import Loader from "../../components/Loader.jsx";
import MemberSearch, { MembershipBadge } from "../../components/MemberSearch.jsx";
import useLoad from "../../hooks/useLoad.js";
import { METHOD_LABEL } from "../../utils/constants.js";
import { downloadFile } from "../../utils/download.js";
import { peso, formatDate, plural } from "../../utils/format.js";
import { bestPromo, discountFor, promoByCode } from "../../utils/promos.js";

// Cash first: it's what the front desk takes most.
const METHODS = ["cash", "gcash", "paymaya", "bank_transfer", "other"];
const emptyNewMember = { firstName: "", lastName: "", email: "", contactNumber: "" };
const emptySale = { planId: "", method: "cash", referenceNumber: "", promoCode: "" };

const loadOffers = async () => {
  const [plans, promos] = await Promise.all([api.get("/plans"), api.get("/promos/active")]);
  return { plans: plans.data.data, promos: promos.data.data };
};

function NewMemberForm({ onRegistered }) {
  const [form, setForm] = useState(emptyNewMember);
  const [busy, setBusy] = useState(false);
  const field = (name) => ({
    id: `new-${name}`,
    className: "form-control",
    value: form[name],
    onChange: (e) => setForm({ ...form, [name]: e.target.value }),
    autoComplete: "off",
  });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { data } = await api.post("/front-desk/members", form);
      toast.success(data.message);
      onRegistered({ ...data.data.user, membership: null });
    } catch (err) {
      toast.error(getErrorMessage(err));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="row g-3">
      <div className="col-sm-6">
        <label className="form-label" htmlFor="new-firstName">
          First name
        </label>
        <input {...field("firstName")} required autoFocus />
      </div>
      <div className="col-sm-6">
        <label className="form-label" htmlFor="new-lastName">
          Last name
        </label>
        <input {...field("lastName")} required />
      </div>
      <div className="col-12">
        <label className="form-label" htmlFor="new-email">
          Email
        </label>
        <input {...field("email")} type="email" placeholder="name@example.com" required aria-describedby="new-email-help" />
        <div className="form-text" id="new-email-help">
          We'll email them a link to set their own password.
        </div>
      </div>
      <div className="col-12">
        <label className="form-label" htmlFor="new-contactNumber">
          Contact number (optional)
        </label>
        <input {...field("contactNumber")} type="tel" />
      </div>
      <div className="col-12">
        <button className="btn btn-primary w-100" disabled={busy}>
          <i className="bi bi-person-plus me-2" aria-hidden="true" />
          {busy ? "Registering..." : "Register member"}
        </button>
      </div>
    </form>
  );
}

function MemberStep({ member, onChange }) {
  const [adding, setAdding] = useState(false);

  if (member) {
    const m = member.membership;
    return (
      <>
        <div className="d-flex justify-content-between align-items-start gap-2">
          <h2 className="h4 mb-2">1. Member</h2>
          <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => onChange(null)}>
            <i className="bi bi-arrow-left-right me-1" aria-hidden="true" />
            Change
          </button>
        </div>
        <div className="fw-semibold fs-5">
          {member.firstName} {member.lastName}
        </div>
        <div className="text-muted text-break">{member.email}</div>
        {member.contactNumber && <div className="text-muted">{member.contactNumber}</div>}
        <div className="mt-2">
          <MembershipBadge member={member} />
        </div>
        {m && (
          <p className="text-muted mt-2 mb-0">
            Now on {m.plan}. A new plan starts after {formatDate(m.coverageEnd)}.
          </p>
        )}
      </>
    );
  }

  return (
    <>
      <h2 className="h4 mb-3">1. Member</h2>
      <div className="segmented mb-3" role="group" aria-label="Member type">
        <button type="button" aria-pressed={!adding} onClick={() => setAdding(false)}>
          <i className="bi bi-search me-2" aria-hidden="true" />
          Find member
        </button>
        <button type="button" aria-pressed={adding} onClick={() => setAdding(true)}>
          <i className="bi bi-person-plus me-2" aria-hidden="true" />
          New member
        </button>
      </div>
      {adding ? (
        <NewMemberForm onRegistered={onChange} />
      ) : (
        <MemberSearch
          action={(m) => (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => onChange(m)}
              disabled={m.status === "disabled"}
              aria-label={`Select ${m.firstName} ${m.lastName}`}
            >
              <i className="bi bi-check-lg me-1" aria-hidden="true" />
              Select
            </button>
          )}
        />
      )}
    </>
  );
}

function SaleDone({ sale, onNew }) {
  const { subscription, payment, member } = sale;
  const titleRef = useRef(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    titleRef.current?.focus();
    window.scrollTo(0, 0);
  }, []);

  const receipt = async () => {
    setBusy(true);
    try {
      await downloadFile(`/payments/${payment._id}/receipt`, `receipt-${payment.receiptNumber}.pdf`);
    } catch (e) {
      toast.error(getErrorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card border-0 shadow-sm sale-done">
      <div className="card-body p-4">
        <i className="bi bi-check-circle-fill text-success-emphasis fs-1" aria-hidden="true" />
        <h2 className="h3 mt-2" ref={titleRef} tabIndex={-1}>
          Payment recorded
        </h2>
        <dl className="summary mb-3">
          <div>
            <dt>Member</dt>
            <dd>
              {member.firstName} {member.lastName}
            </dd>
          </div>
          <div>
            <dt>Paid</dt>
            <dd>
              {peso(payment.amount)}, {METHOD_LABEL[payment.method]}
            </dd>
          </div>
          <div>
            <dt>Receipt</dt>
            <dd>{payment.receiptNumber}</dd>
          </div>
          <div>
            <dt>{subscription.plan?.name}</dt>
            <dd>
              {formatDate(subscription.startDate)} to {formatDate(subscription.endDate)}
            </dd>
          </div>
        </dl>
        <p className="text-muted">
          Their QR pass is in their app. If they don't have their phone, check them in by name on the Scanner page.
        </p>
        <div className="d-flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary flex-fill" onClick={onNew}>
            <i className="bi bi-plus-lg me-2" aria-hidden="true" />
            New sale
          </button>
          <button type="button" className="btn btn-outline-secondary flex-fill" onClick={receipt} disabled={busy}>
            <i className="bi bi-download me-2" aria-hidden="true" />
            Receipt (PDF)
          </button>
        </div>
      </div>
    </div>
  );
}

// Front desk: find (or register) a member, take payment in person, and activate
// their membership immediately, with a printable receipt.
export default function FrontDesk() {
  const { data: offers, loading, reload } = useLoad(loadOffers);
  const [member, setMember] = useState(null);
  const [sale, setSale] = useState(emptySale);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);

  if (!offers) return loading ? <Loader /> : <LoadError what="the plans" onRetry={reload} />;
  const { plans, promos } = offers;

  const plan = plans.find((p) => p._id === sale.planId);
  const code = sale.promoCode.trim();
  const promo = plan && (code ? promoByCode(promos, plan._id, code) : bestPromo(promos, plan._id));
  const badCode = Boolean(plan && code && !promo);
  const discount = plan ? discountFor(plan, promo) : 0;

  const reset = () => {
    setMember(null);
    setSale(emptySale);
    setDone(null);
    reload(); // prices or promos may have changed since
  };

  const recordSale = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { data } = await api.post("/front-desk/sales", {
        memberId: member._id,
        planId: sale.planId,
        method: sale.method,
        referenceNumber: (sale.method !== "cash" && sale.referenceNumber.trim()) || undefined,
        promoCode: code || undefined,
      });
      setDone(data.data);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h1 className="page-title mb-3">Front Desk</h1>
      {done ? (
        <SaleDone sale={done} onNew={reset} />
      ) : (
        <div className="desk-grid">
          <section className="card border-0 shadow-sm">
            <div className="card-body">
              <MemberStep member={member} onChange={setMember} />
            </div>
          </section>

          <form onSubmit={recordSale} className="card border-0 shadow-sm">
            <div className="card-body">
              <h2 className="h4 mb-3">2. Plan and payment</h2>
              <fieldset className="mb-4" disabled={busy}>
                <legend className="form-label">Plan</legend>
                <div className="d-grid gap-2">
                  {plans.map((p) => {
                    const off = discountFor(p, bestPromo(promos, p._id));
                    return (
                      <label key={p._id} className="choice">
                        <input
                          type="radio"
                          name="plan"
                          className="form-check-input"
                          value={p._id}
                          checked={sale.planId === p._id}
                          onChange={() => setSale({ ...sale, planId: p._id })}
                          required
                        />
                        <span className="flex-grow-1">
                          <span className="fw-semibold d-block">{p.name}</span>
                          <span className="small text-muted">{plural(p.durationDays, "day")}</span>
                        </span>
                        <span className="text-end">
                          <span className="fw-semibold d-block">{peso(p.price - off)}</span>
                          {off > 0 && <s className="small text-muted">{peso(p.price)}</s>}
                        </span>
                      </label>
                    );
                  })}
                  {plans.length === 0 && <p className="text-muted mb-0">No active plans. An admin can add one.</p>}
                </div>
              </fieldset>

              <fieldset className="mb-3" disabled={busy}>
                <legend className="form-label">Paid with</legend>
                <div className="chips">
                  {METHODS.map((m) => (
                    <label key={m} className="chip">
                      <input
                        type="radio"
                        name="method"
                        className="visually-hidden"
                        checked={sale.method === m}
                        onChange={() => setSale({ ...sale, method: m })}
                      />
                      <span>{METHOD_LABEL[m]}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="row g-3 mb-3">
                {sale.method !== "cash" && (
                  <div className="col-sm-6">
                    <label className="form-label" htmlFor="sale-reference">
                      Reference number (optional)
                    </label>
                    <input
                      id="sale-reference"
                      className="form-control"
                      value={sale.referenceNumber}
                      onChange={(e) => setSale({ ...sale, referenceNumber: e.target.value })}
                      maxLength={100}
                      autoComplete="off"
                    />
                  </div>
                )}
                <div className="col-sm-6">
                  <label className="form-label" htmlFor="sale-promo">
                    Promo code (optional)
                  </label>
                  <input
                    id="sale-promo"
                    className={`form-control ${badCode ? "is-invalid" : ""}`}
                    value={sale.promoCode}
                    onChange={(e) => setSale({ ...sale, promoCode: e.target.value })}
                    aria-describedby="sale-promo-help"
                    aria-invalid={badCode}
                    autoComplete="off"
                  />
                  <div className={badCode ? "invalid-feedback" : "form-text"} id="sale-promo-help">
                    {badCode ? "This code isn't valid for this plan." : "Leave blank to use the best promo."}
                  </div>
                </div>
              </div>

              {plan && !badCode && (
                <div className="pay-box mb-3" aria-live="polite">
                  <div className="small text-muted">Collect</div>
                  <div className="pay-amount">{peso(plan.price - discount)}</div>
                  {promo && (
                    <div className="small text-muted">
                      {peso(plan.price)} less {promo.discountPercentage}% ({promo.promoName})
                    </div>
                  )}
                </div>
              )}

              <button className="btn btn-primary btn-lg w-100" disabled={!member || !plan || badCode || busy}>
                <i className="bi bi-cash-coin me-2" aria-hidden="true" />
                {busy ? "Recording..." : "Record payment and activate"}
              </button>
              {(!member || !plan) && (
                <p className="text-muted small mt-2 mb-0">
                  {!member ? "Find or register the member first." : "Choose a plan to continue."}
                </p>
              )}
            </div>
          </form>
        </div>
      )}
    </>
  );
}
