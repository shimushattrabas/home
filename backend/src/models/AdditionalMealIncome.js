import mongoose from "mongoose";

const additionalMealIncomeSchema = new mongoose.Schema(
  {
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
    idempotencyKey: {
      type: String,
      trim: true,
      maxlength: 128,
      default: undefined,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Account",
      required: true,
    },
    isDemo: {
      type: Boolean,
      default: false,
      required: true,
      index: true,
    },
  },
  { timestamps: true }
);

additionalMealIncomeSchema.index({ isDemo: 1, date: -1, createdAt: -1 });
additionalMealIncomeSchema.index(
  { isDemo: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: "string" } } }
);

export default mongoose.model("AdditionalMealIncome", additionalMealIncomeSchema);
