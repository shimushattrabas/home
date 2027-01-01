import mongoose from "mongoose";

import { MEAL_EXPENSE_CATEGORIES } from "./MealExpense.js";

const mealCreditPaymentSchema = new mongoose.Schema(
  {
    category: {
      type: String,
      required: true,
      enum: MEAL_EXPENSE_CATEGORIES,
    },
    date: {
      type: String,
      required: true,
      trim: true,
      match: /^\d{4}-\d{2}-\d{2}$/,
    },
    managerMonth: {
      type: String,
      trim: true,
      match: /^\d{4}-(0[1-9]|1[0-2])$/,
      default: null,
    },
    amount: {
      type: Number,
      required: true,
      min: 0.01,
    },
    market: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "MealMarket",
      default: undefined,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Account",
      required: true,
    },
    idempotencyKey: {
      type: String,
      required: true,
      trim: true,
      minlength: 8,
      maxlength: 128,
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

mealCreditPaymentSchema.index(
  { isDemo: 1, idempotencyKey: 1 },
  { unique: true }
);
mealCreditPaymentSchema.index({ isDemo: 1, category: 1, date: -1, createdAt: -1 });
mealCreditPaymentSchema.index({ isDemo: 1, managerMonth: 1, category: 1 });
mealCreditPaymentSchema.index({ market: 1, isDemo: 1 });

export default mongoose.model("MealCreditPayment", mealCreditPaymentSchema);
