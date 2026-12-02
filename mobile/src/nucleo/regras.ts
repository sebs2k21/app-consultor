// Regras de negócio aplicadas no aparelho, sem rede (RN01). O servidor confere de novo.
import { dataLocal, somarDias } from "./datas";
import type { Checklist, FotoLocal, VisitaLocal } from "./tipos";

export const RAIO_CHECKIN_KM = 1;
export const MIN_FOTOS = 1;
export const MAX_FOTOS = 10;
export const FOTOS_OCORRENCIA_ALTA = 2;
export const PRAZO_SINCRONIZACAO_H = 72;
export const ALERTA_SINCRONIZACAO_H = 48;
export const RETENCAO_SINCRONIZADAS_DIAS = 7;

export function distanciaKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6371;
  const rad = (g: number) => (g * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** RN03: não bloqueia; só avisa que a visita será sinalizada. */
export function avisoCheckin(distancia: number | null): string | null {
  if (distancia === null) return "Sem posição de GPS: a visita será registrada e sinalizada para o gestor.";
  if (distancia > RAIO_CHECKIN_KM) return `Você está a ${distancia.toFixed(1)} km da sede cadastrada. A visita será registrada e sinalizada para o gestor.`;
  return null;
}

export function validarChecklist(c: Checklist): string[] {
  const erros: string[] = [];
  if (!c.cultura.trim()) erros.push("Escolha a cultura.");
  if (c.ocorrencias.some((o) => !o.nome.trim())) erros.push("Toda ocorrência precisa de um nome.");
  return erros;
}

/** RN04 e RN05. */
export function validarFotos(c: Checklist, fotos: Pick<FotoLocal, "ocorrenciaId">[]): string[] {
  const erros: string[] = [];
  if (fotos.length < MIN_FOTOS) erros.push(`Tire pelo menos ${MIN_FOTOS} foto.`);
  if (fotos.length > MAX_FOTOS) erros.push(`No máximo ${MAX_FOTOS} fotos por visita.`);
  for (const o of c.ocorrencias.filter((x) => x.nivel === "alto")) {
    const qtd = fotos.filter((f) => f.ocorrenciaId === o.id).length;
    if (qtd < FOTOS_OCORRENCIA_ALTA) erros.push(`"${o.nome}" é de nível alto: precisa de ${FOTOS_OCORRENCIA_ALTA} fotos dela (tem ${qtd}).`);
  }
  return erros;
}

export function validarRecomendacao(dose: number, produtoAtivo: boolean | undefined): string[] {
  const erros: string[] = [];
  if (produtoAtivo === undefined) erros.push("Escolha um produto do catálogo.");
  else if (!produtoAtivo) erros.push("Produto inativo no catálogo não pode ser recomendado.");
  if (!Number.isFinite(dose) || dose <= 0) erros.push("Informe uma dose maior que zero.");
  return erros;
}

/** RN07. */
export function validarConfirmacao(nome: string): string[] {
  return nome.trim() ? [] : ["Informe o nome de quem acompanhou a visita."];
}

/** RN08: entre amanhã e 90 dias, contados da data da visita (check-in). */
export function limitesRetorno(checkinEm: string) {
  const dia = dataLocal(checkinEm);
  return { min: somarDias(dia, 1), max: somarDias(dia, 90) };
}
export function validarRetorno(data: string, checkinEm: string): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return ["Data no formato AAAA-MM-DD."];
  const { min, max } = limitesRetorno(checkinEm);
  return data < min || data > max ? [`O retorno deve ser entre ${min} e ${max}.`] : [];
}

/** Tudo que precisa estar certo para finalizar e entrar na fila. */
export function validarVisitaCompleta(v: VisitaLocal, fotos: Pick<FotoLocal, "ocorrenciaId">[]): string[] {
  if (!v.checkin) return ["Faça o check-in."];
  return [
    ...validarChecklist(v.checklist),
    ...validarFotos(v.checklist, fotos),
    ...validarConfirmacao(v.confirmacao?.nome ?? ""),
    ...(v.retorno ? validarRetorno(v.retorno.data, v.checkin.em) : ["Agende o retorno."]),
  ];
}
