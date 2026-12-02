import http from "node:http";
import crypto from "node:crypto";
import type { AddressInfo } from "node:net";
import { criarApp } from "../src/app";
import { criarBanco } from "../src/db";

export async function iniciarApi(opcoes: { latenciaMs?: number } = {}) {
  const db = criarBanco({ latenciaMs: opcoes.latenciaMs ?? 1 });
  const servidor = http.createServer(criarApp(db));
  await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r));
  const { port } = servidor.address() as AddressInfo;
  const url = `http://127.0.0.1:${port}`;
  return {
    db,
    url,
    porta: port,
    fechar: () => new Promise<void>((r) => { servidor.closeAllConnections(); servidor.close(() => r()); }),
  };
}

export async function login(url: string, email = "ana.souza@exemplo.com", senha = "campo123") {
  const r = await fetch(`${url}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, senha }) });
  const corpo = await r.json();
  if (!r.ok) throw new Error(`login falhou: ${r.status} ${JSON.stringify(corpo)}`);
  return corpo.token as string;
}

/** ISO com fuso de Brasília, como o app envia (RN02: hora local do aparelho). */
export function isoBrasilia(d: Date) {
  const local = new Date(d.getTime() - 3 * 3600_000);
  return local.toISOString().replace("Z", "-03:00");
}
export function somarDias(dataAAAAMMDD: string, dias: number) {
  const d = new Date(`${dataAAAAMMDD}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

export const sha256 = (b: Buffer) => crypto.createHash("sha256").update(b).digest("hex");

export type FotoTeste = { id: string; conteudo: Buffer; ocorrenciaId: string | null };

/** Monta uma visita válida (corpo do PUT /v2/visitas/:id) e o conteúdo das fotos. */
export function montarVisita(opcoes: { checkin?: Date; qtdFotos?: number; produtorId?: number; retornoEmDias?: number; ocorrenciaAlta?: boolean } = {}) {
  const checkin = opcoes.checkin ?? new Date(Date.now() - 60 * 60 * 1000);
  const em = isoBrasilia(checkin);
  const ocorrencias = [
    { id: crypto.randomUUID(), tipo: "praga" as const, nome: "Lagarta-do-cartucho", nivel: "medio" as const },
    ...(opcoes.ocorrenciaAlta ? [{ id: crypto.randomUUID(), tipo: "doenca" as const, nome: "Ferrugem asiática", nivel: "alto" as const }] : []),
  ];
  const qtd = opcoes.qtdFotos ?? 3;
  const fotos: FotoTeste[] = Array.from({ length: qtd }, (_, i) => ({
    id: crypto.randomUUID(),
    conteudo: crypto.randomBytes(20_000 + i * 1000),
    ocorrenciaId: opcoes.ocorrenciaAlta && i < 2 ? ocorrencias[1].id : null,
  }));
  const corpo = {
    produtorId: opcoes.produtorId ?? 1,
    checkin: { em, lat: -17.7925, lng: -50.9195, precisaoM: 8 },
    checklist: { cultura: "soja", estadio: "R1", ocorrencias },
    fotos: fotos.map((f) => ({ id: f.id, ocorrenciaId: f.ocorrenciaId, tiradaEm: em, lat: -17.7925, lng: -50.9195, tamanhoBytes: f.conteudo.length, sha256: sha256(f.conteudo) })),
    recomendacoes: [
      { id: crypto.randomUUID(), produtoId: 1, dose: 0.5, observacao: "Aplicar no fim da tarde" },
      { id: crypto.randomUUID(), produtoId: 2, dose: 0.3, observacao: "" },
    ],
    confirmacao: { nome: "José Carvalho", em },
    retorno: { data: somarDias(em.slice(0, 10), opcoes.retornoEmDias ?? 14) },
  };
  return { id: crypto.randomUUID() as string, corpo, fotos };
}

export async function putVisita(url: string, token: string, id: string, corpo: unknown) {
  const r = await fetch(`${url}/v2/visitas/${id}`, { method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(corpo) });
  return { status: r.status, corpo: await r.json() };
}

export async function putFoto(url: string, token: string, id: string, fotoId: string, conteudo: Buffer) {
  const r = await fetch(`${url}/v2/visitas/${id}/fotos/${fotoId}`, { method: "PUT", headers: { "Content-Type": "image/jpeg", Authorization: `Bearer ${token}` }, body: new Uint8Array(conteudo) });
  return { status: r.status, corpo: await r.json() };
}

/**
 * Simula a queda de conexão durante o envio de uma foto: abre o PUT anunciando o tamanho
 * inteiro, escreve só parte dos bytes e derruba o socket.
 */
export function enviarFotoECair(porta: number, token: string, id: string, fotoId: string, conteudo: Buffer, fracao = 0.5) {
  return new Promise<void>((resolve) => {
    const req = http.request({
      host: "127.0.0.1",
      port: porta,
      method: "PUT",
      path: `/v2/visitas/${id}/fotos/${fotoId}`,
      headers: { "Content-Type": "image/jpeg", "Content-Length": conteudo.length, Authorization: `Bearer ${token}` },
    });
    req.on("error", () => resolve()); // esperado: socket destruído
    req.on("response", () => resolve());
    req.write(conteudo.subarray(0, Math.floor(conteudo.length * fracao)), () => {
      setTimeout(() => {
        req.destroy(new Error("sinal caiu"));
        resolve();
      }, 30);
    });
  });
}

/**
 * Simula "o servidor gravou mas a resposta se perdeu": envia a foto inteira e derruba a
 * conexão antes de ler a resposta (do ponto de vista do app, foi um timeout).
 */
export function enviarFotoEPerderResposta(porta: number, token: string, id: string, fotoId: string, conteudo: Buffer) {
  return new Promise<void>((resolve) => {
    const req = http.request({
      host: "127.0.0.1",
      port: porta,
      method: "PUT",
      path: `/v2/visitas/${id}/fotos/${fotoId}`,
      headers: { "Content-Type": "image/jpeg", "Content-Length": conteudo.length, Authorization: `Bearer ${token}` },
    });
    req.on("error", () => resolve());
    req.on("response", (res) => {
      res.destroy(); // a resposta "não chega" ao app
      resolve();
    });
    req.end(conteudo);
  });
}

export const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
