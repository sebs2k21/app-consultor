// Contrato v2 — visita offline-first e idempotente (app 3.5.0+).
//
//   PUT /v2/visitas/:id                  registra a visita inteira; :id é o UUID gerado no aparelho
//   PUT /v2/visitas/:id/fotos/:fotoId    envia UMA foto (binário), declarada antes no corpo da visita
//   GET /v2/visitas/:id                  estado da visita no servidor (fotos que faltam)
//   GET /v2/visitas                      histórico do consultor
//
// Idempotência (RN09): o identificador vem do aparelho, então reenviar é sempre seguro.
//   - mesma visita, mesmo conteúdo  -> 200 com o estado atual (nada é criado de novo)
//   - mesma visita, conteúdo diferente -> 409 (nunca sobrescreve em silêncio)
//   - mesma foto (mesmo UUID e hash)  -> 200; foto incompleta ou corrompida nunca é gravada.
import express, { Router, Request, Response, NextFunction } from "express";
import crypto from "crypto";
import { z } from "zod";
import type { Banco, Visita } from "../db";
import { consultorDa } from "../middleware/auth";
import { assincrono } from "../middleware/erros";
import { dataLocal, distanciaKm, hashConteudo, validarRegrasVisita } from "../dominio/regras";
import { LIMITE_FOTO_BYTES, PRAZO_SINCRONIZACAO_HORAS, RAIO_CHECKIN_KM } from "../config";

const ISO_COM_FUSO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const iso = z.string().regex(ISO_COM_FUSO, "data/hora ISO 8601 com fuso");
const data = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "data AAAA-MM-DD");
const uuid = z.string().uuid();
const lat = z.number().min(-90).max(90);
const lng = z.number().min(-180).max(180);

export const esquemaVisita = z.object({
  produtorId: z.number().int().positive(),
  // lat/lng nulos: GPS sem posição. RN01 — falta de sinal não bloqueia; a visita é sinalizada.
  checkin: z.object({ em: iso, lat: lat.nullable(), lng: lng.nullable(), precisaoM: z.number().nonnegative().nullable().optional() }),
  checklist: z.object({
    cultura: z.string().trim().min(1).max(40),
    estadio: z.string().trim().max(20),
    ocorrencias: z
      .array(
        z.object({
          id: uuid,
          tipo: z.enum(["praga", "doenca", "daninha"]),
          nome: z.string().trim().min(1).max(80),
          nivel: z.enum(["baixo", "medio", "alto"]),
        }),
      )
      .max(30),
  }),
  fotos: z
    .array(
      z.object({
        id: uuid,
        ocorrenciaId: uuid.nullable(),
        tiradaEm: iso,
        lat: lat.nullable(),
        lng: lng.nullable(),
        tamanhoBytes: z.number().int().positive().max(LIMITE_FOTO_BYTES),
        sha256: z.string().regex(/^[a-f0-9]{64}$/),
      }),
    )
    .max(50),
  recomendacoes: z
    .array(
      z.object({
        id: uuid,
        produtoId: z.number().int().positive(),
        dose: z.number().positive().max(10000),
        observacao: z.string().max(500),
      }),
    )
    .max(30),
  confirmacao: z.object({ nome: z.string().max(120), em: iso }),
  retorno: z.object({ data }),
});
export type CorpoVisitaV2 = z.infer<typeof esquemaVisita>;

// Telemetria opcional, fora do hash (muda a cada tentativa).
const esquemaApp = z
  .object({ versao: z.string().max(20), plataforma: z.string().max(10), tentativa: z.number().int().nonnegative().optional() })
  .partial()
  .optional();

