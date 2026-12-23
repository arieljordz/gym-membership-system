import { peso, plural } from "../utils/format.js";
import { discountFor } from "../utils/promos.js";

/** A plan with its price after `promo`. `action` is the button or link below it. */
export default function PlanCard({ plan, promo, current, action, heading: Heading = "h2" }) {
  const price = plan.price - discountFor(plan, promo);
  return (
    <article className={`card shadow-sm plan-card ${current ? "current" : ""}`} id={`plan-${plan._id}`}>
      <div className="card-body d-flex flex-column">
        <div className="d-flex justify-content-between align-items-center gap-2">
          <Heading className="h4 mb-0">{plan.name}</Heading>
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
        <div className="mt-auto">{action}</div>
      </div>
    </article>
  );
}
