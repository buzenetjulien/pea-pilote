import { describe, expect, it } from "vitest";
import { addYears, daysBetween, estimateWithdrawal, remainingCap, type TaxSettings } from "../src";

const tax: TaxSettings = { incomeTaxBeforeLockBp: 1_280, socialLevyBp: 1_860, lockYears: 5, contributionCapCents: 15_000_000 };

describe("fiscalité PEA", () => {
  it("calcule la date des 5 ans", () => {
    expect(addYears("2026-12-05", 5)).toBe("2031-12-05");
    expect(addYears("2028-02-29", 1)).toBe("2029-02-28");
    expect(daysBetween("2026-12-05", "2026-12-20")).toBe(15);
  });

  it("taxe à 31,4 % le gain avant 5 ans et clôture le plan", () => {
    const w = estimateWithdrawal("2028-06-01", "2026-12-05", 600_000, 500_000, tax);
    expect(w.gainCents).toBe(100_000);
    expect(w.incomeTaxCents).toBe(12_800);
    expect(w.socialLevyCents).toBe(18_600);
    expect(w.netCents).toBe(568_600);
    expect(w.closesPlan).toBe(true);
  });

  it("ne prélève que 18,6 % après 5 ans", () => {
    const w = estimateWithdrawal("2032-01-01", "2026-12-05", 2_000_000, 1_200_000, tax);
    expect(w.afterLock).toBe(true);
    expect(w.incomeTaxCents).toBe(0);
    expect(w.socialLevyCents).toBe(148_800);
    expect(w.netCents).toBe(1_851_200);
  });

  it("proratise un retrait partiel", () => {
    const w = estimateWithdrawal("2032-01-01", "2026-12-05", 2_000_000, 1_200_000, tax, 500_000);
    expect(w.gainCents).toBe(200_000);
    expect(w.socialLevyCents).toBe(37_200);
  });

  it("ne taxe pas une moins-value", () => {
    const w = estimateWithdrawal("2027-06-01", "2026-12-05", 90_000, 100_000, tax);
    expect(w.gainCents).toBe(0);
    expect(w.netCents).toBe(90_000);
  });

  it("calcule la marge sous le plafond", () => {
    expect(remainingCap(240_000, tax)).toBe(14_760_000);
    expect(remainingCap(16_000_000, tax)).toBe(0);
  });
});
