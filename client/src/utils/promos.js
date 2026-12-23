// Same rules as the server (membershipService.js). `promos` are the live ones
// from GET /promos/active.
const appliesTo = (promo, planId) =>
  !promo.appliesToPlans?.length || promo.appliesToPlans.some((x) => (x._id || x) === planId);

/** The best live promo for a plan, applied when no code is given. */
export const bestPromo = (promos, planId) =>
  promos.filter((p) => appliesTo(p, planId)).sort((a, b) => b.discountPercentage - a.discountPercentage)[0] || null;

/** The live promo with this code, or null when it isn't valid for the plan. */
export const promoByCode = (promos, planId, code) =>
  promos.find((p) => p.code === code.trim().toUpperCase() && appliesTo(p, planId)) || null;

export const discountFor = (plan, promo) => (promo ? Math.round(plan.price * promo.discountPercentage) / 100 : 0);
