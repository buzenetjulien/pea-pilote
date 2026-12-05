import { describe, expect, it } from "vitest";
import { decimalToInt, EodhdProvider, eodhdSymbol, isMarketOpen, parseEcbCsv, parseEodLatest, parseRealTime, fetchEcbEurUsd } from "../src";

describe("décimaux", () => {
  it("convertit sans flottant", () => {
    expect(decimalToInt("5.0125", 4)).toBe(50_125);
    expect(decimalToInt(16.08, 4)).toBe(160_800);
    expect(decimalToInt("1.08505", 4)).toBe(10_851);
    expect(decimalToInt(0.1 + 0.2, 4)).toBe(3_000);
  });
});

describe("EODHD", () => {
  it("construit les symboles", () => {
    expect(eodhdSymbol("DCAM", "XPAR")).toBe("DCAM.PA");
    expect(eodhdSymbol("ASML", "XAMS")).toBe("ASML.AS");
    expect(() => eodhdSymbol("X", "XNYS")).toThrow();
  });

  it("analyse une réponse temps réel multiple", () => {
    const body = JSON.stringify([
      { code: "DCAM.PA", timestamp: 1_766_150_100, close: 5.0125, previousClose: 4.98 },
      { code: "ACA.PA", timestamp: "NA", close: "NA" },
    ]);
    const q = parseRealTime(body, "différé 15 min");
    expect(q.get("DCAM.PA")).toMatchObject({ priceE4: 50_125, source: "EODHD", delay: "différé 15 min" });
    expect(q.has("ACA.PA")).toBe(false);
  });

  it("analyse les clôtures", () => {
    const q = parseEodLatest("DCAM.PA", JSON.stringify([{ date: "2026-12-17", close: 5.01 }, { date: "2026-12-18", close: "5.03" }]));
    expect(q).toMatchObject({ priceE4: 50_300, delay: "clôture" });
  });

  it("interroge l'API avec un seul appel", async () => {
    const calls: string[] = [];
    const provider = new EodhdProvider("cle", async (url) => {
      calls.push(url);
      return { ok: true, status: 200, text: async () => JSON.stringify({ code: "DCAM.PA", timestamp: 1_766_150_100, close: 5 }) };
    });
    const q = await provider.latest(["DCAM.PA", "ACA.PA"]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("/real-time/DCAM.PA?");
    expect(calls[0]).toContain("s=ACA.PA");
    expect(q.get("DCAM.PA")?.priceE4).toBe(50_000);
  });
});

describe("BCE", () => {
  const csv = "KEY,FREQ,CURRENCY,CURRENCY_DENOM,EXR_TYPE,EXR_SUFFIX,TIME_PERIOD,OBS_VALUE,OBS_STATUS\nEXR.D.USD.EUR.SP00.A,D,USD,EUR,SP00,A,2026-12-04,1.0852,A";
  it("analyse le CSV", () => {
    expect(parseEcbCsv(csv)).toEqual({ date: "2026-12-04", value: "1.0852" });
  });
  it("renvoie un taux daté et sourcé", async () => {
    const r = await fetchEcbEurUsd(async () => ({ ok: true, status: 200, text: async () => csv }));
    expect(r).toEqual({ pair: "EURUSD", rateE4: 10_852, date: "2026-12-04", source: "BCE, taux de référence" });
  });
});

describe("heures de marché", () => {
  const hours = { open: "09:00", close: "17:30", holidays: ["2026-12-25"] };
  it("ouvert un mardi à 10 h, fermé à 18 h, le week-end et les jours fériés", () => {
    expect(isMarketOpen(new Date("2026-12-08T09:00:00Z"), hours)).toBe(true); // 10 h à Paris
    expect(isMarketOpen(new Date("2026-12-08T17:00:00Z"), hours)).toBe(false); // 18 h
    expect(isMarketOpen(new Date("2026-12-12T10:00:00Z"), hours)).toBe(false); // samedi
    expect(isMarketOpen(new Date("2026-12-25T10:00:00Z"), hours)).toBe(false);
    expect(isMarketOpen(new Date("2027-07-06T07:30:00Z"), hours)).toBe(true); // 9 h 30 en été
  });
});
