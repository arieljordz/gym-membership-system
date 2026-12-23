import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "react-toastify";
import api, { getErrorMessage } from "../../api/axios.js";
import { useConfirm } from "../../components/ConfirmProvider.jsx";
import EmptyState, { LoadError } from "../../components/EmptyState.jsx";
import Loader from "../../components/Loader.jsx";
import PaymentFlow from "../../components/PaymentFlow.jsx";
import PlanCard from "../../components/PlanCard.jsx";
import PendingNotice, { pendingState } from "../../components/PendingNotice.jsx";
import useLoad from "../../hooks/useLoad.js";
import { formatDate } from "../../utils/format.js";
import { bestPromo } from "../../utils/promos.js";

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

export default function Plans() {
  const confirm = useConfirm();
  const { data, loading, reload } = useLoad(loadPlans);
  // The open payment steps: { plan, promo } to start, or { subscription } to continue.
  const [flow, setFlow] = useState(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const currentId = searchParams.get("plan");
  const chosenId = searchParams.get("choose");
  const ready = Boolean(data);

  // Coming from a "Renew" link: bring that plan into view.
  useEffect(() => {
    if (ready && currentId) document.getElementById(`plan-${currentId}`)?.scrollIntoView({ block: "center" });
  }, [ready, currentId]);

  // Picked on the public page before signing in: open it, once.
  useEffect(() => {
    if (!data || !chosenId) return;
    const plan = data.plans.find((p) => p._id === chosenId);
    if (plan && !data.pending) setFlow({ plan, promo: bestPromo(data.promos, plan._id) });
    setSearchParams({}, { replace: true });
  }, [data, chosenId, setSearchParams]);

  if (!data) return loading ? <Loader /> : <LoadError what="the plans" onRetry={reload} />;
  const { plans, promos, coverageEnd, pending } = data;

  const cancelPending = async () => {
    const ok = await confirm({
      title: `Cancel your ${pending.subscription.plan?.name || "unpaid"} subscription?`,
      message: "It isn't paid for yet. You can choose another plan afterwards.",
      confirmLabel: "Cancel subscription",
      confirmIcon: "bi-x-circle",
      cancelLabel: "Keep it",
      cancelIcon: "bi-arrow-left",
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
          <i className={`bi ${pending?.status === "rejected" ? "bi-send" : "bi-credit-card"} me-1`} aria-hidden="true" />
          {pending?.status === "rejected" ? "Send proof" : "Finish payment"}
        </button>
        <button type="button" className="btn btn-sm btn-outline-secondary" onClick={cancelPending}>
          <i className="bi bi-x-circle me-1" aria-hidden="true" />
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
            const promo = bestPromo(promos, plan._id);
            return (
              <PlanCard
                key={plan._id}
                plan={plan}
                promo={promo}
                current={plan._id === currentId}
                action={
                  <button
                    type="button"
                    className="btn btn-primary w-100"
                    disabled={Boolean(pending)}
                    onClick={() => setFlow({ plan, promo })}
                  >
                    <i className={`bi ${coverageEnd ? "bi-arrow-repeat" : "bi-bag-check"} me-2`} aria-hidden="true" />
                    {coverageEnd ? "Renew with" : "Choose"} {plan.name}
                  </button>
                }
              />
            );
          })}
        </div>
      )}

      {flow && <PaymentFlow {...flow} coverageEnd={coverageEnd} onClose={() => setFlow(null)} onChanged={reload} />}
    </>
  );
}
