import { Request, Response, NextFunction, RequestHandler } from "express";
import crypto from "crypto";

// Identificador por requisição: aparece no log e na resposta de erro, para suporte cruzar os dois.
export function idRequisicao(req: Request, res: Response, next: NextFunction) {
  const id = crypto.randomUUID();
  (req as any).idRequisicao = id;
  res.setHeader("X-Request-Id", id);
  next();
}

// Express 4 não captura rejeição de função async: sem isso, um erro vira promessa rejeitada
// solta e a requisição fica pendurada até o timeout do app (o "fica carregando").
export const assincrono =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };

export function naoEncontrado(_req: Request, res: Response) {
  res.status(404).json({ erro: "rota_nao_encontrada" });
}

// Antes devolvia err.stack para o cliente. Agora: mensagem genérica + id; detalhe só no log.
export function tratarErros(err: any, req: Request, res: Response, _next: NextFunction) {
  const id = (req as any).idRequisicao;
  if (err?.type === "entity.too.large") {
    return res.status(413).json({ erro: "corpo_muito_grande", idRequisicao: id });
  }
  if (err?.type === "entity.parse.failed") {
    return res.status(400).json({ erro: "json_invalido", idRequisicao: id });
  }
  if (err?.type === "request.aborted" || err?.type === "request.size.invalid") {
    // Conexão caiu no meio do envio: nada foi gravado.
    return res.status(400).json({ erro: "envio_incompleto", idRequisicao: id });
  }
  console.error(JSON.stringify({ nivel: "erro", idRequisicao: id, rota: `${req.method} ${req.path}`, mensagem: err?.message }));
  if (res.headersSent) return;
  res.status(500).json({ erro: "erro_interno", idRequisicao: id });
}
