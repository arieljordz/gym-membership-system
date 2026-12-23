import { useEffect, useState } from "react";
import { toast } from "react-toastify";
import api, { getErrorMessage } from "../../api/axios.js";
import { downloadFile } from "../../utils/download.js";
import { peso, formatDate, titleCase } from "../../utils/format.js";
import { PAYMENT_METHODS, STATUS_BADGE } from "../../utils/constants.js";

const emptyNewMember = { firstName: "", lastName: "", email: "", contactNumber: "" };
const emptySale = { planId: "", method: "cash", referenceNumber: "", promoCode: "" };

// Front desk: find (or register) a member, take payment in person, and activate
// their membership immediately, with a printable receipt.
export default function FrontDesk() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [member, setMember] = useState(null);
  const [showNew, setShowNew] = useState(false);
  const [newMember, setNewMember] = useState(emptyNewMember);
  const [plans, setPlans] = useState([]);
  const [sale, setSale] = useState(emptySale);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);

  const [promos, setPromos] = useState([]);

  useEffect(() => {
    api.get("/plans").then(({ data }) => setPlans(data.data)).catch(() => {});
    api.get("/promos/active").then(({ data }) => setPromos(data.data)).catch(() => {});
  }, []);

  // Same rule as the server: the best live promo that applies to the plan.
  const bestPromo = (planId) =>
    promos
      .filter((pr) => !pr.appliesToPlans?.length || pr.appliesToPlans.some((x) => (x._id || x) === planId))
      .sort((a, b) => b.discountPercentage - a.discountPercentage)[0] || null;

  // Debounced member search.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      return undefined;
    }
    const id = setTimeout(async () => {
      setSearching(true);
      try {
        const { data } = await api.get(`/front-desk/members?q=${encodeURIComponent(q)}`);
        setResults(data.data);
      } catch (e) {
        toast.error(getErrorMessage(e));
      } finally {
        setSearching(false);
      }
    }, 300);
    return () => clearTimeout(id);
  }, [query]);

  const reset = () => {
    setMember(null);
    setQuery("");
    setResults([]);
    setSale(emptySale);
    setDone(null);
    setShowNew(false);
    setNewMember(emptyNewMember);
  };

  const registerMember = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { data } = await api.post("/front-desk/members", newMember);
      toast.success(data.message);
      setMember({ ...data.data.user, membership: null });
      setShowNew(false);
      setNewMember(emptyNewMember);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const recordSale = async (e) => {
    e.preventDefault();
    if (!sale.planId) return toast.error("Choose a plan");
    setBusy(true);
    try {
      const { data } = await api.post("/front-desk/sales", {
        memberId: member._id,
        planId: sale.planId,
        method: sale.method,
        referenceNumber: sale.referenceNumber || undefined,
        promoCode: sale.promoCode || undefined,
      });
      toast.success(data.message);
      setDone(data.data);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const selectedPlan = plans.find((p) => p._id === sale.planId);

  if (done) {
    const { subscription, payment } = done;
    return (
      <div>
        <h1 className="page-title mb-3">Front Desk</h1>
        <div className="card border-0 shadow-sm">
          <div className="card-body text-center py-4">
            <i className="bi bi-check-circle-fill text-success" style={{ fontSize: "3rem" }} />
            <h5 className="mt-2 mb-1">
              Payment recorded for {done.member.firstName} {done.member.lastName}
            </h5>
            <p className="text-muted mb-3">
              Receipt <strong>{payment.receiptNumber}</strong> · {peso(payment.amount)} · {titleCase(payment.method)}
            </p>
            <p className="mb-3">
              <strong>{subscription.plan?.name}</strong>: {formatDate(subscription.startDate)} to{" "}
              {formatDate(subscription.endDate)}
            </p>
            <p className="small text-muted mb-3">
              <i className="bi bi-qr-code me-1" />
              The member's live QR pass is in their app. If they don't have a phone with them, check them in by name on
              the Scanner page.
            </p>
            <div className="d-flex justify-content-center gap-2">
              <button
                className="btn btn-outline-secondary"
                onClick={() =>
                  downloadFile(`/payments/${payment._id}/receipt`, `receipt-${payment.receiptNumber}.pdf`).catch((e) =>
                    toast.error(getErrorMessage(e))
                  )
                }
              >
                <i className="bi bi-printer me-1" /> Receipt (PDF)
              </button>
              <button className="btn btn-primary" onClick={reset}>
                New sale
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div>
      <h1 className="page-title mb-1">Front Desk</h1>
      <p className="text-muted">Take a payment in person and activate the membership right away.</p>

      <div className="row g-4">
        <div className="col-lg-5">
          <div className="card border-0 shadow-sm">
            <div className="card-header bg-transparent fw-semibold d-flex justify-content-between align-items-center">
              <span>1. Member</span>
              {!member && (
                <button className="btn btn-sm btn-link" onClick={() => setShowNew((v) => !v)}>
                  {showNew ? "Search instead" : "+ New member"}
                </button>
              )}
            </div>
            <div className="card-body">
              {member ? (
                <div className="d-flex justify-content-between align-items-start">
                  <div>
                    <div className="fw-semibold">
                      {member.firstName} {member.lastName}
                    </div>
                    <div className="small text-muted">{member.email}</div>
                    {member.contactNumber && <div className="small text-muted">{member.contactNumber}</div>}
                    <div className="mt-2 small">
                      {member.membership ? (
                        <>
                          <span className={`badge bg-${STATUS_BADGE[member.membership.status] || "secondary"} me-1`}>
                            {member.membership.status}
                          </span>
                          {member.membership.plan}, covered until {formatDate(member.membership.coverageEnd)}.
                          <div className="text-muted">A new plan starts after that date.</div>
                        </>
                      ) : (
                        <span className="text-muted">No current membership</span>
                      )}
                    </div>
                  </div>
                  <button className="btn btn-sm btn-outline-secondary" onClick={() => setMember(null)}>
                    Change
                  </button>
                </div>
              ) : showNew ? (
                <form onSubmit={registerMember}>
                  <div className="row g-2">
                    <div className="col-6">
                      <input className="form-control" placeholder="First name" required value={newMember.firstName} onChange={(e) => setNewMember({ ...newMember, firstName: e.target.value })} />
                    </div>
                    <div className="col-6">
                      <input className="form-control" placeholder="Last name" required value={newMember.lastName} onChange={(e) => setNewMember({ ...newMember, lastName: e.target.value })} />
                    </div>
                    <div className="col-12">
                      <input type="email" className="form-control" placeholder="Email" required value={newMember.email} onChange={(e) => setNewMember({ ...newMember, email: e.target.value })} />
                    </div>
                    <div className="col-12">
                      <input className="form-control" placeholder="Contact number (optional)" value={newMember.contactNumber} onChange={(e) => setNewMember({ ...newMember, contactNumber: e.target.value })} />
                    </div>
                  </div>
                  <p className="small text-muted mt-2 mb-2">They'll get an email to set their own password.</p>
                  <button className="btn btn-primary w-100" disabled={busy}>
                    {busy ? "Saving..." : "Register member"}
                  </button>
                </form>
              ) : (
                <>
                  <input
                    className="form-control"
                    placeholder="Search name, email or phone"
                    value={query}
                    autoFocus
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  <div className="list-group mt-2">
                    {results.map((m) => (
                      <button key={m._id} type="button" className="list-group-item list-group-item-action" onClick={() => setMember(m)} disabled={m.status === "disabled"}>
                        <div className="d-flex justify-content-between">
                          <span className="fw-semibold">
                            {m.firstName} {m.lastName}
                          </span>
                          {m.status === "disabled" ? (
                            <span className="badge bg-secondary">disabled</span>
                          ) : m.membership ? (
                            <span className={`badge bg-${STATUS_BADGE[m.membership.status] || "secondary"}`}>
                              {m.membership.status} → {formatDate(m.membership.coverageEnd)}
                            </span>
                          ) : (
                            <span className="badge bg-light text-dark">no membership</span>
                          )}
                        </div>
                        <div className="small text-muted">
                          {m.email}
                          {m.contactNumber ? ` · ${m.contactNumber}` : ""}
                        </div>
                      </button>
                    ))}
                    {searching && <div className="small text-muted p-2">Searching...</div>}
                    {!searching && query.trim().length >= 2 && results.length === 0 && (
                      <div className="small text-muted p-2">No members found. Use "+ New member" to register them.</div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="col-lg-7">
          <div className="card border-0 shadow-sm">
            <div className="card-header bg-transparent fw-semibold">2. Plan &amp; payment</div>
            <div className="card-body">
              <form onSubmit={recordSale}>
                <fieldset disabled={!member || busy}>
                  <div className="mb-2">
                    <label className="form-label">Plan</label>
                    <select className="form-select" value={sale.planId} onChange={(e) => setSale({ ...sale, planId: e.target.value })} required>
                      <option value="">Choose a plan...</option>
                      {plans.map((p) => (
                        <option key={p._id} value={p._id}>
                          {p.name}: {peso(p.price)} / {p.durationDays} day(s)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="row g-2 mb-2">
                    <div className="col-md-6">
                      <label className="form-label">Payment method</label>
                      <select className="form-select" value={sale.method} onChange={(e) => setSale({ ...sale, method: e.target.value })}>
                        {PAYMENT_METHODS.map((m) => (
                          <option key={m} value={m}>
                            {titleCase(m)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="col-md-6">
                      <label className="form-label">Reference no. (optional)</label>
                      <input className="form-control" value={sale.referenceNumber} onChange={(e) => setSale({ ...sale, referenceNumber: e.target.value })} />
                    </div>
                  </div>
                  <div className="mb-3">
                    <label className="form-label">Promo code (optional)</label>
                    <input className="form-control" placeholder="Best active promo is applied automatically" value={sale.promoCode} onChange={(e) => setSale({ ...sale, promoCode: e.target.value })} />
                  </div>
                  {selectedPlan && (() => {
                    const promo = sale.promoCode ? null : bestPromo(selectedPlan._id);
                    const discount = promo ? Math.round(selectedPlan.price * promo.discountPercentage) / 100 : 0;
                    return (
                      <div className="alert alert-light border d-flex justify-content-between align-items-center">
                        <span>
                          Amount to collect
                          {promo && (
                            <span className="small text-muted d-block">
                              {peso(selectedPlan.price)} − {promo.discountPercentage}% ({promo.promoName})
                            </span>
                          )}
                          {sale.promoCode && (
                            <span className="small text-muted d-block">Promo code discount will be applied on record</span>
                          )}
                        </span>
                        <strong className="fs-5">{peso(Math.max(selectedPlan.price - discount, 0))}</strong>
                      </div>
                    );
                  })()}
                  <button className="btn btn-primary w-100" disabled={!member || busy}>
                    {busy ? "Recording..." : "Record payment & activate"}
                  </button>
                  {!member && <p className="small text-muted mt-2 mb-0">Choose or register a member first.</p>}
                </fieldset>
              </form>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
