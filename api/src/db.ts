// Banco em memória para desenvolvimento local e testes.
// Em produção a API usa PostgreSQL (RDS): o esquema equivalente, com as mesmas restrições de
// unicidade que garantem a idempotência, está em db/schema.sql.
//
// Regra importante deste arquivo: toda operação "verifica e insere" roda num bloco síncrono,
// sem await no meio. Isso reproduz o INSERT ... ON CONFLICT DO NOTHING do PostgreSQL e evita
// que dois reenvios simultâneos da mesma visita criem dois registros.

import crypto from "crypto";
import { gerarHashSenha } from "./seguranca/senha";

export type Consultor = { id: number; nome: string; email: string; senhaHash: string; regiao: string };
export type Produtor = {
  id: number;
  nome: string;
  cpf: string;
  fazenda: string;
  municipio: string;
  uf: string;
  lat: number;
  lng: number;
  consultorId: number;
  proximaVisita: string | null;
};
export type Produto = { id: number; nome: string; unidade: string; ativo: boolean };

export type StatusVisita = "em_andamento" | "aguardando_fotos" | "concluida";
export type Sinalizacao = { tipo: string; detalhe: string };
export type FotoDeclarada = {
  id: string;
  ocorrenciaId: string | null;
  tiradaEm: string;
  lat: number | null;
  lng: number | null;
  tamanhoBytes: number;
  sha256: string;
};

export type Visita = {
  id: number; // id interno (a v1 continua usando)
  uuid: string | null; // id gerado no aparelho (v2) — único
  origem: "v1" | "v2";
  consultorId: number;
  produtorId: number;
  status: StatusVisita;
  checkinEm: string; // RN02: hora do check-in no aparelho (na v1 era a hora do servidor)
  recebidaEm: string; // quando chegou ao servidor
  lat: number | null;
  lng: number | null;
  distanciaSedeKm: number | null;
  checklist: any;
  confirmadoPor: string | null;
  confirmadoEm: string | null;
  retornoEm: string | null;
  sinalizacoes: Sinalizacao[];
  hashConteudo: string | null;
  fotosDeclaradas: FotoDeclarada[];
};

export type Foto = {
  id: number;
  uuid: string | null;
  visitaId: number;
  ocorrenciaId: string | null;
  tiradaEm: string | null;
  lat: number | null;
  lng: number | null;
  tamanhoBytes: number;
  sha256: string;
  conteudo: Buffer | null; // v2: binário (em produção vai para o S3)
  base64: string | null; // v1 legado
  criadaEm: string;
};

export type Recomendacao = {
  id: number;
  uuid: string | null;
  visitaId: number;
  produtoId: number;
  dose: number;
  observacao: string;
  produtoInativo: boolean; // RN06: aceito, mas sinalizado para revisão
};

export type HistoricoRetorno = {
  visitaId: number;
  produtorId: number;
  consultorId: number;
  dataVisita: string; // AAAA-MM-DD local do check-in
  dataSugerida: string; // AAAA-MM-DD
  registradoEm: string;
};

export type ResumoVisita = Omit<Visita, "fotosDeclaradas" | "hashConteudo"> & {
  produtor: Omit<Produtor, "cpf"> | undefined;
  qtdFotos: number;
  qtdRecomendacoes: number;
};

function sementeConsultores(): Consultor[] {
  const senha = gerarHashSenha("campo123");
  return [
    { id: 1, nome: "Ana Souza", email: "ana.souza@exemplo.com", senhaHash: senha, regiao: "Centro-Oeste" },
    { id: 2, nome: "Bruno Lima", email: "bruno.lima@exemplo.com", senhaHash: senha, regiao: "Centro-Norte" },
  ];
}

