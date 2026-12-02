// Banco em memória para desenvolvimento local.
// Em produção a API usa PostgreSQL (RDS). Cada chamada simula a latência de uma consulta.

const LATENCIA_MS = 25;
const esperar = () => new Promise((r) => setTimeout(r, LATENCIA_MS));

export type Consultor = { id: number; nome: string; email: string; senha: string; regiao: string };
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
export type Visita = {
  id: number;
  consultorId: number;
  produtorId: number;
  status: string;
  checkinEm: string;
  lat: number;
  lng: number;
  checklist: any;
  confirmadoPor: string | null;
  confirmadoEm: string | null;
  retornoEm: string | null;
};
export type Foto = { id: number; visitaId: number; base64: string; criadaEm: string };
export type Recomendacao = { id: number; visitaId: number; produtoId: number; dose: number; observacao: string };

const consultores: Consultor[] = [
  { id: 1, nome: "Ana Souza", email: "ana.souza@exemplo.com", senha: "campo123", regiao: "Centro-Oeste" },
  { id: 2, nome: "Bruno Lima", email: "bruno.lima@exemplo.com", senha: "campo123", regiao: "Centro-Norte" },
];

const produtores: Produtor[] = [
  { id: 1, nome: "José Carvalho", cpf: "123.456.789-00", fazenda: "Fazenda Boa Vista", municipio: "Rio Verde", uf: "GO", lat: -17.7923, lng: -50.9192, consultorId: 1, proximaVisita: null },
  { id: 2, nome: "Maria Pereira", cpf: "987.654.321-00", fazenda: "Sítio Esperança", municipio: "Jataí", uf: "GO", lat: -17.8814, lng: -51.7144, consultorId: 1, proximaVisita: "2026-12-10" },
  { id: 3, nome: "Carlos Mendes", cpf: "456.789.123-00", fazenda: "Fazenda Santa Rita", municipio: "Sorriso", uf: "MT", lat: -12.5425, lng: -55.7211, consultorId: 1, proximaVisita: null },
  { id: 4, nome: "Luiza Rocha", cpf: "321.654.987-00", fazenda: "Fazenda Três Irmãos", municipio: "Balsas", uf: "MA", lat: -7.5325, lng: -46.0356, consultorId: 2, proximaVisita: null },
];

const produtos: Produto[] = [
  { id: 1, nome: "Fungicida Alfa 250 EC", unidade: "L/ha", ativo: true },
  { id: 2, nome: "Inseticida Beta 100 SC", unidade: "L/ha", ativo: true },
  { id: 3, nome: "Herbicida Gama 480 SL", unidade: "L/ha", ativo: true },
  { id: 4, nome: "Foliar Delta Boro", unidade: "kg/ha", ativo: true },
  { id: 5, nome: "Inseticida Ômega 50 WG", unidade: "kg/ha", ativo: false },
];

const visitas: Visita[] = [
  { id: 1, consultorId: 1, produtorId: 2, status: "concluida", checkinEm: "2026-11-03T13:10:00.000Z", lat: -17.8811, lng: -51.7140, checklist: { cultura: "soja", estadio: "V6", pragas: [{ nome: "Lagarta", nivel: "medio" }] }, confirmadoPor: "Maria Pereira", confirmadoEm: "2026-11-03T14:02:00.000Z", retornoEm: "2026-12-10" },
  { id: 2, consultorId: 1, produtorId: 1, status: "concluida", checkinEm: "2026-11-10T12:30:00.000Z", lat: -17.7920, lng: -50.9190, checklist: { cultura: "milho", estadio: "V4", pragas: [] }, confirmadoPor: "José Carvalho", confirmadoEm: "2026-11-10T13:15:00.000Z", retornoEm: null },
];
const fotos: Foto[] = [];
const recomendacoes: Recomendacao[] = [
  { id: 1, visitaId: 1, produtoId: 2, dose: 0.3, observacao: "Aplicar ao fim da tarde" },
];

let seqVisita = visitas.length;
let seqFoto = 0;
let seqRecomendacao = recomendacoes.length;

export const db = {
  async consultorPorEmail(email: string) {
    await esperar();
    return consultores.find((c) => c.email === email);
  },
  async produtoresDoConsultor(consultorId: number) {
    await esperar();
    return produtores.filter((p) => p.consultorId === consultorId);
  },
  async produtor(id: number) {
    await esperar();
    return produtores.find((p) => p.id === id);
  },
  async atualizarProximaVisita(produtorId: number, data: string) {
    await esperar();
    const p = produtores.find((x) => x.id === produtorId);
    p.proximaVisita = data;
    return p;
  },
  async produtos() {
    await esperar();
    return produtos;
  },
  async visitasDoConsultor(consultorId: number) {
    await esperar();
    return visitas.filter((v) => v.consultorId === consultorId);
  },
  async visita(id: number) {
    await esperar();
    return visitas.find((v) => v.id === id);
  },
  async criarVisita(dados: Omit<Visita, "id">) {
    await esperar();
    const nova = { id: ++seqVisita, ...dados };
    visitas.push(nova);
    return nova;
  },
  async atualizarVisita(id: number, campos: Partial<Visita>) {
    await esperar();
    const v = visitas.find((x) => x.id === id);
    Object.assign(v, campos);
    return v;
  },
  async fotosDaVisita(visitaId: number) {
    await esperar();
    return fotos.filter((f) => f.visitaId === visitaId);
  },
  async criarFoto(visitaId: number, base64: string) {
    await esperar();
    const f = { id: ++seqFoto, visitaId, base64, criadaEm: new Date().toISOString() };
    fotos.push(f);
    return f;
  },
  async recomendacoesDaVisita(visitaId: number) {
    await esperar();
    return recomendacoes.filter((r) => r.visitaId === visitaId);
  },
  async criarRecomendacao(dados: Omit<Recomendacao, "id">) {
    await esperar();
    const r = { id: ++seqRecomendacao, ...dados };
    recomendacoes.push(r);
    return r;
  },
};
