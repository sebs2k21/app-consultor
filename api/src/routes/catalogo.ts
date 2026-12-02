import { Router } from "express";
import type { Banco } from "../db";
import { consultorDa } from "../middleware/auth";
import { assincrono } from "../middleware/erros";

// O app guarda estas listas no aparelho para fazer a visita sem sinal.
export function rotasCatalogo(db: Banco) {
  const router = Router();

  // Sem CPF: o aparelho não precisa dele e pode ser perdido (RN11 / LGPD).
  router.get(
    "/produtores",
    assincrono(async (req, res) => {
      res.json(await db.produtoresDoConsultor(consultorDa(req)));
    }),
  );

  // Devolve ativos e inativos com o campo "ativo": o app só oferece os ativos (RN06).
  router.get(
    "/produtos",
    assincrono(async (_req, res) => {
      res.json(await db.produtos());
    }),
  );

  return router;
}
