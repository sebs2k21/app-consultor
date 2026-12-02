import crypto from "crypto";
import { TOKEN_SECRET, TOKEN_VALIDADE_DIAS } from "../config";

// Token assinado (HMAC-SHA256), sem estado no servidor.
// Antes as sessões ficavam num Map em memória: qualquer deploy/reinício ou uma segunda
// instância atrás do balanceador deslogava todo mundo, e o token nunca expirava.
type Carga = { sub: number; iat: number; exp: number };

const b64url = (buf: Buffer) => buf.toString("base64url");

function assinar(dados: string) {
  return b64url(crypto.createHmac("sha256", TOKEN_SECRET).update(dados).digest());
}

export function emitirToken(consultorId: number, agora = Date.now()) {
  const iat = Math.floor(agora / 1000);
  const exp = iat + TOKEN_VALIDADE_DIAS * 24 * 3600;
  const corpo = b64url(Buffer.from(JSON.stringify({ sub: consultorId, iat, exp } satisfies Carga)));
  return { token: `v1.${corpo}.${assinar(corpo)}`, expiraEm: new Date(exp * 1000).toISOString() };
}

export function validarToken(token: string, agora = Date.now()): number | null {
  const partes = token.split(".");
  if (partes.length !== 3 || partes[0] !== "v1") return null;
  const [, corpo, assinatura] = partes;
  const esperada = Buffer.from(assinar(corpo));
  const recebida = Buffer.from(assinatura);
  if (esperada.length !== recebida.length || !crypto.timingSafeEqual(esperada, recebida)) return null;
  try {
    const carga = JSON.parse(Buffer.from(corpo, "base64url").toString("utf8")) as Carga;
    if (typeof carga.sub !== "number" || typeof carga.exp !== "number") return null;
    if (carga.exp * 1000 <= agora) return null;
    return carga.sub;
  } catch {
    return null;
  }
}
