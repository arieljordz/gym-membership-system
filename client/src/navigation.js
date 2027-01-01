// Navigation per role: grouped links for the desktop sidebar, and up to five
// bottom tabs for phones and tablets. `main` marks the raised centre tab.
const L = {
  adminHome: { to: "/admin", icon: "bi-grid-1x2", label: "Dashboard" },
  insights: { to: "/admin/insights", icon: "bi-lightbulb", label: "Insights" },
  scanner: { to: "/scanner", icon: "bi-qr-code-scan", label: "Scanner" },
  frontDesk: { to: "/front-desk", icon: "bi-shop", label: "Front Desk" },
  adminAttendance: { to: "/admin/attendance", icon: "bi-calendar-check", label: "Attendance" },
  members: { to: "/admin/members", icon: "bi-people", label: "Members" },
  subscriptions: { to: "/admin/subscriptions", icon: "bi-arrow-repeat", label: "Subscriptions" },
  adminPayments: { to: "/admin/payments", icon: "bi-cash-coin", label: "Payments" },
  adminPlans: { to: "/admin/plans", icon: "bi-card-checklist", label: "Plans" },
  promos: { to: "/admin/promos", icon: "bi-tags", label: "Promotions" },
  reports: { to: "/admin/reports", icon: "bi-file-earmark-bar-graph", label: "Reports" },
  backup: { to: "/admin/backup", icon: "bi-database-down", label: "Backup" },
  home: { to: "/dashboard", icon: "bi-house", label: "Home" },
  plans: { to: "/plans", icon: "bi-card-checklist", label: "Plans" },
  pass: { to: "/membership", icon: "bi-qr-code", label: "QR Pass" },
  visits: { to: "/attendance", icon: "bi-calendar-check", label: "Visits" },
  payments: { to: "/payments", icon: "bi-receipt", label: "Payments" },
  profile: { to: "/profile", icon: "bi-person", label: "Profile" },
};

const NAV = {
  admin: {
    groups: [
      { label: "Overview", links: [L.adminHome, L.insights] },
      { label: "Front desk", links: [L.scanner, L.frontDesk, L.adminAttendance] },
      { label: "Members", links: [L.members, L.subscriptions] },
      { label: "Sales", links: [L.adminPayments, L.adminPlans, L.promos, L.reports] },
      { label: "System", links: [L.backup] },
    ],
    tabs: [L.adminHome, L.scanner, L.adminPayments, L.members],
    more: true,
  },
  staff: {
    groups: [
      { label: "Front desk", links: [L.scanner, L.frontDesk] },
      { label: "Account", links: [L.profile] },
    ],
    tabs: [L.scanner, L.frontDesk, L.profile],
  },
  member: {
    groups: [
      { label: "Membership", links: [L.home, L.pass, L.plans] },
      { label: "History", links: [L.visits, L.payments] },
      { label: "Account", links: [L.profile] },
    ],
    tabs: [L.home, L.plans, { ...L.pass, main: true }, L.visits, L.payments],
  },
};

export const navFor = (role) => NAV[role] || NAV.member;

// Where each role lands after signing in.
export const homeFor = (role) => navFor(role).tabs[0].to;

/**
 * Where to go after signing in: the plan a member picked on the public page,
 * else the page they were sent here from if their role has it, else home.
 */
export const afterSignIn = (role, { plan, from } = {}) => {
  if (plan && role === "member") return `/plans?choose=${encodeURIComponent(plan)}`;
  const allowed = navFor(role).groups.some((g) => g.links.some((l) => l.to === from?.pathname));
  return allowed ? `${from.pathname}${from.search || ""}` : homeFor(role);
};
