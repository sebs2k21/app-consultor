// Fila de envio das visitas para a API (contrato v2).
//
// Princípios:
//  1. A visita já está inteira no aparelho antes de qualquer envio (offline-first). A rede só
//     transporta; nunca é condição para o consultor avançar.
//  2. Toda chamada é idempotente (UUID gerado no aparelho), então reenviar é sempre seguro:
//     "na dúvida, reenvia". Isso cobre resposta perdida, app fechado no meio e dois disparos
//     simultâneos (primeiro plano + tarefa em segundo plano).
//  3. Progresso é gravado a cada passo (visita aceita, cada foto aceita). Se a conexão cair na
//     3ª foto, o próximo ciclo começa da 3ª.
//  4. Erros de rede/5xx -> nova tentativa com espera exponencial. Recusa de regra (4xx) ->
//     "com_erro", visível ao consultor, sem insistir em loop.
import { montarCorpoVisita, type CorpoVisitaV2 } from "./contrato";
import type { FotoLocal, Sinalizacao, VisitaLocal } from "./tipos";

export type RespostaHttp = { status: number; corpo: any };

export class ErroDeRede extends Error {
  constructor(
    mensagem: string,
    readonly tipo: "sem_rede" | "timeout" = "sem_rede",
  ) {
    super(mensagem);
    this.name = "ErroDeRede";
  }
}

export interface TransporteSincronizacao {
  /** PUT /v2/visitas/:id. Lança ErroDeRede se não houver resposta. */
  enviarVisita(id: string, corpo: CorpoVisitaV2, tentativa: number): Promise<RespostaHttp>;
  /** PUT /v2/visitas/:id/fotos/:fotoId com o binário. Lança ErroDeRede se não houver resposta. */
  enviarFoto(visitaId: string, foto: FotoLocal): Promise<RespostaHttp>;
}

export interface RepositorioSincronizacao {
  /** Visitas finalizadas do consultor que estão na fila (pendente/enviando) e cuja espera já passou. */
  listarParaSincronizar(consultorId: number, agora: Date, ignorarEspera: boolean): Promise<VisitaLocal[]>;
  fotosDaVisita(visitaId: string): Promise<FotoLocal[]>;
  atualizarVisita(id: string, campos: Partial<VisitaLocal>): Promise<void>;
  marcarFotoEnviada(fotoId: string): Promise<void>;
  /** Chamado quando a visita fica sincronizada (ex.: apagar os arquivos de foto — RN11). */
  aoSincronizar?(visitaId: string): Promise<void>;
}

export type DesfechoVisita = "sincronizada" | "nova_tentativa" | "sem_rede" | "rejeitada" | "sem_autenticacao";

export type ResultadoSincronizacao = {
  processadas: number;
  sincronizadas: number;
  novasTentativas: number;
  rejeitadas: number;
  interrompida: null | "sem_rede" | "sem_autenticacao";
};

export const ESPERA_BASE_MS = 15_000;
export const ESPERA_MAXIMA_MS = 15 * 60_000;

/** Espera exponencial com "jitter" (metade fixa + metade aleatória) para não sincronizar todos os aparelhos ao mesmo tempo. */
export function calcularEspera(tentativas: number, aleatorio: () => number = Math.random) {
  const teto = Math.min(ESPERA_MAXIMA_MS, ESPERA_BASE_MS * 2 ** Math.max(0, tentativas - 1));
  return Math.round(teto / 2 + (teto / 2) * aleatorio());
}

function mensagemDeRecusa(r: RespostaHttp): string {
  const c = r.corpo || {};
  if (Array.isArray(c.erros) && c.erros.length) return c.erros.map((e: any) => e.mensagem).join("; ");
  if (Array.isArray(c.detalhes) && c.detalhes.length) return c.detalhes.map((e: any) => `${e.campo}: ${e.mensagem}`).join("; ");
  if (c.erro === "conflito_conteudo_diferente") return "O servidor já tem esta visita com outro conteúdo. Fale com o suporte.";
  return c.mensagem || c.erro || `HTTP ${r.status}`;
}

const ehSucesso = (s: number) => s === 200 || s === 201;
const ehTransitorio = (s: number) => s === 408 || s === 425 || s === 429 || s >= 500;

export type DependenciasMotor = {
  repo: RepositorioSincronizacao;
  transporte: TransporteSincronizacao;
  consultorId: () => number | null;
  agora?: () => Date;
  aleatorio?: () => number;
  aoMudar?: () => void;
};

