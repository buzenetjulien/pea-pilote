import { describe, expect, it } from "vitest";
import { isTradingDay, sheetDateForMonth, type MarketHours } from "../src";

const hours: MarketHours = { timeZone: "Europe/Paris", open: "09:00", close: "17:30", holidays: ["2026-12-25", "2027-03-26", "2027-03-29"] };

describe("calendrier", () => {
  it("garde le 20 si c'est un jour de bourse", () => {
    expect(sheetDateForMonth(2027, 1, 20, hours)).toBe("2027-01-20"); // mercredi
  });
  it("décale un samedi au lundi", () => {
    expect(sheetDateForMonth(2027, 2, 20, hours)).toBe("2027-02-22");
  });
  it("décale un dimanche au lundi (décembre 2026)", () => {
    expect(sheetDateForMonth(2026, 12, 20, hours)).toBe("2026-12-21");
  });
  it("saute les jours fériés", () => {
    expect(sheetDateForMonth(2027, 3, 26, hours)).toBe("2027-03-30");
    expect(isTradingDay("2026-12-25", hours)).toBe(false);
  });
  it("accepte un jour d'investissement au-delà de la fin du mois", () => {
    expect(sheetDateForMonth(2027, 2, 31, hours)).toBe("2027-02-26");
  });
});
