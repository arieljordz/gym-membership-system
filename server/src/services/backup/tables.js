// What a backup holds, in the order it is written and restored: a table comes
// after the tables it refers to.
//
// Not here on purpose: jobruns (reminders already sent) and maintenance (the
// change lock). A restore leaves both alone.
import User from "../../models/User.js";
import MembershipPlan from "../../models/MembershipPlan.js";
import Promotion from "../../models/Promotion.js";
import Subscription from "../../models/Subscription.js";
import Payment from "../../models/Payment.js";
import AttendanceLog from "../../models/AttendanceLog.js";
import QRPass from "../../models/QRPass.js";
import Notification from "../../models/Notification.js";
import Counter from "../../models/Counter.js";
import AuditLog from "../../models/AuditLog.js";

const table = (model, label, extra = {}) => ({
  label,
  modelName: model.modelName,
  name: model.collection.collectionName,
  schema: model.schema,
  leaveOut: [],
  uniqueFields: model.schema
    .indexes()
    .filter(([keys, options]) => options.unique && Object.keys(keys).length === 1)
    .map(([keys]) => Object.keys(keys)[0]),
  ...extra,
});

export const TABLES = [
  table(User, "Members and staff", {
    // Sign-in sessions and one-time links never go into a file.
    leaveOut: [
      "refreshSessions",
      "emailVerificationToken",
      "emailVerificationExpires",
      "passwordResetToken",
      "passwordResetExpires",
    ],
  }),
  table(MembershipPlan, "Plans"),
  table(Promotion, "Promotions"),
  table(Subscription, "Subscriptions"),
  table(Payment, "Payments"),
  table(AttendanceLog, "Check-ins"),
  table(QRPass, "QR passes"),
  table(Notification, "Notifications"),
  table(Counter, "Receipt counters"),
  // Who did what. Only in backups made by the server's `backup` command.
  table(AuditLog, "Activity log", { serverOnly: true }),
];

export const USERS = User.collection.collectionName;
export const SUBSCRIPTIONS = Subscription.collection.collectionName;
export const PAYMENTS = Payment.collection.collectionName;
export const COUNTERS = Counter.collection.collectionName;
export const AUDIT_LOGS = AuditLog.collection.collectionName;

export const tableByName = new Map(TABLES.map((t) => [t.name, t]));
export const tableByModel = new Map(TABLES.map((t) => [t.modelName, t]));
