// Contrato v1 (legado) — usado pelos apps 3.4.0 e anteriores, que continuam instalados até
// todos atualizarem. Mantido compatível, com as correções que não dependem do app:
//  - dono da visita conferido em todas as rotas (antes qualquer consultor lia/alterava qualquer visita);
//  - sem CPF no log e sem stack trace na resposta;
//  - check-in fora do raio é aceito e sinalizado (RN03), em vez de bloqueado;
//  - reenvio de check-in/fotos/recomendações não duplica (mitigação no servidor);
//  - RN08 (retorno mais próximo prevalece) e RN07 (só conclui com confirmação).
import { Router, Request, Response } from "express";
import type { Banco, Visita } from "../db";
import { consultorDa } from "../middleware/auth";
import { assincrono } from "../middleware/erros";
import { distanciaKm } from "../dominio/regras";
import { RAIO_CHECKIN_KM } from "../config";

export function rotasVisitasV1(db: Banco) {
  const router = Router();

  // Carrega a visita garantindo que pertence ao consultor logado. 404 (e não 403) para não
  // revelar a existência de visitas de outros consultores.
  async function visitaDoConsultor(req: Request, res: Response): Promise<Visita | null> {
    const id = Number(req.params.id);
    const visita = Number.isInteger(id) ? await db.visita(id) : undefined;
    if (!visita || visita.consultorId !== consultorDa(req)) {
      res.status(404).json({ erro: "visita_nao_encontrada" });
      return null;
    }
    return visita;
  }

  router.get(
    "/",
    assincrono(async (req, res) => {
      res.json(await db.resumoVisitasDoConsultor(consultorDa(req)));
    }),
  );

  router.get(
    "/:id",
    assincrono(async (req, res) => {
      const visita = await visitaDoConsultor(req, res);
      if (!visita) return;
      const { fotosDeclaradas: _f, hashConteudo: _h, ...dados } = visita;
      const produtor = await db.produtor(visita.produtorId);
      const fotos = (await db.fotosDaVisita(visita.id)).map((f) => ({ id: f.id, criadaEm: f.criadaEm, tamanhoBytes: f.tamanhoBytes }));
      const recomendacoes = await db.recomendacoesDaVisita(visita.id);
      const { cpf: _cpf, ...produtorSemCpf } = produtor || ({} as any);
      res.json({ ...dados, produtor: produtorSemCpf, fotos, recomendacoes });
    }),
  );

  router.post(
    "/",
    assincrono(async (req, res) => {
      const { produtorId, lat, lng } = req.body || {};
      if (!Number.isInteger(produtorId) || typeof lat !== "number" || typeof lng !== "number") {
        return res.status(400).json({ erro: "dados_invalidos" });
      }
      const produtor = await db.produtor(produtorId);
      if (!produtor) return res.status(422).json({ erro: "produtor_inexistente" });
      const distancia = distanciaKm(lat, lng, produtor.lat, produtor.lng);
      const sinalizacoes = distancia > RAIO_CHECKIN_KM ? [{ tipo: "checkin_fora_do_raio", detalhe: `${distancia.toFixed(1)} km da sede` }] : [];
      const { criada, visita } = await db.criarVisitaV1({ consultorId: consultorDa(req), produtorId, lat, lng, distanciaSedeKm: distancia, sinalizacoes });
      const { fotosDeclaradas: _f, hashConteudo: _h, ...dados } = visita;
      res.status(criada ? 201 : 200).json(dados);
    }),
  );

  router.patch(
    "/:id/checklist",
    assincrono(async (req, res) => {
      const visita = await visitaDoConsultor(req, res);
      if (!visita) return;
      const atualizada = await db.atualizarVisita(visita.id, { checklist: req.body });
      res.json({ id: atualizada!.id, status: atualizada!.status });
    }),
  );

  router.post(
    "/:id/fotos",
    assincrono(async (req, res) => {
      const visita = await visitaDoConsultor(req, res);
      if (!visita) return;
      const lista = req.body?.fotos;
      if (!Array.isArray(lista) || lista.some((f: unknown) => typeof f !== "string")) {
        return res.status(400).json({ erro: "dados_invalidos" });
      }
      let novas = 0;
      for (const base64 of lista) if ((await db.criarFotoV1(visita.id, base64)).criada) novas++;
      res.status(201).json({ qtd: lista.length, novas });
    }),
  );

  router.post(
    "/:id/recomendacoes",
    assincrono(async (req, res) => {
      const visita = await visitaDoConsultor(req, res);
      if (!visita) return;
      const itens = req.body?.itens;
      if (!Array.isArray(itens)) return res.status(400).json({ erro: "dados_invalidos" });
      for (const item of itens) {
        const produto = await db.produto(Number(item?.produtoId));
        if (!produto) return res.status(422).json({ erro: "produto_inexistente", produtoId: item?.produtoId });
        await db.criarRecomendacaoV1({
          visitaId: visita.id,
          produtoId: produto.id,
          dose: Number(item.dose),
          observacao: String(item.observacao ?? ""),
          produtoInativo: !produto.ativo,
        });
      }
      res.status(201).json({ ok: true });
    }),
  );

  router.post(
    "/:id/confirmacao",
    assincrono(async (req, res) => {
      const visita = await visitaDoConsultor(req, res);
      if (!visita) return;
      const nome = String(req.body?.nome ?? "").trim();
      if (!nome) return res.status(422).json({ erro: "confirmacao_obrigatoria" });
      const atualizada = await db.atualizarVisita(visita.id, { confirmadoPor: nome, confirmadoEm: new Date().toISOString() });
      res.json({ id: atualizada!.id, status: atualizada!.status });
    }),
  );

  router.post(
    "/:id/retorno",
    assincrono(async (req, res) => {
      const visita = await visitaDoConsultor(req, res);
      if (!visita) return;
      const data = String(req.body?.data ?? "");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return res.status(400).json({ erro: "data_invalida" });
      // RN07: sem confirmação a visita não é concluída.
      if (!visita.confirmadoPor) return res.status(422).json({ erro: "confirmacao_obrigatoria" });
      await db.registrarRetornoV1(visita, data);
      const atualizada = await db.atualizarVisita(visita.id, { retornoEm: data, status: "concluida" });
      res.json({ id: atualizada!.id, status: atualizada!.status, retornoEm: atualizada!.retornoEm });
    }),
  );

  return router;
}
