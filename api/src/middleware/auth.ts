import { Request, Response, NextFunction } from "express";
import { validarToken } from "../seguranca/token";

// A antiga "x-api-key" fixa estava embutida no app (qualquer um extrai do pacote) e no
// repositório, então não protegia nada. A autenticação agora é só o token assinado do consultor.
// Apps antigos continuam mandando o cabeçalho; ele é ignorado.

export type RequisicaoAutenticada = Request & { consultorId: number };

export function autenticar(req: Request, res: Response, next: NextFunction) {
  const cabecalho = req.headers["authorization"] || "";
  const token = cabecalho.startsWith("Bearer ") ? cabecalho.slice(7) : "";
  const consultorId = token ? validarToken(token) : null;
  if (!consultorId) {
    return res.status(401).json({ erro: "nao_autenticado", mensagem: "faça login novamente" });
  }
  (req as RequisicaoAutenticada).consultorId = consultorId;
  next();
}

export const consultorDa = (req: Request) => (req as RequisicaoAutenticada).consultorId;