export function criarMotorSincronizacao(deps: DependenciasMotor) {
  const agora = deps.agora ?? (() => new Date());
  const aleatorio = deps.aleatorio ?? Math.random;
  const avisar = () => deps.aoMudar?.();
  let emAndamento: Promise<ResultadoSincronizacao> | null = null;

  async function agendarNovaTentativa(v: VisitaLocal, motivo: string): Promise<void> {
    const tentativas = v.tentativas + 1;
    const proxima = new Date(agora().getTime() + calcularEspera(tentativas, aleatorio));
    await deps.repo.atualizarVisita(v.id, { estado: "pendente", tentativas, proximaTentativaEm: proxima.toISOString(), ultimoErro: motivo });
  }

  async function tratarResposta(v: VisitaLocal, r: RespostaHttp): Promise<DesfechoVisita> {
    if (r.status === 401) {
      // Token expirou: a visita continua guardada e na fila; volta a enviar depois do login.
      await deps.repo.atualizarVisita(v.id, { estado: "pendente", ultimoErro: "Entre na sua conta novamente para enviar." });
      return "sem_autenticacao";
    }
    if (ehTransitorio(r.status)) {
      await agendarNovaTentativa(v, `Servidor indisponível (HTTP ${r.status}). Nova tentativa automática.`);
      return "nova_tentativa";
    }
    // 400/409/413/422: o servidor recusou o conteúdo. Repetir não resolve.
    await deps.repo.atualizarVisita(v.id, { estado: "com_erro", tentativas: v.tentativas + 1, proximaTentativaEm: null, ultimoErro: mensagemDeRecusa(r) });
    return "rejeitada";
  }

  async function sincronizarVisita(v: VisitaLocal): Promise<DesfechoVisita> {
    await deps.repo.atualizarVisita(v.id, { estado: "enviando" });
    avisar();
    try {
      const fotos = await deps.repo.fotosDaVisita(v.id);
      let pendentesNoServidor: Set<string> | null = null;

      // Passo 1: a visita (dados + lista de fotos que virão).
      if (!v.visitaEnviada) {
        const r = await deps.transporte.enviarVisita(v.id, montarCorpoVisita(v, fotos), v.tentativas + 1);
        if (!ehSucesso(r.status)) return await tratarResposta(v, r);
        pendentesNoServidor = new Set<string>(Array.isArray(r.corpo?.fotosPendentes) ? r.corpo.fotosPendentes : fotos.map((f) => f.id));
        const sinalizacoes: Sinalizacao[] = Array.isArray(r.corpo?.sinalizacoes) ? r.corpo.sinalizacoes : [];
        await deps.repo.atualizarVisita(v.id, { visitaEnviada: true, sinalizacoes });
        avisar();
      }

      // Passo 2: uma foto por vez. Cada foto aceita fica marcada; uma queda perde no máximo a foto em curso.
      for (const f of fotos) {
        if (f.enviada) continue;
        if (pendentesNoServidor && !pendentesNoServidor.has(f.id)) {
          await deps.repo.marcarFotoEnviada(f.id); // servidor já tinha (ex.: resposta anterior perdida)
          continue;
        }
        const r = await deps.transporte.enviarFoto(v.id, f);
        if (ehSucesso(r.status)) {
          await deps.repo.marcarFotoEnviada(f.id);
          avisar();
          continue;
        }
        if (r.status === 404) {
          // Servidor não conhece a visita/foto: reenvia a visita no próximo ciclo.
          await deps.repo.atualizarVisita(v.id, { visitaEnviada: false });
          await agendarNovaTentativa(v, "Servidor não reconheceu a visita; será reenviada.");
          return "nova_tentativa";
        }
        if (r.status === 422 && r.corpo?.erro === "conteudo_corrompido" && v.tentativas < 5) {
          await agendarNovaTentativa(v, "Foto chegou incompleta; será reenviada.");
          return "nova_tentativa";
        }
        return await tratarResposta(v, r);
      }

      await deps.repo.atualizarVisita(v.id, { estado: "sincronizada", sincronizadaEm: agora().toISOString(), proximaTentativaEm: null, ultimoErro: null });
      await deps.repo.aoSincronizar?.(v.id);
      return "sincronizada";
    } catch (e) {
      if (e instanceof ErroDeRede) {
        await agendarNovaTentativa(v, e.tipo === "timeout" ? "Conexão lenta: o envio não terminou. Nova tentativa automática." : "Sem conexão com o servidor. Nova tentativa automática."); // vale para sem sinal e para servidor fora do ar
        return "sem_rede";
      }
      await agendarNovaTentativa(v, `Erro inesperado: ${(e as Error).message}`);
      return "nova_tentativa";
    } finally {
      avisar();
    }
  }

  async function executar(ignorarEspera: boolean): Promise<ResultadoSincronizacao> {
    const resultado: ResultadoSincronizacao = { processadas: 0, sincronizadas: 0, novasTentativas: 0, rejeitadas: 0, interrompida: null };
    const consultor = deps.consultorId();
    if (!consultor) return { ...resultado, interrompida: "sem_autenticacao" };
    const fila = await deps.repo.listarParaSincronizar(consultor, agora(), ignorarEspera);
    for (const v of fila) {
      resultado.processadas++;
      const d = await sincronizarVisita(v);
      if (d === "sincronizada") resultado.sincronizadas++;
      else if (d === "rejeitada") resultado.rejeitadas++;
      else resultado.novasTentativas++;
      if (d === "sem_autenticacao" || d === "sem_rede") {
        // Sem rede/sem login: as próximas visitas falhariam igual. Para e espera o próximo gatilho.
        resultado.interrompida = d;
        break;
      }
    }
    return resultado;
  }

  return {
    /**
     * Processa a fila. Chamadas concorrentes reaproveitam a execução em curso (uma de cada vez
     * neste processo). Mesmo se dois processos enviarem juntos, o servidor não duplica.
     */
    sincronizar(opcoes: { ignorarEspera?: boolean } = {}): Promise<ResultadoSincronizacao> {
      if (!emAndamento) {
        emAndamento = executar(!!opcoes.ignorarEspera).finally(() => {
          emAndamento = null;
        });
      }
      return emAndamento;
    },
    get ocupado() {
      return emAndamento !== null;
    },
  };
}

export type MotorSincronizacao = ReturnType<typeof criarMotorSincronizacao>;
