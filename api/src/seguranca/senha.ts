import crypto from "crypto";

// Senhas guardadas como hash scrypt com sal aleatório (antes ficavam em texto puro).
// Formato: scrypt$<sal hex>$<hash hex>
const TAMANHO_HASH = 64;

export function gerarHashSenha(senha: string): string {
  const sal = crypto.randomBytes(16);
  const hash = crypto.scryptSync(senha, sal, TAMANHO_HASH);
  return `scrypt$${sal.toString("hex")}$${hash.toString("hex")}`;
}

export function conferirSenha(senha: string, armazenado: string): boolean {
  const [alg, salHex, hashHex] = armazenado.split("$");
  if (alg !== "scrypt" || !salHex || !hashHex) return false;
  const esperado = Buffer.from(hashHex, "hex");
  const calculado = crypto.scryptSync(senha, Buffer.from(salHex, "hex"), esperado.length);
  return crypto.timingSafeEqual(esperado, calculado);
}