function sementeProdutores(): Produtor[] {
  return [
    { id: 1, nome: "José Carvalho", cpf: "123.456.789-00", fazenda: "Fazenda Boa Vista", municipio: "Rio Verde", uf: "GO", lat: -17.7923, lng: -50.9192, consultorId: 1, proximaVisita: null },
    { id: 2, nome: "Maria Pereira", cpf: "987.654.321-00", fazenda: "Sítio Esperança", municipio: "Jataí", uf: "GO", lat: -17.8814, lng: -51.7144, consultorId: 1, proximaVisita: "2026-12-10" },
    { id: 3, nome: "Carlos Mendes", cpf: "456.789.123-00", fazenda: "Fazenda Santa Rita", municipio: "Sorriso", uf: "MT", lat: -12.5425, lng: -55.7211, consultorId: 1, proximaVisita: null },
    { id: 4, nome: "Luiza Rocha", cpf: "321.654.987-00", fazenda: "Fazenda Três Irmãos", municipio: "Balsas", uf: "MA", lat: -7.5325, lng: -46.0356, consultorId: 2, proximaVisita: null },
  ];
}

function sementeProdutos(): Produto[] {
  return [
    { id: 1, nome: "Fungicida Alfa 250 EC", unidade: "L/ha", ativo: true },
    { id: 2, nome: "Inseticida Beta 100 SC", unidade: "L/ha", ativo: true },
    { id: 3, nome: "Herbicida Gama 480 SL", unidade: "L/ha", ativo: true },
    { id: 4, nome: "Foliar Delta Boro", unidade: "kg/ha", ativo: true },
    { id: 5, nome: "Inseticida Ômega 50 WG", unidade: "kg/ha", ativo: false },
  ];
}

function sementeVisitas(): Visita[] {
  const base = { origem: "v1" as const, uuid: null, distanciaSedeKm: null, sinalizacoes: [], hashConteudo: null, fotosDeclaradas: [] };
  return [
    { ...base, id: 1, consultorId: 1, produtorId: 2, status: "concluida", checkinEm: "2026-11-03T13:10:00.000Z", recebidaEm: "2026-11-03T13:10:00.000Z", lat: -17.8811, lng: -51.714, checklist: { cultura: "soja", estadio: "V6", pragas: [{ nome: "Lagarta", nivel: "medio" }] }, confirmadoPor: "Maria Pereira", confirmadoEm: "2026-11-03T14:02:00.000Z", retornoEm: "2026-12-10" },
    { ...base, id: 2, consultorId: 1, produtorId: 1, status: "concluida", checkinEm: "2026-11-10T12:30:00.000Z", recebidaEm: "2026-11-10T12:30:00.000Z", lat: -17.792, lng: -50.919, checklist: { cultura: "milho", estadio: "V4", pragas: [] }, confirmadoPor: "José Carvalho", confirmadoEm: "2026-11-10T13:15:00.000Z", retornoEm: null },
  ];
}

const sha256 = (dados: Buffer | string) => crypto.createHash("sha256").update(dados).digest("hex");

export type Banco = ReturnType<typeof criarBanco>;

