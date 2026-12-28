import mongoose from "mongoose";

const monthlyBasicPaymentCollectionSchema = new mongoose.Schema(
  {
    overview: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "MonthlyBasicOverview",
      required: true,
      index: true,
    },
    billingMonth: {
      type: String,
      required: true,
      match: /^\d{4}-(0[1-9]|1[0-2])$/,
    },
    member: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0.01,
    },
    date: {
      type: String,
      required: true,
      trim: true,
      match: /^\d{4}-\d{2}-\d{2}$/,
    },
    receivedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Account",
      required: true,
    },
    isDemo: {
      type: Boolean,
      required: true,
      default: false,
      index: true,
    },
    idempotencyKey: {
      type: String,
      trim: true,
      maxlength: 128,
      required: true,
    },
  },
  { timestamps: true }
);

monthlyBasicPaymentCollectionSchema.index({ overview: 1, member: 1, date: -1 });
monthlyBasicPaymentCollectionSchema.index(
  { overview: 1, member: 1, idempotencyKey: 1 },
  { unique: true }
);

export default mongoose.model("MonthlyBasicPaymentCollection", monthlyBasicPaymentCollectionSchema);
