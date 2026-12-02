import { describe, expect, it } from "vitest";
import { avisoCheckin, distanciaKm, validarFotos, validarRecomendacao, validarRetorno, validarVisitaCompleta } from "../regras";
import { isoLocal } from "../datas";
import { montarCorpoVisita } from "../contrato";
import { visitaFinalizada } from "./fabricas";

const checklist = (nivel: "baixo" | "alto") => ({ cultura: "soja", estadio: "V6", ocorrencias: [{ id: "o1", tipo: "doenca" as const, nome: "Ferrugem", nivel }] });

describe("regras no aparelho", () => {
  it("RN03: fora do raio só avisa", () => {
    expect(avisoCheckin(0.4)).toBeNull();
    expect(avisoCheckin(3.2)).toMatch(/3\.2 km.*sinalizada/);
    expect(avisoCheckin(null)).toMatch(/Sem posição/);
    expect(distanciaKm(-17.7923, -50.9192, -17.7923, -50.9192)).toBe(0);
  });

  it("RN04/RN05: fotos mínimas, máximas e por ocorrência alta", () => {
    expect(validarFotos(checklist("baixo"), [])).toHaveLength(1);
    expect(validarFotos(checklist("baixo"), Array(11).fill({ ocorrenciaId: null }))).toHaveLength(1);
    expect(validarFotos(checklist("alto"), [{ ocorrenciaId: "o1" }])[0]).toMatch(/nível alto/);
    expect(validarFotos(checklist("alto"), [{ ocorrenciaId: "o1" }, { ocorrenciaId: "o1" }])).toEqual([]);
  });

  it("RN06: produto inativo não pode ser escolhido", () => {
    expect(validarRecomendacao(0.5, false)[0]).toMatch(/inativo/);
    expect(validarRecomendacao(0, true)[0]).toMatch(/dose/);
    expect(validarRecomendacao(0.5, true)).toEqual([]);
  });

  it("RN08: retorno entre amanhã e 90 dias da data da visita", () => {
    const checkin = "2026-11-20T09:00:00.000-03:00";
    expect(validarRetorno("2026-11-20", checkin)).toHaveLength(1);
    expect(validarRetorno("2026-11-21", checkin)).toEqual([]);
    expect(validarRetorno("2027-02-18", checkin)).toEqual([]);
    expect(validarRetorno("2027-02-19", checkin)).toHaveLength(1);
  });

  it("visita completa passa; sem confirmação (RN07) não finaliza", () => {
    const { visita, fotos } = visitaFinalizada();
    expect(validarVisitaCompleta(visita, fotos)).toEqual([]);
    expect(validarVisitaCompleta({ ...visita, confirmacao: { nome: " ", em: visita.checkin!.em } }, fotos)[0]).toMatch(/acompanhou/);
  });

  it("RN02: hora do check-in sai com o fuso do aparelho", () => {
    expect(isoLocal(new Date())).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}[+-]\d{2}:\d{2}$/);
  });

  it("o corpo enviado é o mesmo a cada reenvio (mesma visita => mesmo hash no servidor)", () => {
    const { visita, fotos } = visitaFinalizada();
    expect(JSON.stringify(montarCorpoVisita(visita, fotos))).toBe(JSON.stringify(montarCorpoVisita(visita, [...fotos].reverse())));
  });
});
