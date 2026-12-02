import { afterEach, beforeEach, describe, expect, it } from "vitest";
import crypto from "node:crypto";
import { enviarFotoECair, enviarFotoEPerderResposta, esperar, iniciarApi, login, montarVisita, putFoto, putVisita } from "./ajuda";

let api: Awaited<ReturnType<typeof iniciarApi>>;
let token: string;

beforeEach(async () => {
  api = await iniciarApi({ latenciaMs: 2 });
  token = await login(api.url);
});
afterEach(() => api.fechar());

const fotosNoBanco = (uuidVisita: string) => {
  const { visitas, fotos } = api.db._inspecionar();
  const v = visitas.find((x) => x.uuid === uuidVisita)!;
  return fotos.filter((f) => f.visitaId === v.id);
};

describe("PUT /v2/visitas/:id/fotos/:fotoId — envio de fotos", () => {
  it("queda de conexão no meio da foto: nada é gravado e o reenvio completa sem duplicar", async () => {
    const v = montarVisita({ qtdFotos: 3 });
    expect((await putVisita(api.url, token, v.id, v.corpo)).status).toBe(201);

    // 1ª foto vai inteira.
    expect((await putFoto(api.url, token, v.id, v.fotos[0].id, v.fotos[0].conteudo)).status).toBe(201);
    // 2ª foto: o sinal cai com metade dos bytes enviados.
    await enviarFotoECair(api.porta, token, v.id, v.fotos[1].id, v.fotos[1].conteudo, 0.5);
    await esperar(50);

    expect(fotosNoBanco(v.id).map((f) => f.uuid)).toEqual([v.fotos[0].id]); // pedaço da 2ª foi descartado
    const estado = await (await fetch(`${api.url}/v2/visitas/${v.id}`, { headers: { Authorization: `Bearer ${token}` } })).json();
    expect(estado.status).toBe("aguardando_fotos");
    expect(estado.fotosPendentes.sort()).toEqual([v.fotos[1].id, v.fotos[2].id].sort());

    // Rede volta: o app reenvia só o que falta (e, por segurança, também a 1ª de novo).
    for (const f of v.fotos) {
      const r = await putFoto(api.url, token, v.id, f.id, f.conteudo);
      expect([200, 201]).toContain(r.status);
    }
    const gravadas = fotosNoBanco(v.id);
    expect(gravadas).toHaveLength(3);
    expect(new Set(gravadas.map((f) => f.uuid)).size).toBe(3);
    for (const f of v.fotos) expect(gravadas.find((g) => g.uuid === f.id)!.conteudo!.equals(f.conteudo)).toBe(true);
    const final = await (await fetch(`${api.url}/v2/visitas/${v.id}`, { headers: { Authorization: `Bearer ${token}` } })).json();
    expect(final.status).toBe("concluida");
  });

  it("servidor gravou mas a resposta se perdeu: o reenvio devolve 200 e não duplica", async () => {
    const v = montarVisita({ qtdFotos: 1 });
    await putVisita(api.url, token, v.id, v.corpo);
    await enviarFotoEPerderResposta(api.porta, token, v.id, v.fotos[0].id, v.fotos[0].conteudo);
    await esperar(50);
    const r = await putFoto(api.url, token, v.id, v.fotos[0].id, v.fotos[0].conteudo);
    expect(r.status).toBe(200);
    expect(r.corpo.reenvio).toBe(true);
    expect(fotosNoBanco(v.id)).toHaveLength(1);
  });

  it("foto corrompida ou truncada no caminho (hash não confere) é recusada e não gravada", async () => {
    const v = montarVisita({ qtdFotos: 1 });
    await putVisita(api.url, token, v.id, v.corpo);
    const truncada = v.fotos[0].conteudo.subarray(0, 1000);
    const r = await putFoto(api.url, token, v.id, v.fotos[0].id, truncada);
    expect(r.status).toBe(422);
    expect(r.corpo.erro).toBe("conteudo_corrompido");
    expect(fotosNoBanco(v.id)).toHaveLength(0);
  });

  it("10 reenvios simultâneos da mesma foto gravam uma vez", async () => {
    const v = montarVisita({ qtdFotos: 1 });
    await putVisita(api.url, token, v.id, v.corpo);
    const rs = await Promise.all(Array.from({ length: 10 }, () => putFoto(api.url, token, v.id, v.fotos[0].id, v.fotos[0].conteudo)));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    expect(rs.filter((r) => r.status === 200)).toHaveLength(9);
    expect(fotosNoBanco(v.id)).toHaveLength(1);
  });

  it("foto não declarada na visita, visita de outro consultor ou foto grande demais são recusadas", async () => {
    const v = montarVisita({ qtdFotos: 1 });
    await putVisita(api.url, token, v.id, v.corpo);
    expect((await putFoto(api.url, token, v.id, crypto.randomUUID(), Buffer.from("x"))).status).toBe(404);
    const tokenBruno = await login(api.url, "bruno.lima@exemplo.com");
    expect((await putFoto(api.url, tokenBruno, v.id, v.fotos[0].id, v.fotos[0].conteudo)).status).toBe(404);
    const enorme = Buffer.alloc(6 * 1024 * 1024, 1);
    const r = await fetch(`${api.url}/v2/visitas/${v.id}/fotos/${v.fotos[0].id}`, { method: "PUT", headers: { "Content-Type": "image/jpeg", Authorization: `Bearer ${token}` }, body: enorme });
    expect(r.status).toBe(413);
    expect(fotosNoBanco(v.id)).toHaveLength(0);
  });

  it("foto antes da visita existir no servidor devolve 404 (o app reenvia a visita primeiro)", async () => {
    const v = montarVisita({ qtdFotos: 1 });
    expect((await putFoto(api.url, token, v.id, v.fotos[0].id, v.fotos[0].conteudo)).status).toBe(404);
  });
});
