import express from "express";
import { db } from "./db";
import { API_KEY, autenticar, criarSessao } from "./middleware/auth";
import visitas from "./routes/visitas";
import catalogo from "./routes/catalogo";
import { PORTA } from "./config";

const app = express();

app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Headers", "*");
  res.header("Access-Control-Allow-Methods", "GET,POST,PATCH,OPTIONS");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});
app.use(express.json({ limit: "50mb" }));

app.get("/health", (_req, res) => res.json({ ok: true }));

app.post("/auth/login", async (req, res) => {
  if (req.headers["x-api-key"] !== API_KEY) return res.status(401).json({ erro: "api key inválida" });
  const consultor = await db.consultorPorEmail(req.body.email);
  if (!consultor || consultor.senha !== req.body.senha) {
    return res.status(401).json({ erro: "usuário ou senha inválidos" });
  }
  res.json({ token: criarSessao(consultor.id), consultor: { id: consultor.id, nome: consultor.nome } });
});

app.use("/catalogo", autenticar, catalogo);
app.use("/visitas", autenticar, visitas);

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ erro: err.message, stack: err.stack });
});

app.listen(PORTA, () => console.log(`API do App do Consultor rodando na porta ${PORTA}`));
