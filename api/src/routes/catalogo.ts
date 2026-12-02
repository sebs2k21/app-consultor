import { Router } from "express";
import { db } from "../db";

const router = Router();

router.get("/produtores", async (req, res) => {
  const lista = await db.produtoresDoConsultor((req as any).consultorId);
  res.json(lista);
});

router.get("/produtos", async (_req, res) => {
  const lista = await db.produtos();
  res.json(lista);
});

export default router;
