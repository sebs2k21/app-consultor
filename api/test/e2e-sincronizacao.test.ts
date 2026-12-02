// Ponta a ponta: o MESMO motor de sincronização usado no app (mobile/src/nucleo) conversando
// com a API real por HTTP, com falhas de rede de verdade (socket derrubado no meio da foto,
// resposta perdida depois do servidor gravar, aparelho em modo avião).
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import crypto from "node:crypto";
import { criarMotorSincronizacao, ErroDeRede, type RespostaHttp, type TransporteSincronizacao } from "../../mobile/src/nucleo/motorSincronizacao";
import { RepositorioMemoria } from "../../mobile/src/nucleo/repositorioMemoria";
import type { CorpoVisitaV2 } from "../../mobile/src/nucleo/contrato";
import type { FotoLocal } from "../../mobile/src/nucleo/tipos";
import { visitaFinalizada } from "../../mobile/src/nucleo/__tests__/fabricas";
import { enviarFotoECair, iniciarApi, login, sha256 } from "./ajuda";

/** Transporte HTTP do app reproduzido no Node, com botões para simular a fazenda. */
class TransporteDeTeste implements TransporteSincronizacao {
  modoAviao = false;
  cairNaFoto: number | null = null; // derruba o socket no meio da N-ésima foto enviada
  perderRespostaDaVisita = false;
  fotosEnviadas = 0;
  constructor(
    private url: string,
    private porta: number,
    private token: string,
    private arquivos: Map<string, Buffer>,
  ) {}

  async enviarVisita(id: string, corpo: CorpoVisitaV2, tentativa: number): Promise<RespostaHttp> {
    if (this.modoAviao) throw new ErroDeRede("modo avião");
    const r = await fetch(`${this.url}/v2/visitas/${id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.token}` },
      body: JSON.stringify({ ...corpo, app: { versao: "3.5.0", plataforma: "android", tentativa } }),
    });
    if (this.perderRespostaDaVisita) {
      this.perderRespostaDaVisita = false;
      await r.body?.cancel();
      throw new ErroDeRede("timeout esperando resposta", "timeout");
    }
    return { status: r.status, corpo: await r.json() };
  }

  async enviarFoto(visitaId: string, foto: FotoLocal): Promise<RespostaHttp> {
    if (this.modoAviao) throw new ErroDeRede("modo avião");
    const conteudo = this.arquivos.get(foto.arquivo)!;
    this.fotosEnviadas++;
    if (this.cairNaFoto === this.fotosEnviadas) {
      await enviarFotoECair(this.porta, this.token, visitaId, foto.id, conteudo, 0.6);
      throw new ErroDeRede("conexão caiu durante o envio da foto", "timeout");
    }
    const r = await fetch(`${this.url}/v2/visitas/${visitaId}/fotos/${foto.id}`, {
      method: "PUT",
      headers: { "Content-Type": "image/jpeg", Authorization: `Bearer ${this.token}` },
      body: new Uint8Array(conteudo),
    });
    return { status: r.status, corpo: await r.json() };
  }
}

let api: Awaited<ReturnType<typeof iniciarApi>>;
let repo: RepositorioMemoria;
let transporte: TransporteDeTeste;
let arquivos: Map<string, Buffer>;

beforeEach(async () => {
  api = await iniciarApi({ latenciaMs: 2 });
  const token = await login(api.url);
  repo = new RepositorioMemoria();
  arquivos = new Map();
  transporte = new TransporteDeTeste(api.url, api.porta, token, arquivos);
});
afterEach(() => api.fechar());

const motor = () => criarMotorSincronizacao({ repo, transporte, consultorId: () => 1 });

/** Visita feita inteira no aparelho (o que o consultor registra em modo avião). */
function registrarVisitaNoAparelho(qtdFotos = 3) {
  const { visita, fotos } = visitaFinalizada({ qtdFotos });
  repo.salvarVisita(visita);
  for (const f of fotos) {
    const conteudo = crypto.randomBytes(150_000); // ~ foto comprimida
    arquivos.set(f.arquivo, conteudo);
    repo.salvarFoto({ ...f, arquivo: f.arquivo, tamanhoBytes: conteudo.length, sha256: sha256(conteudo) });
  }
  return { visita, fotos };
}

