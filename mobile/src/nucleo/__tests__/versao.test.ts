import { describe, expect, it } from "vitest";
import { compararVersoes, precisaAtualizar } from "../versao";

describe("versão mínima", () => {
  it("compara por número, não por texto", () => {
    expect(compararVersoes("3.10.0", "3.9.9")).toBe(1);
    expect(compararVersoes("3.5", "3.5.0")).toBe(0);
    expect(compararVersoes("3.4.0", "3.5.0")).toBe(-1);
  });

  it("só avisa quando a instalada é menor que a mínima", () => {
    expect(precisaAtualizar("3.4.0", "3.5.0")).toBe(true);
    expect(precisaAtualizar("3.5.0", "3.5.0")).toBe(false);
    expect(precisaAtualizar("3.6.1", "3.5.0")).toBe(false);
    expect(precisaAtualizar("3.4.0", null)).toBe(false);
    expect(precisaAtualizar("dev", "9.0.0")).toBe(false);
  });
});
