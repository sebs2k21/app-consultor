// Versão mínima aceita pela API (GET /config/app).
// O aviso nunca bloqueia o trabalho offline: a visita continua sendo registrada e guardada;
// só o consultor fica sabendo que precisa atualizar para que ela consiga subir.

/** Compara "3.5.0" com "3.10.1" numericamente. Partes ausentes ou não numéricas valem 0. */
export function compararVersoes(a: string, b: string): number {
  const pa = a.split(".").map((x) => parseInt(x, 10) || 0);
  const pb = b.split(".").map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

/** true se a versão instalada é menor que a mínima. Versão desconhecida ("dev") nunca é barrada. */
export function precisaAtualizar(instalada: string, minima: string | null | undefined): boolean {
  if (!minima || !/^\d+(\.\d+)*$/.test(instalada)) return false;
  return compararVersoes(instalada, minima) < 0;
}
