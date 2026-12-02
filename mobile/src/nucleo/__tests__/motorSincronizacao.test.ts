import { beforeEach, describe, expect, it } from "vitest";
import { calcularEspera, criarMotorSincronizacao, ESPERA_MAXIMA_MS } from "../motorSincronizacao";
import { RepositorioMemoria } from "../repositorioMemoria";
import { ServidorFalso, visitaFinalizada } from "./fabricas";

let repo: RepositorioMemoria;
let servidor: ServidorFalso;
let relogio: Date;
let consultor: number | null;
const motor = () => criarMotorSincronizacao({ repo, transporte: servidor, consultorId: () => consultor, agora: () => relogio, aleatorio: () => 0.5 });

function guardar(opcoes?: Parameters<typeof visitaFinalizada>[0]) {
  const { visita, fotos } = visitaFinalizada(opcoes);
  repo.salvarVisita(visita);
  fotos.forEach((f) => repo.salvarFoto(f));
  return { visita, fotos };
}

beforeEach(() => {
  repo = new RepositorioMemoria();
  servidor = new ServidorFalso();
  relogio = new Date();
  consultor = 1;
});

describe("fila de sincronização", () => {
  it("envia a visita e depois cada foto; fica sincronizada e libera as fotos do aparelho", async () => {
    const { visita, fotos } = guardar();
    const r = await motor().sincronizar();
    expect(r).toMatchObject({ processadas: 1, sincronizadas: 1, interrompida: null });
    expect(servidor.chamadas).toEqual([`visita:${visita.id}`, ...fotos.map((f) => `foto:${f.id}`)]);
    expect(repo.visita(visita.id).estado).toBe("sincronizada");
    expect(repo.sincronizadasRemovidas).toEqual([visita.id]);
  });

  it("modo avião: nada se perde, a visita fica pendente com nova tentativa agendada", async () => {
    const { visita } = guardar();
    servidor.offline = true;
    const r = await motor().sincronizar();
    expect(r.interrompida).toBe("sem_rede");
    const v = repo.visita(visita.id);
    expect(v.estado).toBe("pendente");
    expect(v.tentativas).toBe(1);
    expect(Date.parse(v.proximaTentativaEm!)).toBeGreaterThan(relogio.getTime());
    expect(v.ultimoErro).toMatch(/Sem conexão/);

    // Antes do prazo da espera, um gatilho comum não reenvia...
    servidor.offline = false;
    expect((await motor().sincronizar()).processadas).toBe(0);
    // ...mas "a rede voltou" (ignorarEspera) envia na hora.
    expect((await motor().sincronizar({ ignorarEspera: true })).sincronizadas).toBe(1);
    expect(servidor.visitas.size).toBe(1);
  });

  it("reenvio da mesma visita: resposta perdida no PUT não duplica no servidor", async () => {
    const { visita, fotos } = guardar();
    servidor.falhasVisita.push("timeout_depois_de_gravar"); // servidor gravou, app não soube
    await motor().sincronizar();
    expect(repo.visita(visita.id).visitaEnviada).toBe(false);
    await motor().sincronizar({ ignorarEspera: true });
    expect(servidor.visitas.size).toBe(1);
    expect(servidor.fotos.size).toBe(fotos.length);
    expect(servidor.chamadas.filter((c) => c === `visita:${visita.id}`)).toHaveLength(2);
    expect(repo.visita(visita.id).estado).toBe("sincronizada");
  });

  it("queda de conexão durante as fotos: retoma da foto que faltou, sem reenviar as já aceitas", async () => {
    const { visita, fotos } = guardar({ qtdFotos: 4 });
    // 1ª foto vai; a conexão cai no meio da 2ª.
    const original = servidor.enviarFoto.bind(servidor);
    let n = 0;
    servidor.enviarFoto = async (vid, f) => {
      if (++n === 2) servidor.falhasFoto.push("sem_rede");
      return original(vid, f);
    };
    const r1 = await motor().sincronizar();
    expect(r1.interrompida).toBe("sem_rede");
    expect(servidor.fotos.size).toBe(1);
    expect(repo.fotos.get(fotos[0].id)!.enviada).toBe(true);
    expect(repo.visita(visita.id).visitaEnviada).toBe(true);

    servidor.chamadas = [];
    const r2 = await motor().sincronizar({ ignorarEspera: true });
    expect(r2.sincronizadas).toBe(1);
    // Não reenviou a visita nem a 1ª foto.
    expect(servidor.chamadas).toEqual(fotos.slice(1).map((f) => `foto:${f.id}`));
    expect(servidor.fotos.size).toBe(4);
  });

  it("foto gravada mas resposta perdida: no reenvio o servidor responde 200 e nada duplica", async () => {
    const { visita, fotos } = guardar({ qtdFotos: 2 });
    servidor.falhasFoto.push("timeout_depois_de_gravar");
    await motor().sincronizar();
    expect(servidor.fotos.size).toBe(1);
    expect(repo.fotos.get(fotos[0].id)!.enviada).toBe(false);
    await motor().sincronizar({ ignorarEspera: true });
    expect(servidor.fotos.size).toBe(2);
    expect(repo.visita(visita.id).estado).toBe("sincronizada");
  });

  it("recusa por regra (422) vira 'com_erro' com a mensagem do servidor e não entra em loop", async () => {
    const { visita } = guardar();
    servidor.falhasVisita.push({ status: 422, corpo: { erro: "regra_violada", erros: [{ regra: "RN08", mensagem: "retorno deve estar entre X e Y" }] } });
    const r = await motor().sincronizar();
    expect(r.rejeitadas).toBe(1);
    const v = repo.visita(visita.id);
    expect(v.estado).toBe("com_erro");
    expect(v.ultimoErro).toBe("retorno deve estar entre X e Y");
    expect((await motor().sincronizar({ ignorarEspera: true })).processadas).toBe(0);
  });

  it("token expirado (401) pausa a fila sem gastar tentativa nem perder a visita", async () => {
    const a = guardar({ finalizadaEm: "2026-11-20T08:00:00.000-03:00" });
    guardar({ finalizadaEm: "2026-11-20T09:00:00.000-03:00" });
    servidor.falhasVisita.push({ status: 401, corpo: { erro: "nao_autenticado" } });
    const r = await motor().sincronizar();
    expect(r.interrompida).toBe("sem_autenticacao");
    expect(r.processadas).toBe(1);
    expect(repo.visita(a.visita.id)).toMatchObject({ estado: "pendente", tentativas: 0 });
  });

  it("erro 5xx: espera exponencial com teto", async () => {
    const { visita } = guardar();
    servidor.falhasVisita.push({ status: 500, corpo: {} }, { status: 503, corpo: {} });
    await motor().sincronizar();
    const espera1 = Date.parse(repo.visita(visita.id).proximaTentativaEm!) - relogio.getTime();
    relogio = new Date(relogio.getTime() + espera1 + 1);
    await motor().sincronizar();
    const espera2 = Date.parse(repo.visita(visita.id).proximaTentativaEm!) - relogio.getTime();
    expect(espera2).toBe(espera1 * 2);
    expect(calcularEspera(50, () => 1)).toBe(ESPERA_MAXIMA_MS);
  });

  it("dois gatilhos ao mesmo tempo executam uma única sincronização", async () => {
    const { visita } = guardar();
    const m = motor();
    const [r1, r2] = await Promise.all([m.sincronizar(), m.sincronizar()]);
    expect(r1).toBe(r2);
    expect(servidor.chamadas.filter((c) => c === `visita:${visita.id}`)).toHaveLength(1);
  });

  it("não envia visitas de outro consultor que ficaram no aparelho, nem rascunhos", async () => {
    guardar({ consultorId: 2 });
    const { visita } = guardar();
    repo.visitas.get(visita.id)!.estado = "rascunho";
    expect((await motor().sincronizar()).processadas).toBe(0);
    consultor = null;
    expect((await motor().sincronizar()).interrompida).toBe("sem_autenticacao");
  });

  it("servidor não reconhece a visita ao receber foto (404): reenvia a visita no ciclo seguinte", async () => {
    const { visita } = guardar({ qtdFotos: 1 });
    repo.visitas.get(visita.id)!.visitaEnviada = true; // ex.: base do servidor restaurada
    await motor().sincronizar();
    expect(repo.visita(visita.id).visitaEnviada).toBe(false);
    await motor().sincronizar({ ignorarEspera: true });
    expect(repo.visita(visita.id).estado).toBe("sincronizada");
  });

  it("visita interrompida no meio (app fechado em 'enviando') volta para a fila", async () => {
    const { visita } = guardar();
    repo.visitas.get(visita.id)!.estado = "enviando";
    expect((await motor().sincronizar()).sincronizadas).toBe(1);
  });
});
