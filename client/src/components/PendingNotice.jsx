import { formatDate, peso } from "../utils/format.js";

/**
 * Where a member's unpaid subscription stands: not paid yet, waiting for
 * review, or rejected. Worked out from their own subscriptions and payments.
 */
export function pendingState(subscriptions, payments) {
  const subscription = subscriptions.find((s) => s.status === "pending");
  if (!subscription) return null;
  const latest = payments
    .filter((p) => (p.subscription?._id || p.subscription) === subscription._id)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
  return { subscription, payment: latest || null, status: latest?.status || "unpaid" };
}

/** Explains that state. `children` are the actions, shown unless it's in review. */
export default function PendingNotice({ pending, children }) {
  if (!pending) return null;
  const { subscription, payment, status } = pending;
  const plan = <strong>{subscription.plan?.name || "your plan"}</strong>;
  const price = peso(subscription.finalPrice);

  if (status === "pending") {
    return (
      <div className="notice">
        <i className="bi bi-hourglass-split" aria-hidden="true" />
        <div>
          Your payment for {plan} ({price}), sent on {formatDate(payment.createdAt)}, is waiting for the gym's approval.
        </div>
      </div>
    );
  }
  const rejected = status === "rejected";
  const reason = payment?.rejectionReason?.replace(/\.$/, "");
  return (
    <div className={`notice ${rejected ? "notice-danger" : "notice-warning"}`}>
      <i className={`bi ${rejected ? "bi-x-circle" : "bi-exclamation-circle"}`} aria-hidden="true" />
      <div className="flex-grow-1">
        {rejected ? (
          <>
            Your payment for {plan} ({price}) was rejected{reason ? `: ${reason}` : ""}. Please send your proof again.
          </>
        ) : (
          <>
            You chose {plan} ({price}) but haven't paid yet.
          </>
        )}
      </div>
      {children && <div className="notice-actions">{children}</div>}
    </div>
  );
}
