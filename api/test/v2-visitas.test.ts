import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { iniciarApi, isoBrasilia, login, montarVisita, putFoto, putVisita, somarDias } from "./ajuda";

let api: Awaited<ReturnType<typeof iniciarApi>>;
let token: string;

beforeEach(async () => {
  api = await iniciarApi({ latenciaMs: 3 });
  token = await login(api.url);
});
afterEach(() => api.fechar());

const visitasNoBanco = () => api.db._inspecionar().visitas.filter((v) => v.origem === "v2");

describe("PUT /v2/visitas/:id — reenvio da mesma visita (RN09)", () => {
  it("cria na primeira vez e devolve 201 com as fotos pendentes", async () => {
    const v = montarVisita();
    const r = await putVisita(api.url, token, v.id, v.corpo);
    expect(r.status).toBe(201);
    expect(r.corpo.id).toBe(v.id);
    expect(r.corpo.status).toBe("aguardando_fotos");
    expect(r.corpo.fotosPendentes.sort()).toEqual(v.fotos.map((f) => f.id).sort());
  });

  it("reenviar a mesma visita 5 vezes não duplica visita, recomendações nem histórico", async () => {
    const v = montarVisita();
    const primeira = await putVisita(api.url, token, v.id, v.corpo);
    expect(primeira.status).toBe(201);
    for (let i = 0; i < 5; i++) {
      const r = await putVisita(api.url, token, v.id, v.corpo);
      expect(r.status).toBe(200);
      expect(r.corpo.reenvio).toBe(true);
      expect(r.corpo.id).toBe(v.id);
    }
    const { visitas, recomendacoes, historicoRetorno } = api.db._inspecionar();
    const salvas = visitas.filter((x) => x.uuid === v.id);
    expect(salvas).toHaveLength(1);
    expect(recomendacoes.filter((r) => r.visitaId === salvas[0].id)).toHaveLength(2);
    expect(historicoRetorno.filter((h) => h.visitaId === salvas[0].id)).toHaveLength(1);
  });

  it("10 reenvios simultâneos (app em primeiro plano + tarefa em segundo plano) criam um único registro", async () => {
    const v = montarVisita();
    const respostas = await Promise.all(Array.from({ length: 10 }, () => putVisita(api.url, token, v.id, v.corpo)));
    const status = respostas.map((r) => r.status).sort();
    expect(status.filter((s) => s === 201)).toHaveLength(1);
    expect(status.filter((s) => s === 200)).toHaveLength(9);
    expect(visitasNoBanco().filter((x) => x.uuid === v.id)).toHaveLength(1);
    const id = visitasNoBanco().find((x) => x.uuid === v.id)!.id;
    expect(api.db._inspecionar().recomendacoes.filter((r) => r.visitaId === id)).toHaveLength(2);
  });

  it("o mesmo id com conteúdo diferente é recusado (409) e não sobrescreve", async () => {
    const v = montarVisita();
    await putVisita(api.url, token, v.id, v.corpo);
    const alterado = { ...v.corpo, confirmacao: { ...v.corpo.confirmacao, nome: "Outra pessoa" } };
    const r = await putVisita(api.url, token, v.id, alterado);
    expect(r.status).toBe(409);
    expect(r.corpo.erro).toBe("conflito_conteudo_diferente");
    expect(visitasNoBanco().find((x) => x.uuid === v.id)!.confirmadoPor).toBe("José Carvalho");
  });

  it("outro consultor não consegue ler nem reaproveitar o id", async () => {
    const v = montarVisita();
    await putVisita(api.url, token, v.id, v.corpo);
    const tokenBruno = await login(api.url, "bruno.lima@exemplo.com");
    const r = await putVisita(api.url, tokenBruno, v.id, v.corpo);
    expect(r.status).toBe(409);
    const get = await fetch(`${api.url}/v2/visitas/${v.id}`, { headers: { Authorization: `Bearer ${tokenBruno}` } });
    expect(get.status).toBe(404);
  });

  it("recusa id que não é UUID e corpo malformado (400)", async () => {
    const v = montarVisita();
    expect((await putVisita(api.url, token, "123", v.corpo)).status).toBe(400);
    const r = await putVisita(api.url, token, v.id, { ...v.corpo, checkin: { em: "ontem" } });
    expect(r.status).toBe(400);
    expect(r.corpo.erro).toBe("dados_invalidos");
  });
});

