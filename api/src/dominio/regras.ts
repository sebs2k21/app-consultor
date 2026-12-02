import crypto from "crypto";

export function distanciaKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** Data local (AAAA-MM-DD) de um ISO com fuso, ex.: "2026-11-20T08:12:00-04:00" -> "2026-11-20". */
export function dataLocal(isoComFuso: string) {
  return isoComFuso.slice(0, 10);
}

export function somarDias(dataAAAAMMDD: string, dias: number) {
  const d = new Date(`${dataAAAAMMDD}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

export type ErroRegra = { regra: string; campo: string; mensagem: string };

type VisitaParaValidar = {
  checkin: { em: string };
  checklist: { ocorrencias: { id: string; nivel: string; nome: string }[] };
  fotos: { id: string; ocorrenciaId: string | null }[];
  confirmacao: { nome: string };
  retorno: { data: string };
};

/** Regras que tornam a visita inválida (o app já impede; o servidor confere de novo). */
export function validarRegrasVisita(v: VisitaParaValidar): ErroRegra[] {
  const erros: ErroRegra[] = [];

  // RN05: mínimo 1 e máximo 10 fotos.
  if (v.fotos.length < 1 || v.fotos.length > 10) {
    erros.push({ regra: "RN05", campo: "fotos", mensagem: "a visita precisa ter de 1 a 10 fotos" });
  }
  // RN04: ocorrência de nível alto exige pelo menos 2 fotos dela.
  for (const o of v.checklist.ocorrencias) {
    if (o.nivel !== "alto") continue;
    const qtd = v.fotos.filter((f) => f.ocorrenciaId === o.id).length;
    if (qtd < 2) {
      erros.push({ regra: "RN04", campo: `checklist.ocorrencias.${o.id}`, mensagem: `ocorrência de nível alto "${o.nome}" precisa de pelo menos 2 fotos (tem ${qtd})` });
    }
  }
  // Fotos só podem apontar para ocorrências da própria visita.
  const ids = new Set(v.checklist.ocorrencias.map((o) => o.id));
  for (const f of v.fotos) {
    if (f.ocorrenciaId && !ids.has(f.ocorrenciaId)) {
      erros.push({ regra: "RN05", campo: `fotos.${f.id}`, mensagem: "foto aponta para ocorrência inexistente" });
    }
  }
  // RN07: só conclui com a confirmação de quem acompanhou.
  if (!v.confirmacao.nome.trim()) {
    erros.push({ regra: "RN07", campo: "confirmacao.nome", mensagem: "informe quem acompanhou a visita" });
  }
  // RN08: retorno entre amanhã e 90 dias à frente — contados a partir da data da VISITA,
  // não da sincronização (uma visita offline pode chegar dias depois).
  const dia = dataLocal(v.checkin.em);
  const min = somarDias(dia, 1);
  const max = somarDias(dia, 90);
  if (v.retorno.data < min || v.retorno.data > max) {
    erros.push({ regra: "RN08", campo: "retorno.data", mensagem: `retorno deve estar entre ${min} e ${max}` });
  }
  return erros;
}

/** JSON canônico (chaves ordenadas) para calcular o hash do conteúdo da visita. */
export function jsonCanonico(valor: unknown): string {
  if (Array.isArray(valor)) return `[${valor.map(jsonCanonico).join(",")}]`;
  if (valor && typeof valor === "object") {
    const chaves = Object.keys(valor as object).filter((k) => (valor as any)[k] !== undefined).sort();
    return `{${chaves.map((k) => `${JSON.stringify(k)}:${jsonCanonico((valor as any)[k])}`).join(",")}}`;
  }
  return JSON.stringify(valor);
}

export const hashConteudo = (valor: unknown) => crypto.createHash("sha256").update(jsonCanonico(valor)).digest("hex");
