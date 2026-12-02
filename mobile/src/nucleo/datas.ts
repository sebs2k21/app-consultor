const doisDigitos = (n: number) => String(Math.abs(n)).padStart(2, "0");

/** ISO 8601 no fuso do aparelho, ex.: 2026-11-20T08:12:30.000-04:00 (RN02: hora local do check-in). */
export function isoLocal(d: Date = new Date()) {
  const offsetMin = -d.getTimezoneOffset();
  const local = new Date(d.getTime() + offsetMin * 60_000);
  const sinal = offsetMin >= 0 ? "+" : "-";
  const fuso = `${sinal}${doisDigitos(Math.trunc(offsetMin / 60))}:${doisDigitos(offsetMin % 60)}`;
  return local.toISOString().replace("Z", fuso);
}

/** Data local AAAA-MM-DD de um ISO com fuso (o texto já está no horário local). */
export const dataLocal = (isoComFuso: string) => isoComFuso.slice(0, 10);

export function somarDias(dataAAAAMMDD: string, dias: number) {
  const d = new Date(`${dataAAAAMMDD}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

export function formatarDataBR(dataAAAAMMDD: string) {
  const [a, m, d] = dataAAAAMMDD.split("-");
  return `${d}/${m}/${a}`;
}

/** Horas decorridas desde um ISO até agora. */
export const horasDesde = (iso: string, agora: Date = new Date()) => (agora.getTime() - Date.parse(iso)) / 3_600_000;
