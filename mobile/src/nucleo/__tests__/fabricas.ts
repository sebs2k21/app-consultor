/// <reference types="node" />
import { randomUUID } from "node:crypto";
import { isoLocal, somarDias } from "../datas";
import type { CorpoVisitaV2 } from "../contrato";
import { ErroDeRede, type RespostaHttp, type TransporteSincronizacao } from "../motorSincronizacao";
import type { FotoLocal, VisitaLocal } from "../tipos";

export function visitaFinalizada(opcoes: { consultorId?: number; qtdFotos?: number; finalizadaEm?: string } = {}) {
  const em = isoLocal(new Date(Date.now() - 2 * 3600_000));
  const id = randomUUID();
  const visita: VisitaLocal = {
    id,
    consultorId: opcoes.consultorId ?? 1,
    produtorId: 1,
    produtorNome: "José Carvalho",
    fazenda: "Fazenda Boa Vista",
    etapa: 5,
    estado: "pendente",
    checkin: { em, lat: -17.7925, lng: -50.9195, precisaoM: 8, distanciaSedeKm: 0.03 },
    checklist: { cultura: "soja", estadio: "R1", ocorrencias: [{ id: randomUUID(), tipo: "praga", nome: "Lagarta", nivel: "medio" }] },
    recomendacoes: [{ id: randomUUID(), produtoId: 1, produtoNome: "Fungicida Alfa 250 EC", unidade: "L/ha", dose: 0.5, observacao: "" }],
    confirmacao: { nome: "José Carvalho", em },
    retorno: { data: somarDias(em.slice(0, 10), 15) },
    criadaEm: em,
    finalizadaEm: opcoes.finalizadaEm ?? em,
    visitaEnviada: false,
    tentativas: 0,
    proximaTentativaEm: null,
    ultimoErro: null,
    sincronizadaEm: null,
    sinalizacoes: [],
  };
  const fotos: FotoLocal[] = Array.from({ length: opcoes.qtdFotos ?? 3 }, (_, i) => ({
    id: randomUUID(),
    visitaId: id,
    ocorrenciaId: null,
    arquivo: `file:///fotos/${id}-${i}.jpg`,
    tiradaEm: em.replace(/:\d{2}\./, `:${String(10 + i).padStart(2, "0")}.`),
    lat: -17.7925,
    lng: -50.9195,
    tamanhoBytes: 1000 + i,
    sha256: "a".repeat(63) + String(i),
    enviada: false,
  }));
  return { visita, fotos };
}

type Falha = "sem_rede" | "timeout_depois_de_gravar" | RespostaHttp;

/** Servidor falso com a mesma semântica de idempotência da API v2. */
export class ServidorFalso implements TransporteSincronizacao {
  visitas = new Map<string, string>(); // id -> JSON do corpo
  fotos = new Map<string, string>(); // fotoId -> visitaId
  declaradas = new Map<string, string[]>();
  chamadas: string[] = [];
  falhasVisita: Falha[] = [];
  falhasFoto: Falha[] = [];
  offline = false;

  async enviarVisita(id: string, corpo: CorpoVisitaV2): Promise<RespostaHttp> {
    this.chamadas.push(`visita:${id}`);
    if (this.offline) throw new ErroDeRede("offline");
    const falha = this.falhasVisita.shift();
    if (falha === "sem_rede") throw new ErroDeRede("sem rede");
    if (falha && typeof falha === "object") return falha;
    const json = JSON.stringify(corpo);
    let resposta: RespostaHttp;
    if (this.visitas.has(id)) {
      resposta = this.visitas.get(id) === json ? { status: 200, corpo: { id, fotosPendentes: this.pendentes(id), reenvio: true } } : { status: 409, corpo: { erro: "conflito_conteudo_diferente" } };
    } else {
      this.visitas.set(id, json);
      this.declaradas.set(id, corpo.fotos.map((f) => f.id));
      resposta = { status: 201, corpo: { id, fotosPendentes: this.pendentes(id), sinalizacoes: [] } };
    }
    if (falha === "timeout_depois_de_gravar") throw new ErroDeRede("timeout", "timeout");
    return resposta;
  }

  async enviarFoto(visitaId: string, foto: FotoLocal): Promise<RespostaHttp> {
    this.chamadas.push(`foto:${foto.id}`);
    if (this.offline) throw new ErroDeRede("offline");
    const falha = this.falhasFoto.shift();
    if (falha === "sem_rede") throw new ErroDeRede("caiu no meio do envio", "timeout");
    if (falha && typeof falha === "object") return falha;
    if (!this.visitas.has(visitaId) || !this.declaradas.get(visitaId)!.includes(foto.id)) return { status: 404, corpo: { erro: "foto_nao_declarada" } };
    const nova = !this.fotos.has(foto.id);
    this.fotos.set(foto.id, visitaId);
    if (falha === "timeout_depois_de_gravar") throw new ErroDeRede("timeout", "timeout");
    return { status: nova ? 201 : 200, corpo: { fotoId: foto.id } };
  }

  pendentes(id: string) {
    return (this.declaradas.get(id) ?? []).filter((f) => !this.fotos.has(f));
  }
}
