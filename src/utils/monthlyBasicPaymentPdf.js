export const toPdfBasicPaymentWholeUnits = (value) => {
  const amount = Number(value);
  if (!Number.isFinite(amount)) {
    throw new TypeError("Basic payment must be a finite number.");
  }

  const minorUnits = Math.round(amount * 100);
  const wholeUnits = Math.trunc(minorUnits / 100);
  const fraction = Math.abs(minorUnits % 100);
  return wholeUnits + (fraction >= 30 ? Math.sign(minorUnits) : 0);
};
