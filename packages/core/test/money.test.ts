import { describe, expect, it } from "vitest";
import {
  applyBp, divRoundHalfUp, formatBp, formatEur, formatPrice, lineAmount, MoneyError,
  parseEurToCents, parsePriceE4, shareBp,
} from "../src";

describe("money", () => {
  it("arrondit au demi supérieur", () => {
    expect(divRoundHalfUp(5, 2)).toBe(3);
    expect(divRoundHalfUp(4, 3)).toBe(1);
    expect(divRoundHalfUp(-5, 2)).toBe(-3);
  });

  it("applique un taux en points de base au centime", () => {
    expect(applyBp(13_000, 50)).toBe(65); // 0,5 % de 130 € = 0,65 €
    expect(applyBp(100_000, 9)).toBe(90); // 0,09 % de 1 000 €
    expect(applyBp(7_050, 50)).toBe(35); // 35,25 c → 35 c
    expect(applyBp(7_070, 50)).toBe(35); // 35,35 c → 35 c
    expect(applyBp(7_090, 50)).toBe(35); // 35,45 c → 35 c
    expect(applyBp(7_100, 50)).toBe(36); // 35,5 c → 36 c
  });

  it("calcule le montant d'une ligne", () => {
    expect(lineAmount(26, 50_125)).toBe(13_033); // 26 × 5,0125 € = 130,325 € → 130,33 €
    expect(lineAmount(1, 1_234_567)).toBe(12_346);
  });

  it("refuse les flottants", () => {
    expect(() => applyBp(10.5, 50)).toThrow(MoneyError);
    expect(() => lineAmount(1.5, 100)).toThrow(MoneyError);
  });

  it("calcule une part en points de base", () => {
    expect(shareBp(30, 100)).toBe(3_000);
    expect(shareBp(1, 0)).toBe(0);
  });

  it("formate à la française", () => {
    expect(formatEur(123_456)).toBe("1 234,56 €");
    expect(formatEur(-99)).toBe("−0,99 €");
    expect(formatPrice(50_125)).toBe("5,0125 €");
    expect(formatPrice(50_100)).toBe("5,01 €");
    expect(formatBp(1_860)).toBe("18,6 %");
    expect(formatBp(800)).toBe("8 %");
    expect(formatBp(9)).toBe("0,09 %");
  });

  it("lit une saisie sans flottant", () => {
    expect(parseEurToCents("130,33")).toBe(13_033);
    expect(parseEurToCents("0.99 €")).toBe(99);
    expect(parseEurToCents("1 234,5")).toBe(123_450);
    expect(parsePriceE4("5,0125")).toBe(50_125);
    expect(() => parseEurToCents("1,234")).toThrow(MoneyError);
    expect(() => parseEurToCents("abc")).toThrow(MoneyError);
  });
});
