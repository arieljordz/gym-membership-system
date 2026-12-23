import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import api, { getErrorMessage } from "../../api/axios.js";
import { useConfirm } from "../../components/ConfirmProvider.jsx";
import EmptyState, { LoadError } from "../../components/EmptyState.jsx";
import Loader from "../../components/Loader.jsx";
import PaymentFlow from "../../components/PaymentFlow.jsx";
import PendingNotice, { pendingState } from "../../components/PendingNotice.jsx";
import useLoad from "../../hooks/useLoad.js";
import { peso, formatDate, plural } from "../../utils/format.js";

const loadPlans = async () => {
  const [plans, promos, membership, subs, payments] = await Promise.all([
    api.get("/plans"),
    api.get("/promos/active"),
    api.get("/subscriptions/membership"),
    api.get("/subscriptions/mine"),
    api.get("/payments/mine"),
  ]);
  return {
    plans: plans.data.data,
    promos: promos.data.data,
    coverageEnd: membership.data.data.coverageEnd || null,
    pending: pendingState(subs.data.data, payments.data.data),
  };
};

// Same rule as the server: the best live promo that applies to the plan.
const promoFor = (promos, planId) =>
  promos
    .filter((pr) => !pr.appliesToPlans?.length || pr.appliesToPlans.some((x) => (x._id || x) === planId))
    .sort((a, b) => b.discountPercentage - a.discountPercentage)[0] || null;

function PlanCard({ plan, promo, current, disabled, renewing, onChoose }) {
  const price = promo ? plan.price - (plan.price * promo.discountPercentage) / 100 : plan.price;
  return (
    <article className={`card shadow-sm plan-card ${current ? "current" : ""}`} id={`plan-${plan._id}`}>
      <div className="card-body d-flex flex-column">
        <div className="d-flex justify-content-between align-items-center gap-2">
          <h2 className="h4 mb-0">{plan.name}</h2>
          {current && <span className="badge bg-secondary">Your plan</span>}
        </div>
        <div className="plan-price">
          {peso(price)} {promo && <s className="text-muted">{peso(plan.price)}</s>}
        </div>
        <div className="text-muted">for {plural(plan.durationDays, "day")}</div>
        {promo && (
          <div className="plan-promo">
            {promo.discountPercentage}% off with {promo.promoName}
          </div>
        )}
        {plan.description && <p className="mt-3 mb-0">{plan.description}</p>}
        <ul className="plan-features">
          {(plan.features || []).map((f) => (
            <li key={f}>
              <i className="bi bi-check-lg" aria-hidden="true" />
              {f}
            </li>
          ))}
        </ul>
        <button type="button" className="btn btn-primary w-100 mt-auto" disabled={disabled} onClick={onChoose}>
          {renewing ? "Renew with" : "Choose"} {plan.name}
        </button>
      </div>
    </article>
  );
}

export default function Plans() {
  const confirm = useConfirm();
  const { data, loading, reload } = useLoad(loadPlans);
  // The open payment steps: { plan, promo } to start, or { subscription } to continue.
  const [flow, setFlow] = useState(null);
  const [searchParams] = useSearchParams();
  const currentId = searchParams.get("plan");
  const ready = Boolean(data);

  // Coming from a "Renew" link: bring that plan into view.
  useEffect(() => {
    if (ready && currentId) document.getElementById(`plan-${currentId}`)?.scrollIntoView({ block: "center" });
  }, [ready, currentId]);

  if (!data) return loading ? <Loader /> : <LoadError what="the plans" onRetry={reload} />;
  const { plans, promos, coverageEnd, pending } = data;

  const cancelPending = async () => {
    const ok = await confirm({
      title: `Cancel your ${pending.subscription.plan?.name || "unpaid"} subscription?`,
      message: "It isn't paid for yet. You can choose another plan afterwards.",
      confirmLabel: "Cancel subscription",
      cancelLabel: "Keep it",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.patch(`/subscriptions/${pending.subscription._id}/cancel`);
      toast.info("Subscription cancelled");
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
    reload();
  };

  return (
    <>
      <h1 className="page-title mb-1">Plans</h1>
      <p className="text-muted">
        {coverageEnd
          ? `You're covered until ${formatDate(coverageEnd)}. A plan you buy now starts right after, so you won't lose any days.`
          : "Choose a plan. The best promo is applied for you."}
      </p>

      <PendingNotice pending={pending}>
        <button type="button" className="btn btn-sm btn-primary" onClick={() => setFlow({ subscription: pending.subscription })}>
          {pending?.status === "rejected" ? "Send proof" : "Finish payment"}
        </button>
        <button type="button" className="btn btn-sm btn-outline-secondary" onClick={cancelPending}>
          Cancel plan
        </button>
      </PendingNotice>
      {pending && <p className="text-muted small">You can choose another plan once this one is settled.</p>}

      {plans.length === 0 ? (
        <EmptyState icon="bi-card-checklist" title="No plans available">
          Please check again later or ask the front desk.
        </EmptyState>
      ) : (
        <div className="plan-grid">
          {plans.map((plan) => {
            const promo = promoFor(promos, plan._id);
            return (
              <PlanCard
                key={plan._id}
                plan={plan}
                promo={promo}
                current={plan._id === currentId}
                renewing={Boolean(coverageEnd)}
                disabled={Boolean(pending)}
                onChoose={() => setFlow({ plan, promo })}
              />
            );
          })}
        </div>
      )}

      {flow && <PaymentFlow {...flow} coverageEnd={coverageEnd} onClose={() => setFlow(null)} onChanged={reload} />}
    </>
  );
}