export function rotasVisitasV2(db: Banco) {
  const router = Router();

  async function estadoDaVisita(v: Visita) {
    const recebidas = new Set((await db.fotosDaVisita(v.id)).map((f) => f.uuid));
    return {
      id: v.uuid,
      status: v.status,
      checkinEm: v.checkinEm,
      recebidaEm: v.recebidaEm,
      fotosPendentes: v.fotosDeclaradas.filter((f) => !recebidas.has(f.id)).map((f) => f.id),
      sinalizacoes: v.sinalizacoes,
    };
  }

  async function visitaDoConsultor(req: Request, res: Response) {
    const id = req.params.id;
    if (!uuid.safeParse(id).success) {
      res.status(400).json({ erro: "id_invalido", mensagem: "o id da visita deve ser um UUID" });
      return null;
    }
    const v = await db.visitaPorUuid(id);
    if (!v || v.consultorId !== consultorDa(req)) {
      res.status(404).json({ erro: "visita_nao_encontrada" });
      return null;
    }
    return v;
  }

  // Reenvio da mesma visita: compara o hash do conteúdo.
  async function responderExistente(req: Request, res: Response, existente: Visita, hash: string) {
    if (existente.consultorId !== consultorDa(req)) {
      return res.status(409).json({ erro: "id_em_uso" });
    }
    if (existente.hashConteudo !== hash) {
      return res.status(409).json({
        erro: "conflito_conteudo_diferente",
        mensagem: "esta visita já foi registrada com outro conteúdo",
        estado: await estadoDaVisita(existente),
      });
    }
    return res.status(200).json({ ...(await estadoDaVisita(existente)), reenvio: true });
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
      const v = await visitaDoConsultor(req, res);
      if (v) res.json(await estadoDaVisita(v));
    }),
  );

  router.put(
    "/:id",
    assincrono(async (req, res) => {
      const id = req.params.id;
      if (!uuid.safeParse(id).success) return res.status(400).json({ erro: "id_invalido" });

      const { app: appBruto, ...resto } = req.body || {};
      const parse = esquemaVisita.safeParse(resto);
      if (!parse.success) {
        return res.status(400).json({
          erro: "dados_invalidos",
          detalhes: parse.error.issues.map((i) => ({ campo: i.path.join("."), mensagem: i.message })),
        });
      }
      const corpo = parse.data;
      const app = esquemaApp.safeParse(appBruto).success ? appBruto : undefined;
      const hash = hashConteudo(corpo);

      // Caminho rápido do reenvio (a resposta anterior se perdeu).
      const jaExiste = await db.visitaPorUuid(id);
      if (jaExiste) {
        log("visita_reenviada", { id, tentativa: app?.tentativa, versao: app?.versao });
        return responderExistente(req, res, jaExiste, hash);
      }

      const produtor = await db.produtor(corpo.produtorId);
      if (!produtor) return res.status(422).json({ erro: "regra_violada", erros: [{ regra: "cadastro", campo: "produtorId", mensagem: "produtor inexistente" }] });

      const erros = validarRegrasVisita(corpo);
      const sinalizacoes: { tipo: string; detalhe: string }[] = [];

      // RN06: produto precisa existir; se foi descontinuado depois da visita, aceita e sinaliza.
      const recomendacoes = [];
      for (const r of corpo.recomendacoes) {
        const produto = await db.produto(r.produtoId);
        if (!produto) {
          erros.push({ regra: "RN06", campo: `recomendacoes.${r.id}`, mensagem: "produto inexistente no catálogo" });
          continue;
        }
        if (!produto.ativo) sinalizacoes.push({ tipo: "produto_inativo", detalhe: `${produto.nome} (recomendação ${r.id})` });
        recomendacoes.push({ uuid: r.id, produtoId: r.produtoId, dose: r.dose, observacao: r.observacao, produtoInativo: !produto.ativo });
      }
      if (erros.length) return res.status(422).json({ erro: "regra_violada", erros });

      // RN03: fora do raio é aceito e sinalizado.
      const { lat: latCheckin, lng: lngCheckin } = corpo.checkin;
      const distancia = latCheckin !== null && lngCheckin !== null ? distanciaKm(latCheckin, lngCheckin, produtor.lat, produtor.lng) : null;
      if (distancia === null) sinalizacoes.push({ tipo: "checkin_sem_localizacao", detalhe: "aparelho não obteve posição GPS" });
      else if (distancia > RAIO_CHECKIN_KM) sinalizacoes.push({ tipo: "checkin_fora_do_raio", detalhe: `${distancia.toFixed(1)} km da sede` });

      // RN10: chegou depois de 72 h da visita -> sinaliza para o gestor.
      const atrasoH = (Date.now() - Date.parse(corpo.checkin.em)) / 3_600_000;
      if (atrasoH > PRAZO_SINCRONIZACAO_HORAS) sinalizacoes.push({ tipo: "sincronizacao_atrasada", detalhe: `${Math.round(atrasoH)} h após o check-in` });
      if (atrasoH < -0.25) sinalizacoes.push({ tipo: "relogio_do_aparelho_adiantado", detalhe: `${Math.round(-atrasoH * 60)} min` });

      // RN02: a data/hora da visita é a do check-in no aparelho.
      const { criada, visita } = await db.registrarVisitaV2({
        uuid: id,
        consultorId: consultorDa(req),
        produtorId: corpo.produtorId,
        checkinEm: corpo.checkin.em,
        dataVisita: dataLocal(corpo.checkin.em),
        lat: latCheckin,
        lng: lngCheckin,
        distanciaSedeKm: distancia === null ? null : Number(distancia.toFixed(3)),
        checklist: corpo.checklist,
        confirmadoPor: corpo.confirmacao.nome.trim(),
        confirmadoEm: corpo.confirmacao.em,
        retornoEm: corpo.retorno.data,
        sinalizacoes,
        hashConteudo: hash,
        fotosDeclaradas: corpo.fotos,
        recomendacoes,
      });
      // Dois reenvios simultâneos: só um cria; o outro cai aqui e vira reenvio.
      if (!criada) return responderExistente(req, res, visita, hash);

      log("visita_recebida", { id, atrasoMin: Math.round(atrasoH * 60), tentativa: app?.tentativa, versao: app?.versao, plataforma: app?.plataforma, sinalizacoes: sinalizacoes.map((s) => s.tipo) });
      res.status(201).json(await estadoDaVisita(visita));
    }),
  );

  // Confere dono e declaração ANTES de ler o corpo da foto.
  const prepararFoto = assincrono(async (req: Request, res: Response, next: NextFunction) => {
    const v = await visitaDoConsultor(req, res);
    if (!v) return;
    const meta = v.fotosDeclaradas.find((f) => f.id === req.params.fotoId);
    if (!meta) return res.status(404).json({ erro: "foto_nao_declarada", mensagem: "envie a visita (PUT) com esta foto antes" });
    (req as any).visita = v;
    (req as any).metaFoto = meta;
    next();
  });

  router.put(
    "/:id/fotos/:fotoId",
    prepararFoto,
    // Corpo binário. Se a conexão cair no meio, o leitor aborta e nada é gravado.
    express.raw({ type: () => true, limit: LIMITE_FOTO_BYTES }),
    assincrono(async (req, res) => {
      const visita: Visita = (req as any).visita;
      const meta = (req as any).metaFoto;
      const conteudo: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (!conteudo.length) return res.status(400).json({ erro: "foto_vazia" });

      const sha = crypto.createHash("sha256").update(conteudo).digest("hex");
      if (sha !== meta.sha256) {
        // Upload truncado ou corrompido no caminho: rejeita, o app reenvia a foto inteira.
        return res.status(422).json({ erro: "conteudo_corrompido", mensagem: "hash da foto não confere", esperado: meta.sha256, recebido: sha });
      }
      const { criada } = await db.registrarFotoV2(visita.id, meta, conteudo);
      const atual = (await db.visitaPorUuid(visita.uuid!))!;
      res.status(criada ? 201 : 200).json({ fotoId: meta.id, reenvio: !criada, visita: await estadoDaVisita(atual) });
    }),
  );

  return router;
}

function log(evento: string, dados: Record<string, unknown>) {
  if (process.env.NODE_ENV === "test") return;
  console.log(JSON.stringify({ nivel: "info", evento, ...dados }));
}
