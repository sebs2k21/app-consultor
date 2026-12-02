import { Request, Response, NextFunction } from "express";
import crypto from "crypto";

export const API_KEY = "MC-CONSULTORIA-2024-7f3a9c";

// token -> consultorId
const sessoes = new Map<string, number>();

export function criarSessao(consultorId: number) {
  const token = crypto.randomBytes(16).toString("hex");
  sessoes.set(token, consultorId);
  return token;
}

export function autenticar(req: Request, res: Response, next: NextFunction) {
  if (req.headers["x-api-key"] !== API_KEY) {
    return res.status(401).json({ erro: "api key inválida" });
  }
  const token = (req.headers["authorization"] || "").replace("Bearer ", "");
  const consultorId = sessoes.get(token);
  if (!consultorId) {
    return res.status(401).json({ erro: "não autenticado" });
  }
  (req as any).consultorId = consultorId;
  next();
}
