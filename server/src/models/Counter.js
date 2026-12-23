import mongoose from "mongoose";

// Named, atomically incremented sequences (e.g. receipt numbers per year).
const counterSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    seq: { type: Number, default: 0 },
  },
  { versionKey: false }
);

export const Counter = mongoose.model("Counter", counterSchema);

// Returns the next value of `name` (1, 2, 3, ...). Safe under concurrency.
export const nextSequence = async (name) => {
  const c = await Counter.findOneAndUpdate(
    { _id: name },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
  );
  return c.seq;
};

export default Counter;
