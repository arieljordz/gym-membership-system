import mongoose from "mongoose";

const attendanceLogSchema = new mongoose.Schema(
  {
    member: { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true },
    subscription: { type: mongoose.Schema.Types.ObjectId, ref: "Subscription" },
    date: { type: Date, default: Date.now, index: true },
    timeIn: { type: Date },
    timeOut: { type: Date },
    scanResult: {
      type: String,
      enum: ["granted", "denied_expired", "denied_inactive", "not_found"],
      required: true,
    },
    // How the entry was recorded: QR scan, or staff checking the member in by name.
    method: { type: String, enum: ["qr", "manual"], default: "qr" },
    scannedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    notes: { type: String, trim: true },
  },
  { timestamps: true, versionKey: false }
);

// Scan endpoint: a member's latest granted log (open check-in / cooldown lookups).
attendanceLogSchema.index({ member: 1, scanResult: 1, timeIn: -1 });
// Admin list/export, sorted newest first.
attendanceLogSchema.index({ createdAt: -1 });
// Dashboard counts and reports by day.
attendanceLogSchema.index({ scanResult: 1, date: -1 });

export const AttendanceLog =mongoose.model("AttendanceLog", attendanceLogSchema);
export default AttendanceLog;