function noServidor(uuid: string) {
  const { visitas, fotos, recomendacoes } = api.db._inspecionar();
  const v = visitas.filter((x) => x.uuid === uuid);
  const id = v[0]?.id;
  return { visitas: v, fotos: fotos.filter((f) => f.visitaId === id), recomendacoes: recomendacoes.filter((r) => r.visitaId === id) };
}

describe("sincronização ponta a ponta com a API real", () => {
  it("visita feita em modo avião é enviada sozinha quando a rede volta", async () => {
    const { visita } = registrarVisitaNoAparelho(3);
    transporte.modoAviao = true;
    expect((await motor().sincronizar()).interrompida).toBe("sem_rede");
    expect(noServidor(visita.id).visitas).toHaveLength(0);
    expect(repo.visita(visita.id).estado).toBe("pendente");

    transporte.modoAviao = false; // gatilho "rede voltou"
    const r = await motor().sincronizar({ ignorarEspera: true });
    expect(r.sincronizadas).toBe(1);
    const s = noServidor(visita.id);
    expect(s.visitas).toHaveLength(1);
    expect(s.visitas[0].status).toBe("concluida");
    expect(s.visitas[0].checkinEm).toBe(visita.checkin!.em); // RN02
    expect(s.fotos).toHaveLength(3);
    expect(s.recomendacoes).toHaveLength(1);
    expect(repo.visita(visita.id).estado).toBe("sincronizada");
  });

  it("queda de conexão durante o envio das fotos: retoma e conclui sem foto duplicada ou corrompida", async () => {
    const { visita, fotos } = registrarVisitaNoAparelho(4);
    transporte.cairNaFoto = 2; // socket real derrubado com 60% da 2ª foto enviada
    const r1 = await motor().sincronizar();
    expect(r1.interrompida).toBe("sem_rede");
    let s = noServidor(visita.id);
    expect(s.visitas[0].status).toBe("aguardando_fotos");
    expect(s.fotos.map((f) => f.uuid)).toEqual([fotos[0].id]);

    const r2 = await motor().sincronizar({ ignorarEspera: true });
    expect(r2.sincronizadas).toBe(1);
    s = noServidor(visita.id);
    expect(s.visitas).toHaveLength(1);
    expect(s.visitas[0].status).toBe("concluida");
    expect(s.fotos).toHaveLength(4);
    expect(new Set(s.fotos.map((f) => f.uuid)).size).toBe(4);
    for (const f of s.fotos) {
      const local = [...repo.fotos.values()].find((x) => x.id === f.uuid)!;
      expect(sha256(f.conteudo!)).toBe(local.sha256); // conteúdo íntegro
    }
  });

  it("reenvio da mesma visita: resposta do servidor perdida e reenvios repetidos não duplicam nada", async () => {
    const { visita } = registrarVisitaNoAparelho(2);
    transporte.perderRespostaDaVisita = true; // servidor grava, app recebe timeout
    await motor().sincronizar();
    expect(noServidor(visita.id).visitas).toHaveLength(1);
    expect(repo.visita(visita.id).visitaEnviada).toBe(false);

    await motor().sincronizar({ ignorarEspera: true });
    // Força o app a reenviar TUDO mais 3 vezes (ex.: reinstalação, bug, duas tarefas em paralelo).
    for (let i = 0; i < 3; i++) {
      await repo.atualizarVisita(visita.id, { estado: "pendente", visitaEnviada: false });
      for (const f of repo.fotos.values()) f.enviada = false;
      await motor().sincronizar({ ignorarEspera: true });
    }
    const s = noServidor(visita.id);
    expect(s.visitas).toHaveLength(1);
    expect(s.fotos).toHaveLength(2);
    expect(s.recomendacoes).toHaveLength(1);
    expect(api.db._inspecionar().historicoRetorno.filter((h) => h.visitaId === s.visitas[0].id)).toHaveLength(1);
  });

  it("várias visitas na fila: as feitas offline durante o dia sobem em ordem quando a rede volta", async () => {
    transporte.modoAviao = true;
    const ids = [registrarVisitaNoAparelho(1), registrarVisitaNoAparelho(2), registrarVisitaNoAparelho(1)].map((x) => x.visita.id);
    await motor().sincronizar();
    transporte.modoAviao = false;
    const r = await motor().sincronizar({ ignorarEspera: true });
    expect(r.sincronizadas).toBe(3);
    for (const id of ids) expect(noServidor(id).visitas[0].status).toBe("concluida");
  });
});
