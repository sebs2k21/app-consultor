import { afterEach, beforeEach, describe, expect, it } from "vitest";
import express from "express";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { iniciarApi, login } from "./ajuda";
import { emitirToken } from "../src/seguranca/token";
import { tratarErros, idRequisicao, assincrono } from "../src/middleware/erros";

let api: Awaited<ReturnType<typeof iniciarApi>>;
beforeEach(async () => {
  api = await iniciarApi();
});
afterEach(() => api.fechar());

const get = (caminho: string, token?: string) => fetch(`${api.url}${caminho}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });

describe("Autenticação", () => {
  it("login funciona sem a antiga x-api-key e a senha não fica em texto puro", async () => {
    const token = await login(api.url);
    expect(token.startsWith("v1.")).toBe(true);
    const ana = await api.db.consultorPorEmail("ana.souza@exemplo.com");
    expect(ana!.senhaHash.startsWith("scrypt$")).toBe(true);
    expect(JSON.stringify(ana)).not.toContain("campo123");
  });

  it("senha errada dá 401 e, após 5 falhas, 429", async () => {
    const tentar = () => fetch(`${api.url}/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "ana.souza@exemplo.com", senha: "errada" }) });
    for (let i = 0; i < 5; i++) expect((await tentar()).status).toBe(401);
    expect((await tentar()).status).toBe(429);
  });

  it("sem token, token forjado ou expirado: 401", async () => {
    expect((await get("/v2/visitas")).status).toBe(401);
    const valido = await login(api.url);
    const [v, corpo] = valido.split(".");
    expect((await get("/v2/visitas", `${v}.${corpo}.assinaturaFalsa`)).status).toBe(401);
    const forjado = Buffer.from(JSON.stringify({ sub: 2, iat: 0, exp: 9999999999 })).toString("base64url");
    expect((await get("/v2/visitas", `v1.${forjado}.${valido.split(".")[2]}`)).status).toBe(401);
    const expirado = emitirToken(1, Date.now() - 400 * 24 * 3600_000).token;
    expect((await get("/v2/visitas", expirado)).status).toBe(401);
  });

  it("a chave fixa antiga sozinha não dá acesso a nada", async () => {
    const r = await fetch(`${api.url}/visitas`, { headers: { "x-api-key": "MC-CONSULTORIA-2024-7f3a9c" } });
    expect(r.status).toBe(401);
  });
});

describe("Autorização (IDOR na v1)", () => {
  it("consultor não lê nem altera visita de outro consultor", async () => {
    const tokenBruno = await login(api.url, "bruno.lima@exemplo.com");
    expect((await get("/visitas/1", tokenBruno)).status).toBe(404);
    const patch = await fetch(`${api.url}/visitas/1/checklist`, { method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenBruno}` }, body: JSON.stringify({ cultura: "hackeado" }) });
    expect(patch.status).toBe(404);
    const conf = await fetch(`${api.url}/visitas/1/confirmacao`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenBruno}` }, body: JSON.stringify({ nome: "x" }) });
    expect(conf.status).toBe(404);
    const v1 = await api.db.visita(1);
    expect(v1!.checklist.cultura).toBe("soja");
    expect(v1!.confirmadoPor).toBe("Maria Pereira");
    // A dona continua acessando.
    expect((await get("/visitas/1", await login(api.url))).status).toBe(200);
  });

  it("listagem da v1 só traz as visitas do próprio consultor", async () => {
    const tokenBruno = await login(api.url, "bruno.lima@exemplo.com");
    expect(await (await get("/visitas", tokenBruno)).json()).toEqual([]);
  });
});

describe("Dados pessoais e erros", () => {
  it("CPF não sai na lista de produtores nem no detalhe da visita", async () => {
    const token = await login(api.url);
    const produtores = await (await get("/catalogo/produtores", token)).text();
    expect(produtores).not.toMatch(/cpf|\d{3}\.\d{3}\.\d{3}-\d{2}/i);
    const visita = await (await get("/visitas/1", token)).text();
    expect(visita).not.toMatch(/cpf|\d{3}\.\d{3}\.\d{3}-\d{2}/i);
  });

  it("erro interno não devolve stack trace", async () => {
    const app = express();
    app.use(idRequisicao);
    app.get("/explode", assincrono(async () => { throw new Error("detalhe interno: senha do banco"); }));
    app.use(tratarErros);
    const srv = http.createServer(app);
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    const original = console.error;
    console.error = () => {};
    try {
      const r = await fetch(`http://127.0.0.1:${(srv.address() as AddressInfo).port}/explode`);
      const corpo = await r.json();
      expect(r.status).toBe(500);
      expect(corpo.erro).toBe("erro_interno");
      expect(corpo.idRequisicao).toBeTruthy();
      expect(JSON.stringify(corpo)).not.toMatch(/stack|senha do banco|at /);
    } finally {
      console.error = original;
      srv.close();
    }
  });

  it("JSON acima de 1 MB é recusado com 413 (antes aceitava 50 MB em qualquer rota)", async () => {
    const token = await login(api.url);
    const r = await fetch(`${api.url}/visitas/1/checklist`, { method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ x: "a".repeat(2 * 1024 * 1024) }) });
    expect(r.status).toBe(413);
  });

  it("CORS só libera origens configuradas", async () => {
    const r1 = await fetch(`${api.url}/health`, { headers: { Origin: "https://site-malicioso.exemplo" } });
    expect(r1.headers.get("access-control-allow-origin")).toBeNull();
    const r2 = await fetch(`${api.url}/health`, { headers: { Origin: "http://localhost:8081" } });
    expect(r2.headers.get("access-control-allow-origin")).toBe("http://localhost:8081");
  });
});
