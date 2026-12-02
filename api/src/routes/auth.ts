import { Router } from "express";
import { z } from "zod";
import type { Banco } from "../db";
import { conferirSenha } from "../seguranca/senha";
import { emitirToken } from "../seguranca/token";
import { assincrono } from "../middleware/erros";
import { criarLimiteLogin } from "../middleware/limiteLogin";

const corpoLogin = z.object({ email: z.string().email().max(200), senha: z.string().min(1).max(200) });

export function rotasAuth(db: Banco) {
  const router = Router();
  const limite = criarLimiteLogin();

  router.post(
    "/login",
    assincrono(async (req, res) => {
      const dados = corpoLogin.safeParse(req.body);
      if (!dados.success) return res.status(400).json({ erro: "dados_invalidos" });
      const email = dados.data.email.toLowerCase();
      const chaves = [`email:${email}`, `ip:${req.ip}`];
      if (limite.bloqueado(chaves)) {
        return res.status(429).json({ erro: "muitas_tentativas", mensagem: "aguarde 15 minutos" });
      }
      const consultor = await db.consultorPorEmail(email);
      if (!consultor || !conferirSenha(dados.data.senha, consultor.senhaHash)) {
        limite.registrarFalha(chaves);
        return res.status(401).json({ erro: "credenciais_invalidas", mensagem: "usuário ou senha inválidos" });
      }
      limite.limpar(chaves);
      const { token, expiraEm } = emitirToken(consultor.id);
      res.json({ token, expiraEm, consultor: { id: consultor.id, nome: consultor.nome } });
    }),
  );

  return router;
}
