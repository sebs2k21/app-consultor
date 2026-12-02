import { API_URL } from "../config";
import { ErroDeRede } from "../nucleo/motorSincronizacao";
import type { ProdutoCache, ProdutorCache } from "../nucleo/tipos";

/**
 * fetch com tempo limite. Antes não havia limite: em sinal fraco a requisição ficava pendurada
 * até o sistema desistir (60 s ou mais) — o "aplicativo fica carregando".
 */
export async function fetchComTempo(url: string, init: RequestInit, tempoMs: number): Promise<Response> {
  const controle = new AbortController();
  const timer = setTimeout(() => controle.abort(), tempoMs);
  try {
    return await fetch(url, { ...init, signal: controle.signal });
  } catch (e) {
    if (controle.signal.aborted) throw new ErroDeRede("tempo esgotado", "timeout");
    throw new ErroDeRede((e as Error)?.message || "sem conexão", "sem_rede");
  } finally {
    clearTimeout(timer);
  }
}

export async function lerJson(r: Response): Promise<any> {
  const texto = await r.text();
  try {
    return texto ? JSON.parse(texto) : {};
  } catch {
    return { erro: "resposta_invalida", mensagem: texto.slice(0, 200) };
  }
}

export class ErroApi extends Error {
  constructor(
    readonly status: number,
    mensagem: string,
  ) {
    super(mensagem);
  }
}

export async function entrar(email: string, senha: string) {
  const r = await fetchComTempo(`${API_URL}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email.trim(), senha }) }, 15_000);
  const corpo = await lerJson(r);
  if (!r.ok) throw new ErroApi(r.status, corpo.mensagem || corpo.erro || "Não foi possível entrar.");
  return corpo as { token: string; expiraEm: string; consultor: { id: number; nome: string } };
}

async function obter<T>(caminho: string, token: string, tempoMs = 15_000): Promise<T> {
  const r = await fetchComTempo(`${API_URL}${caminho}`, { headers: { Authorization: `Bearer ${token}` } }, tempoMs);
  const corpo = await lerJson(r);
  if (!r.ok) throw new ErroApi(r.status, corpo.mensagem || corpo.erro || `HTTP ${r.status}`);
  return corpo as T;
}

/** Configuração pública do app (sem login): hoje, a versão mínima aceita pela API. */
export async function buscarConfigApp(): Promise<{ versaoMinima: string | null }> {
  const r = await fetchComTempo(`${API_URL}/config/app`, {}, 10_000);
  const corpo = await lerJson(r);
  return { versaoMinima: r.ok && typeof corpo.versaoMinima === "string" ? corpo.versaoMinima : null };
}

export const buscarProdutores = (token: string) => obter<ProdutorCache[]>("/catalogo/produtores", token);
export const buscarProdutos = (token: string) => obter<ProdutoCache[]>("/catalogo/produtos", token);

export type VisitaServidor = {
  id: number;
  uuid: string | null;
  status: string;
  checkinEm: string;
  produtor?: { nome: string; fazenda: string };
  qtdFotos: number;
  qtdRecomendacoes: number;
  sinalizacoes: { tipo: string; detalhe: string }[];
};
export const buscarHistorico = (token: string) => obter<VisitaServidor[]>("/v2/visitas", token);
