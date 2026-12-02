import express from "express";
import { criarBanco, Banco } from "./db";
import { autenticar } from "./middleware/auth";
import { idRequisicao, naoEncontrado, tratarErros } from "./middleware/erros";
import { rotasAuth } from "./routes/auth";
import { rotasCatalogo } from "./routes/catalogo";
import { rotasVisitasV1 } from "./routes/visitasV1";
import { rotasVisitasV2 } from "./routes/visitasV2";
import { CORS_ORIGENS, LIMITE_FOTOS_V1, LIMITE_JSON, VERSAO_MINIMA_APP } from "./config";

export function criarApp(db: Banco = criarBanco()) {
  const app = express();
  app.disable("x-powered-by");

  app.use(idRequisicao);
  app.use((req, res, next) => {
    // CORS só para as origens configuradas (Expo Web em desenvolvimento). O app nativo não usa CORS.
    const origem = req.headers.origin;
    if (origem && CORS_ORIGENS.includes(origem)) {
      res.header("Access-Control-Allow-Origin", origem);
      res.header("Vary", "Origin");
      res.header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Request-Id");
      res.header("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,OPTIONS");
    }
    res.header("X-Content-Type-Options", "nosniff");
    if (req.method === "OPTIONS") return res.sendStatus(204);
    next();
  });

  // Rota legada de fotos em base64 (apps antigos) precisa de limite maior; todo o resto, 1 MB.
  app.use("/visitas/:id/fotos", express.json({ limit: LIMITE_FOTOS_V1 }));
  app.use(express.json({ limit: LIMITE_JSON }));

  app.get("/health", (_req, res) => res.json({ ok: true }));
  app.get("/config/app", (_req, res) => res.json({ versaoMinima: VERSAO_MINIMA_APP }));

  app.use("/auth", rotasAuth(db));
  app.use("/catalogo", autenticar, rotasCatalogo(db));
  app.use("/visitas", autenticar, rotasVisitasV1(db)); // v1 legado
  app.use("/v2/visitas", autenticar, rotasVisitasV2(db));

  app.use(naoEncontrado);
  app.use(tratarErros);
  return app;
}