describe("Regras de negócio no contrato v2", () => {
  it("RN02/RN10: guarda a hora do check-in do aparelho e sinaliza envio após 72 h", async () => {
    const quatroDiasAtras = new Date(Date.now() - 4 * 24 * 3600_000);
    const v = montarVisita({ checkin: quatroDiasAtras });
    const r = await putVisita(api.url, token, v.id, v.corpo);
    expect(r.status).toBe(201);
    expect(r.corpo.checkinEm).toBe(v.corpo.checkin.em);
    expect(r.corpo.sinalizacoes.map((s: any) => s.tipo)).toContain("sincronizacao_atrasada");
  });

  it("RN08: o prazo do retorno conta da data da visita, não da sincronização", async () => {
    // Visita de 5 dias atrás com retorno 3 dias depois dela: já passou hoje, mas é válida.
    const v = montarVisita({ checkin: new Date(Date.now() - 5 * 24 * 3600_000), retornoEmDias: 3 });
    expect((await putVisita(api.url, token, v.id, v.corpo)).status).toBe(201);
  });

  it("RN08: retorno no mesmo dia ou além de 90 dias é recusado", async () => {
    for (const dias of [0, 91]) {
      const v = montarVisita({ retornoEmDias: dias });
      const r = await putVisita(api.url, token, v.id, v.corpo);
      expect(r.status).toBe(422);
      expect(r.corpo.erros[0].regra).toBe("RN08");
    }
  });

  it("RN03: check-in longe da sede é aceito e sinalizado (não bloqueia)", async () => {
    const v = montarVisita();
    v.corpo.checkin.lat = -18.5;
    const r = await putVisita(api.url, token, v.id, v.corpo);
    expect(r.status).toBe(201);
    expect(r.corpo.sinalizacoes.map((s: any) => s.tipo)).toContain("checkin_fora_do_raio");
  });

  it("RN01: check-in sem GPS é aceito e sinalizado", async () => {
    const v = montarVisita();
    (v.corpo.checkin as any).lat = null;
    (v.corpo.checkin as any).lng = null;
    const r = await putVisita(api.url, token, v.id, v.corpo);
    expect(r.status).toBe(201);
    expect(r.corpo.sinalizacoes.map((s: any) => s.tipo)).toContain("checkin_sem_localizacao");
  });

  it("RN04: ocorrência de nível alto com menos de 2 fotos é recusada", async () => {
    const v = montarVisita({ ocorrenciaAlta: true });
    v.corpo.fotos[1].ocorrenciaId = null; // só 1 foto da ocorrência alta
    const r = await putVisita(api.url, token, v.id, v.corpo);
    expect(r.status).toBe(422);
    expect(r.corpo.erros.map((e: any) => e.regra)).toContain("RN04");
    const ok = montarVisita({ ocorrenciaAlta: true });
    expect((await putVisita(api.url, token, ok.id, ok.corpo)).status).toBe(201);
  });

  it("RN05: sem fotos ou com mais de 10 fotos é recusada", async () => {
    for (const qtd of [0, 11]) {
      const v = montarVisita({ qtdFotos: qtd });
      const r = await putVisita(api.url, token, v.id, v.corpo);
      expect(r.status).toBe(422);
      expect(r.corpo.erros.map((e: any) => e.regra)).toContain("RN05");
    }
  });

  it("RN06: produto descontinuado depois da visita é aceito e sinalizado; produto inexistente é recusado", async () => {
    const v = montarVisita();
    await api.db.definirProdutoAtivo(2, false);
    const r = await putVisita(api.url, token, v.id, v.corpo);
    expect(r.status).toBe(201);
    expect(r.corpo.sinalizacoes.map((s: any) => s.tipo)).toContain("produto_inativo");
    const rec = api.db._inspecionar().recomendacoes.find((x) => x.uuid === v.corpo.recomendacoes[1].id)!;
    expect(rec.produtoInativo).toBe(true);

    const w = montarVisita();
    w.corpo.recomendacoes[0].produtoId = 999;
    const r2 = await putVisita(api.url, token, w.id, w.corpo);
    expect(r2.status).toBe(422);
    expect(r2.corpo.erros[0].regra).toBe("RN06");
  });

  it("RN07: sem o nome de quem acompanhou não conclui", async () => {
    const v = montarVisita();
    v.corpo.confirmacao.nome = "  ";
    const r = await putVisita(api.url, token, v.id, v.corpo);
    expect(r.status).toBe(422);
    expect(r.corpo.erros[0].regra).toBe("RN07");
  });

  it("RN08: dois consultores para o mesmo produtor — vale a data mais próxima, em qualquer ordem de chegada", async () => {
    const hoje = isoBrasilia(new Date()).slice(0, 10);
    const ontem = new Date(Date.now() - 24 * 3600_000);

    async function cenario(ordem: "ana-primeiro" | "bruno-primeiro") {
      const local = await iniciarApi({ latenciaMs: 0 });
      const ta = await login(local.url);
      const tb = await login(local.url, "bruno.lima@exemplo.com");
      const ana = montarVisita({ produtorId: 3, checkin: ontem, retornoEmDias: 20 });
      const bruno = montarVisita({ produtorId: 3, retornoEmDias: 10 });
      const envios = ordem === "ana-primeiro" ? [[ta, ana], [tb, bruno]] : [[tb, bruno], [ta, ana]];
      for (const [t, v] of envios as [string, typeof ana][]) expect((await putVisita(local.url, t, v.id, v.corpo)).status).toBe(201);
      const produtor = local.db._inspecionar().produtores.find((p) => p.id === 3)!;
      const historico = await local.db.historicoRetornoDoProdutor(3);
      await local.fechar();
      return { proxima: produtor.proximaVisita, historico: historico.map((h) => h.dataSugerida).sort() };
    }
    const a = await cenario("ana-primeiro");
    const b = await cenario("bruno-primeiro");
    expect(a.proxima).toBe(somarDias(hoje, 10));
    expect(b).toEqual(a);
    expect(a.historico).toHaveLength(2); // a outra data fica no histórico
  });

  it("visita só fica concluída quando todas as fotos declaradas chegam", async () => {
    const v = montarVisita({ qtdFotos: 2 });
    await putVisita(api.url, token, v.id, v.corpo);
    const r1 = await putFoto(api.url, token, v.id, v.fotos[0].id, v.fotos[0].conteudo);
    expect(r1.corpo.visita.status).toBe("aguardando_fotos");
    const r2 = await putFoto(api.url, token, v.id, v.fotos[1].id, v.fotos[1].conteudo);
    expect(r2.corpo.visita.status).toBe("concluida");
    expect(r2.corpo.visita.fotosPendentes).toEqual([]);
  });

  it("histórico GET /v2/visitas não traz CPF nem conteúdo de fotos", async () => {
    const v = montarVisita();
    await putVisita(api.url, token, v.id, v.corpo);
    const r = await fetch(`${api.url}/v2/visitas`, { headers: { Authorization: `Bearer ${token}` } });
    const texto = await r.text();
    expect(r.status).toBe(200);
    expect(texto).not.toContain("123.456.789-00");
    expect(texto).not.toContain("conteudo");
    expect(JSON.parse(texto).some((x: any) => x.uuid === v.id)).toBe(true);
  });
});
