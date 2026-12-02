// Limite simples de tentativas de login (por e-mail e por IP) para barrar força bruta.
// Em produção com várias instâncias isso iria para o Redis/WAF; a regra é a mesma.
const JANELA_MS = 15 * 60 * 1000;
const MAX_FALHAS = 5;

export function criarLimiteLogin(agora: () => number = Date.now) {
  const falhas = new Map<string, number[]>();
  const recentes = (chave: string) => (falhas.get(chave) || []).filter((t) => agora() - t < JANELA_MS);
  return {
    bloqueado(chaves: string[]) {
      return chaves.some((c) => recentes(c).length >= MAX_FALHAS);
    },
    registrarFalha(chaves: string[]) {
      for (const c of chaves) falhas.set(c, [...recentes(c), agora()]);
    },
    limpar(chaves: string[]) {
      for (const c of chaves) falhas.delete(c);
    },
  };
}