export function criarBanco(opcoes: { latenciaMs?: number } = {}) {
  const latencia = opcoes.latenciaMs ?? 25;
  // Simula a latência de uma consulta ao banco.
  const esperar = () => (latencia > 0 ? new Promise((r) => setTimeout(r, latencia)) : Promise.resolve());

  const consultores = sementeConsultores();
  const produtores = sementeProdutores();
  const produtos = sementeProdutos();
  const visitas = sementeVisitas();
  const fotos: Foto[] = [];
  const recomendacoes: Recomendacao[] = [
    { id: 1, uuid: null, visitaId: 1, produtoId: 2, dose: 0.3, observacao: "Aplicar ao fim da tarde", produtoInativo: false },
  ];
  const historicoRetorno: HistoricoRetorno[] = [
    { visitaId: 1, produtorId: 2, consultorId: 1, dataVisita: "2026-11-03", dataSugerida: "2026-12-10", registradoEm: "2026-11-03T14:02:00.000Z" },
  ];

  let seqVisita = visitas.length;
  let seqFoto = 0;
  let seqRecomendacao = recomendacoes.length;

  const semCpf = (p: Produtor | undefined) => {
    if (!p) return undefined;
    const { cpf: _cpf, ...resto } = p;
    return resto;
  };

  // RN08: cada produtor tem uma única "próxima visita". Ela é recalculada a partir do histórico:
  // entre as datas sugeridas depois da visita mais recente ao produtor, vale a mais próxima.
  // Como é uma função do histórico (e não de "quem chegou por último"), o resultado é o mesmo
  // qualquer que seja a ordem em que as visitas offline chegam ao servidor.
  function recalcularProximaVisita(produtorId: number) {
    const p = produtores.find((x) => x.id === produtorId);
    if (!p) return;
    const hist = historicoRetorno.filter((h) => h.produtorId === produtorId);
    if (!hist.length) return;
    const ultimaVisita = hist.reduce((m, h) => (h.dataVisita > m ? h.dataVisita : m), "");
    const futuras = hist.map((h) => h.dataSugerida).filter((d) => d > ultimaVisita).sort();
    p.proximaVisita = futuras[0] ?? null;
  }

  return {
    // ---------------- consultores / catálogo ----------------
    async consultorPorEmail(email: string) {
      await esperar();
      return consultores.find((c) => c.email === email);
    },
    async produtoresDoConsultor(consultorId: number) {
      await esperar();
      // Minimização (LGPD): o CPF não é necessário no aparelho e não sai na listagem.
      return produtores.filter((p) => p.consultorId === consultorId).map(semCpf);
    },
    async produtor(id: number) {
      await esperar();
      return produtores.find((p) => p.id === id);
    },
    async produtos() {
      await esperar();
      return produtos.map((p) => ({ ...p }));
    },
    async produto(id: number) {
      await esperar();
      return produtos.find((p) => p.id === id);
    },
    async definirProdutoAtivo(id: number, ativo: boolean) {
      const p = produtos.find((x) => x.id === id);
      if (p) p.ativo = ativo;
    },
    async historicoRetornoDoProdutor(produtorId: number) {
      await esperar();
      return historicoRetorno.filter((h) => h.produtorId === produtorId);
    },

    // ---------------- leitura de visitas ----------------
    // Uma única "consulta" com agregados (antes: 3 consultas por visita, N+1).
    async resumoVisitasDoConsultor(consultorId: number): Promise<ResumoVisita[]> {
      await esperar();
      const minhas = visitas.filter((v) => v.consultorId === consultorId);
      const qtdFotos = new Map<number, number>();
      for (const f of fotos) qtdFotos.set(f.visitaId, (qtdFotos.get(f.visitaId) || 0) + 1);
      const qtdRecs = new Map<number, number>();
      for (const r of recomendacoes) qtdRecs.set(r.visitaId, (qtdRecs.get(r.visitaId) || 0) + 1);
      return minhas
        .map(({ fotosDeclaradas: _f, hashConteudo: _h, ...v }) => ({
          ...v,
          produtor: semCpf(produtores.find((p) => p.id === v.produtorId)),
          qtdFotos: qtdFotos.get(v.id) || 0,
          qtdRecomendacoes: qtdRecs.get(v.id) || 0,
        }))
        .sort((a, b) => (a.checkinEm < b.checkinEm ? 1 : -1));
    },
    async visita(id: number) {
      await esperar();
      return visitas.find((v) => v.id === id);
    },
    async visitaPorUuid(uuid: string) {
      await esperar();
      return visitas.find((v) => v.uuid === uuid);
    },
    async fotosDaVisita(visitaId: number) {
      await esperar();
      return fotos.filter((f) => f.visitaId === visitaId);
    },
    async recomendacoesDaVisita(visitaId: number) {
      await esperar();
      return recomendacoes.filter((r) => r.visitaId === visitaId);
    },

    // ---------------- v2: escrita idempotente ----------------
    /**
     * Registra a visita inteira de uma vez, identificada pelo UUID gerado no aparelho.
     * Equivale a: INSERT INTO visita (uuid, ...) ON CONFLICT (uuid) DO NOTHING RETURNING ...
     * Se a visita já existe, devolve a existente com criada=false (o chamador compara o hash).
     */
    async registrarVisitaV2(dados: {
      uuid: string;
      consultorId: number;
      produtorId: number;
      checkinEm: string;
      dataVisita: string;
      lat: number | null;
      lng: number | null;
      distanciaSedeKm: number | null;
      checklist: any;
      confirmadoPor: string;
      confirmadoEm: string;
      retornoEm: string;
      sinalizacoes: Sinalizacao[];
      hashConteudo: string;
      fotosDeclaradas: FotoDeclarada[];
      recomendacoes: { uuid: string; produtoId: number; dose: number; observacao: string; produtoInativo: boolean }[];
    }): Promise<{ criada: boolean; visita: Visita }> {
      await esperar();
      // ---- bloco atômico (sem await) ----
      const existente = visitas.find((v) => v.uuid === dados.uuid);
      if (existente) return { criada: false, visita: existente };
      const agora = new Date().toISOString();
      const nova: Visita = {
        id: ++seqVisita,
        uuid: dados.uuid,
        origem: "v2",
        consultorId: dados.consultorId,
        produtorId: dados.produtorId,
        status: dados.fotosDeclaradas.length ? "aguardando_fotos" : "concluida",
        checkinEm: dados.checkinEm,
        recebidaEm: agora,
        lat: dados.lat,
        lng: dados.lng,
        distanciaSedeKm: dados.distanciaSedeKm,
        checklist: dados.checklist,
        confirmadoPor: dados.confirmadoPor,
        confirmadoEm: dados.confirmadoEm,
        retornoEm: dados.retornoEm,
        sinalizacoes: dados.sinalizacoes,
        hashConteudo: dados.hashConteudo,
        fotosDeclaradas: dados.fotosDeclaradas,
      };
      visitas.push(nova);
      for (const r of dados.recomendacoes) {
        // UNIQUE (uuid) na tabela de recomendações.
        if (recomendacoes.some((x) => x.uuid === r.uuid)) continue;
        recomendacoes.push({ id: ++seqRecomendacao, visitaId: nova.id, ...r });
      }
      // UNIQUE (visita_id) no histórico de retorno: um registro por visita.
      if (!historicoRetorno.some((h) => h.visitaId === nova.id)) {
        historicoRetorno.push({
          visitaId: nova.id,
          produtorId: nova.produtorId,
          consultorId: nova.consultorId,
          dataVisita: dados.dataVisita,
          dataSugerida: dados.retornoEm,
          registradoEm: agora,
        });
        recalcularProximaVisita(nova.produtorId);
      }
      // ---- fim do bloco atômico ----
      return { criada: true, visita: nova };
    },

    /**
     * Grava uma foto já validada (conteúdo completo e hash conferido).
     * Equivale a INSERT INTO foto (uuid, ...) ON CONFLICT (uuid) DO NOTHING.
     */
    async registrarFotoV2(visitaId: number, meta: FotoDeclarada, conteudo: Buffer): Promise<{ criada: boolean; foto: Foto }> {
      await esperar();
      // ---- bloco atômico ----
      const existente = fotos.find((f) => f.uuid === meta.id);
      if (existente) return { criada: false, foto: existente };
      const foto: Foto = {
        id: ++seqFoto,
        uuid: meta.id,
        visitaId,
        ocorrenciaId: meta.ocorrenciaId,
        tiradaEm: meta.tiradaEm,
        lat: meta.lat,
        lng: meta.lng,
        tamanhoBytes: conteudo.length,
        sha256: meta.sha256,
        conteudo,
        base64: null,
        criadaEm: new Date().toISOString(),
      };
      fotos.push(foto);
      const v = visitas.find((x) => x.id === visitaId);
      if (v && v.status === "aguardando_fotos") {
        const recebidas = new Set(fotos.filter((f) => f.visitaId === visitaId).map((f) => f.uuid));
        if (v.fotosDeclaradas.every((d) => recebidas.has(d.id))) v.status = "concluida";
      }
      // ---- fim ----
      return { criada: true, foto };
    },

    // ---------------- v1 legado (apps 3.4.x e anteriores) ----------------
    // Mitigação de duplicidade no servidor enquanto os apps antigos não são atualizados:
    // o app antigo reenvia o check-in quando a resposta se perde (timeout). Um check-in do mesmo
    // consultor para o mesmo produtor, ainda vazio, criado há menos de 10 minutos, é a mesma visita.
    async criarVisitaV1(dados: { consultorId: number; produtorId: number; lat: number; lng: number; distanciaSedeKm: number; sinalizacoes: Sinalizacao[] }) {
      await esperar();
      const agora = Date.now();
      const recente = visitas.find(
        (v) =>
          v.origem === "v1" &&
          v.consultorId === dados.consultorId &&
          v.produtorId === dados.produtorId &&
          v.status === "em_andamento" &&
          v.checklist === null &&
          agora - Date.parse(v.recebidaEm) < 10 * 60 * 1000,
      );
      if (recente) return { criada: false, visita: recente };
      const iso = new Date(agora).toISOString();
      const nova: Visita = {
        id: ++seqVisita,
        uuid: null,
        origem: "v1",
        consultorId: dados.consultorId,
        produtorId: dados.produtorId,
        status: "em_andamento",
        checkinEm: iso,
        recebidaEm: iso,
        lat: dados.lat,
        lng: dados.lng,
        distanciaSedeKm: dados.distanciaSedeKm,
        checklist: null,
        confirmadoPor: null,
        confirmadoEm: null,
        retornoEm: null,
        sinalizacoes: dados.sinalizacoes,
        hashConteudo: null,
        fotosDeclaradas: [],
      };
      visitas.push(nova);
      return { criada: true, visita: nova };
    },
    async atualizarVisita(id: number, campos: Partial<Visita>) {
      await esperar();
      const v = visitas.find((x) => x.id === id);
      if (!v) return undefined;
      Object.assign(v, campos);
      return v;
    },
    // Reenvio da mesma foto (mesmo conteúdo) para a mesma visita não cria outra.
    async criarFotoV1(visitaId: number, base64: string) {
      await esperar();
      const hash = sha256(base64);
      const existente = fotos.find((f) => f.visitaId === visitaId && f.sha256 === hash);
      if (existente) return { criada: false, foto: existente };
      const f: Foto = {
        id: ++seqFoto,
        uuid: null,
        visitaId,
        ocorrenciaId: null,
        tiradaEm: null,
        lat: null,
        lng: null,
        tamanhoBytes: Math.floor((base64.length * 3) / 4),
        sha256: hash,
        conteudo: null,
        base64,
        criadaEm: new Date().toISOString(),
      };
      fotos.push(f);
      return { criada: true, foto: f };
    },
    // Reenvio da mesma recomendação (produto, dose e observação iguais) não cria outra.
    async criarRecomendacaoV1(dados: { visitaId: number; produtoId: number; dose: number; observacao: string; produtoInativo: boolean }) {
      await esperar();
      const existente = recomendacoes.find(
        (r) => r.visitaId === dados.visitaId && r.produtoId === dados.produtoId && r.dose === dados.dose && r.observacao === dados.observacao,
      );
      if (existente) return { criada: false, recomendacao: existente };
      const r: Recomendacao = { id: ++seqRecomendacao, uuid: null, ...dados };
      recomendacoes.push(r);
      return { criada: true, recomendacao: r };
    },
    async registrarRetornoV1(visita: Visita, data: string) {
      await esperar();
      if (!historicoRetorno.some((h) => h.visitaId === visita.id)) {
        historicoRetorno.push({
          visitaId: visita.id,
          produtorId: visita.produtorId,
          consultorId: visita.consultorId,
          dataVisita: visita.checkinEm.slice(0, 10),
          dataSugerida: data,
          registradoEm: new Date().toISOString(),
        });
      }
      recalcularProximaVisita(visita.produtorId);
    },

    // Usado só nos testes para conferir o estado sem passar pela API.
    _inspecionar() {
      return { visitas, fotos, recomendacoes, historicoRetorno, produtores };
    },
  };
}
