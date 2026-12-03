import mongoose from "mongoose";

const subscriptionSchema = new mongoose.Schema(
  {
    member: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    plan: { type: mongoose.Schema.Types.ObjectId, ref: "MembershipPlan", required: true },
    promo: { type: mongoose.Schema.Types.ObjectId, ref: "Promotion", default: null },
    basePrice: { type: Number, required: true, min: 0 },
    discountAmount: { type: Number, default: 0, min: 0 },
    finalPrice: { type: Number, required: true, min: 0 },
    startDate: { type: Date },
    endDate: { type: Date },
    status: {
      type: String,
      enum: ["pending", "active", "frozen", "expired", "cancelled"],
      default: "pending",
      index: true,
    },
    // While frozen: when the freeze started, optional auto-resume date, reason.
    // endDate is pushed back by the frozen time when the membership resumes.
    frozenAt: { type: Date },
    frozenUntil: { type: Date },
    freezeReason: { type: String, trim: true },
    frozenBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    freezes: [
      {
        start: { type: Date, required: true },
        end: { type: Date, required: true },
        reason: { type: String, trim: true },
        frozenBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        _id: false,
      },
    ],
  },
  { timestamps: true, versionKey: false }
);

subscriptionSchema.virtual("isCurrent").get(function () {
  return this.status === "active" && this.endDate && this.endDate >= new Date();
});

subscriptionSchema.set("toJSON", { virtuals: true });

// A member's current membership / renewal lookups.
subscriptionSchema.index({ member: 1, status: 1, endDate: -1 });
// Scheduler: expiring and lapsed active subscriptions.
subscriptionSchema.index({ status: 1, endDate: 1 });
// Scheduler: frozen memberships due to resume.
subscriptionSchema.index({ status: 1, frozenUntil: 1 });

export const Subscription =mongoose.model("Subscription", subscriptionSchema);
export default Subscription;
