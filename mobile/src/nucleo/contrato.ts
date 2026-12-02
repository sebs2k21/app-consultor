// Monta o corpo do PUT /v2/visitas/:id a partir da visita guardada no aparelho.
// O corpo é sempre o mesmo para a mesma visita: é isso que permite ao servidor reconhecer
// o reenvio (mesmo hash) e responder 200 em vez de criar outra.
import type { FotoLocal, VisitaLocal } from "./tipos";

export type CorpoVisitaV2 = {
  produtorId: number;
  checkin: { em: string; lat: number | null; lng: number | null; precisaoM: number | null };
  checklist: { cultura: string; estadio: string; ocorrencias: { id: string; tipo: string; nome: string; nivel: string }[] };
  fotos: { id: string; ocorrenciaId: string | null; tiradaEm: string; lat: number | null; lng: number | null; tamanhoBytes: number; sha256: string }[];
  recomendacoes: { id: string; produtoId: number; dose: number; observacao: string }[];
  confirmacao: { nome: string; em: string };
  retorno: { data: string };
};

export function montarCorpoVisita(v: VisitaLocal, fotos: FotoLocal[]): CorpoVisitaV2 {
  if (!v.checkin || !v.confirmacao || !v.retorno) throw new Error(`visita ${v.id} incompleta`);
  return {
    produtorId: v.produtorId,
    checkin: { em: v.checkin.em, lat: v.checkin.lat, lng: v.checkin.lng, precisaoM: v.checkin.precisaoM },
    checklist: {
      cultura: v.checklist.cultura,
      estadio: v.checklist.estadio,
      ocorrencias: v.checklist.ocorrencias.map((o) => ({ id: o.id, tipo: o.tipo, nome: o.nome, nivel: o.nivel })),
    },
    fotos: [...fotos]
      .sort((a, b) => (a.tiradaEm < b.tiradaEm ? -1 : a.tiradaEm > b.tiradaEm ? 1 : a.id < b.id ? -1 : 1))
      .map((f) => ({ id: f.id, ocorrenciaId: f.ocorrenciaId, tiradaEm: f.tiradaEm, lat: f.lat, lng: f.lng, tamanhoBytes: f.tamanhoBytes, sha256: f.sha256 })),
    recomendacoes: v.recomendacoes.map((r) => ({ id: r.id, produtoId: r.produtoId, dose: r.dose, observacao: r.observacao })),
    confirmacao: { nome: v.confirmacao.nome, em: v.confirmacao.em },
    retorno: { data: v.retorno.data },
  };
}
