// Apps 3.4.0 e anteriores continuam usando a v1 até atualizarem. Estes testes garantem que a
// correção no servidor já reduz as duplicidades que eles causam, sem mudar o contrato.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { iniciarApi, login } from "./ajuda";

let api: Awaited<ReturnType<typeof iniciarApi>>;
let token: string;
beforeEach(async () => {
  api = await iniciarApi();
  token = await login(api.url);
});
afterEach(() => api.fechar());

const chamar = (metodo: string, caminho: string, corpo?: unknown) =>
  fetch(`${api.url}${caminho}`, {
    method: metodo,
    // O app antigo ainda manda a x-api-key; ela é ignorada.
    headers: { "Content-Type": "application/json", "x-api-key": "MC-CONSULTORIA-2024-7f3a9c", Authorization: `Bearer ${token}` },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });

describe("v1 legado — mitigação de duplicidade", () => {
  it("check-in reenviado após timeout devolve a mesma visita", async () => {
    const r1 = await chamar("POST", "/visitas", { produtorId: 1, lat: -17.7923, lng: -50.9192 });
    const r2 = await chamar("POST", "/visitas", { produtorId: 1, lat: -17.7923, lng: -50.9192 });
    const [a, b] = [await r1.json(), await r2.json()];
    expect(r1.status).toBe(201);
    expect(r2.status).toBe(200);
    expect(b.id).toBe(a.id);
    expect(api.db._inspecionar().visitas.filter((v) => v.produtorId === 1 && v.status === "em_andamento")).toHaveLength(1);
  });

  it("fotos e recomendações reenviadas não duplicam", async () => {
    const { id } = await (await chamar("POST", "/visitas", { produtorId: 1, lat: -17.7923, lng: -50.9192 })).json();
    const fotos = { fotos: ["Zm90bzE=", "Zm90bzI="] };
    await chamar("POST", `/visitas/${id}/fotos`, fotos);
    await chamar("POST", `/visitas/${id}/fotos`, fotos);
    const itens = { itens: [{ produtoId: 1, dose: 0.5, observacao: "x" }, { produtoId: 2, dose: 0.3, observacao: "" }] };
    await chamar("POST", `/visitas/${id}/recomendacoes`, itens);
    await chamar("POST", `/visitas/${id}/recomendacoes`, itens);
    const { fotos: f, recomendacoes: r } = api.db._inspecionar();
    expect(f.filter((x) => x.visitaId === id)).toHaveLength(2);
    expect(r.filter((x) => x.visitaId === id)).toHaveLength(2);
  });

  it("check-in longe da sede é aceito e sinalizado (RN03)", async () => {
    const r = await chamar("POST", "/visitas", { produtorId: 1, lat: -16.0, lng: -49.0 });
    expect(r.status).toBe(201);
    expect((await r.json()).sinalizacoes[0].tipo).toBe("checkin_fora_do_raio");
  });

  it("produtor inexistente dá 422 em vez de derrubar a API (antes: 500 com stack)", async () => {
    const r = await chamar("POST", "/visitas", { produtorId: 999, lat: 0, lng: 0 });
    expect(r.status).toBe(422);
  });

  it("RN07: retorno sem confirmação não conclui a visita", async () => {
    const { id } = await (await chamar("POST", "/visitas", { produtorId: 1, lat: -17.7923, lng: -50.9192 })).json();
    expect((await chamar("POST", `/visitas/${id}/retorno`, { data: "2026-12-20" })).status).toBe(422);
    await chamar("POST", `/visitas/${id}/confirmacao`, { nome: "José" });
    const r = await chamar("POST", `/visitas/${id}/retorno`, { data: "2026-12-20" });
    expect(r.status).toBe(200);
    expect((await r.json()).status).toBe("concluida");
  });
});
