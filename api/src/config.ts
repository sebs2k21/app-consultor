import crypto from "crypto";

export const PORTA = Number(process.env.PORT || 3333);
export const AMBIENTE = process.env.NODE_ENV || "development";

// RN03: o check-in é esperado a até 1 km da sede. Fora do raio a visita NÃO é bloqueada,
// apenas sinalizada para o gestor. Por isso não existe mais chave para "ligar" o bloqueio.
export const RAIO_CHECKIN_KM = Number(process.env.RAIO_CHECKIN_KM || 1);

// RN10: visita feita sem conexão deve chegar em até 72 h. Acima disso fica sinalizada.
export const PRAZO_SINCRONIZACAO_HORAS = 72;

// Segredo para assinar tokens. Em produção vem do Secrets Manager / variável de ambiente.
// Sem a variável, gera um segredo aleatório por processo (tokens não sobrevivem a reinício).
const segredoEnv = process.env.TOKEN_SECRET;
if (!segredoEnv && AMBIENTE === "production") {
  throw new Error("TOKEN_SECRET é obrigatório em produção");
}
export const TOKEN_SECRET = segredoEnv || crypto.randomBytes(32).toString("hex");

// Token longo porque o consultor fica dias sem sinal e a fila precisa enviar quando a rede volta.
export const TOKEN_VALIDADE_DIAS = Number(process.env.TOKEN_VALIDADE_DIAS || 30);

// Origens permitidas para CORS (só o Expo Web usa; o app nativo não envia Origin).
export const CORS_ORIGENS = (process.env.CORS_ORIGENS || "http://localhost:8081,http://localhost:19006")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

// Limites de corpo de requisição.
export const LIMITE_JSON = "1mb";
export const LIMITE_FOTO_BYTES = 5 * 1024 * 1024; // uma foto comprimida tem ~300 KB
export const LIMITE_FOTOS_V1 = "50mb"; // só a rota legada de fotos em base64 (apps 3.4.x e anteriores)

// Versão mínima do app aceita (forçar atualização quando a v1 for desligada).
export const VERSAO_MINIMA_APP = process.env.VERSAO_MINIMA_APP || "3.3.0";
