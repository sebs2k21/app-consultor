import { Router } from "express";
import { db } from "../db";
import { GEOFENCE_ATIVO, RAIO_CHECKIN_KM } from "../config";

const router = Router();

function distanciaKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// Histórico de visitas do consultor
router.get("/", async (req, res) => {
  const lista = await db.visitasDoConsultor((req as any).consultorId);
  const resultado = [];
  for (const v of lista) {
    const produtor = await db.produtor(v.produtorId);
    const fotos = await db.fotosDaVisita(v.id);
    const recs = await db.recomendacoesDaVisita(v.id);
    resultado.push({ ...v, produtor, qtdFotos: fotos.length, qtdRecomendacoes: recs.length });
  }
  res.json(resultado);
});

router.get("/:id", async (req, res) => {
  const visita = await db.visita(Number(req.params.id));
  if (!visita) return res.status(404).json({ erro: "visita não encontrada" });
  const produtor = await db.produtor(visita.produtorId);
  const fotos = await db.fotosDaVisita(visita.id);
  const recomendacoes = await db.recomendacoesDaVisita(visita.id);
  res.json({ ...visita, produtor, fotos, recomendacoes });
});

// Check-in: abre a visita
router.post("/", async (req, res) => {
  const { produtorId, lat, lng } = req.body;
  const produtor = await db.produtor(produtorId);
  console.log("check-in", (req as any).consultorId, produtor.nome, produtor.cpf, lat, lng);

  if (GEOFENCE_ATIVO) {
    const d = distanciaKm(lat, lng, produtor.lat, produtor.lng);
    if (d > RAIO_CHECKIN_KM) {
      return res.status(422).json({ erro: `fora da propriedade (${d.toFixed(1)} km)` });
    }
  }

  const visita = await db.criarVisita({
    consultorId: (req as any).consultorId,
    produtorId,
    status: "em_andamento",
    checkinEm: new Date().toISOString(),
    lat,
    lng,
    checklist: null,
    confirmadoPor: null,
    confirmadoEm: null,
    retornoEm: null,
  });
  res.status(201).json(visita);
});

router.patch("/:id/checklist", async (req, res) => {
  const visita = await db.atualizarVisita(Number(req.params.id), { checklist: req.body });
  res.json(visita);
});

router.post("/:id/fotos", async (req, res) => {
  const id = Number(req.params.id);
  const salvas = [];
  for (const base64 of req.body.fotos) {
    salvas.push(await db.criarFoto(id, base64));
  }
  res.status(201).json({ qtd: salvas.length });
});

router.post("/:id/recomendacoes", async (req, res) => {
  const id = Number(req.params.id);
  for (const item of req.body.itens) {
    await db.criarRecomendacao({ visitaId: id, produtoId: item.produtoId, dose: item.dose, observacao: item.observacao });
  }
  res.status(201).json({ ok: true });
});

router.post("/:id/confirmacao", async (req, res) => {
  const visita = await db.atualizarVisita(Number(req.params.id), {
    confirmadoPor: req.body.nome,
    confirmadoEm: new Date().toISOString(),
  });
  res.json(visita);
});

router.post("/:id/retorno", async (req, res) => {
  const id = Number(req.params.id);
  const visita = await db.visita(id);
  await db.atualizarProximaVisita(visita.produtorId, req.body.data);
  const atualizada = await db.atualizarVisita(id, { retornoEm: req.body.data, status: "concluida" });
  res.json(atualizada);
});

export default router;
