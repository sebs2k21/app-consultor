// Orquestra a fila no aparelho: quando sincronizar e como a interface fica sabendo.
//
// Gatilhos em primeiro plano:
//   - rede voltou (expo-network)            -> envia na hora, ignorando a espera
//   - app voltou para a frente (AppState)   -> envia o que já passou da espera
//   - visita finalizada / botão "Sincronizar agora"
//   - a cada 60 s enquanto o app está aberto
// Em segundo plano: tarefa periódica do sistema (ver segundoPlano.ts).
import { AppState, type AppStateStatus } from "react-native";
import * as Network from "expo-network";
import { useEffect, useState } from "react";
import { abrirBanco } from "../armazenamento/banco";
import { RepositorioSqlite, type ResumoFila } from "../armazenamento/repositorioSqlite";
import type { Sessao } from "../armazenamento/sessao";
import { buscarProdutores, buscarProdutos } from "../api/cliente";
import { criarMotorSincronizacao, type MotorSincronizacao, type ResultadoSincronizacao } from "../nucleo/motorSincronizacao";
import { criarTransporteHttp } from "./transporteHttp";

export type EstadoSincronizacao = {
  online: boolean | null;
  sincronizando: boolean;
  fila: ResumoFila;
  ultimaSincronizacaoEm: string | null;
  ultimoResultado: ResultadoSincronizacao | null;
  versao: number; // muda a cada alteração: telas recarregam a lista
};

const filaVazia: ResumoFila = { rascunhos: 0, pendentes: 0, comErro: 0, maisAntigaPendenteEm: null };
let estado: EstadoSincronizacao = { online: null, sincronizando: false, fila: filaVazia, ultimaSincronizacaoEm: null, ultimoResultado: null, versao: 0 };
const ouvintes = new Set<(e: EstadoSincronizacao) => void>();

let sessaoAtual: Sessao | null = null;
let repo: RepositorioSqlite | null = null;
let motor: MotorSincronizacao | null = null;
let limpezas: (() => void)[] = [];

function publicar(parcial: Partial<EstadoSincronizacao>) {
  estado = { ...estado, ...parcial, versao: estado.versao + 1 };
  ouvintes.forEach((o) => o(estado));
}

async function atualizarFila() {
  if (repo && sessaoAtual) publicar({ fila: await repo.resumoFila(sessaoAtual.consultorId) });
}

export async function obterRepositorio(): Promise<RepositorioSqlite> {
  if (!repo) repo = new RepositorioSqlite(await abrirBanco());
  return repo;
}

/** Usado pela tarefa em segundo plano para reaproveitar o motor quando o app está vivo. */
export const motorAtivo = () => motor;

export async function iniciarSincronizacao(sessao: Sessao) {
  pararSincronizacao();
  sessaoAtual = sessao;
  const r = await obterRepositorio();
  motor = criarMotorSincronizacao({
    repo: r,
    transporte: criarTransporteHttp(() => sessaoAtual?.token ?? null),
    consultorId: () => sessaoAtual?.consultorId ?? null,
    aoMudar: () => void atualizarFila(),
  });

  const sub = Network.addNetworkStateListener((e) => {
    const online = !!e.isConnected && e.isInternetReachable !== false;
    const voltou = online && estado.online === false;
    publicar({ online });
    if (voltou) void sincronizarAgora({ ignorarEspera: true });
  });
  const subApp = AppState.addEventListener("change", (s: AppStateStatus) => {
    if (s === "active") void sincronizarAgora();
  });
  const intervalo = setInterval(() => void sincronizarAgora(), 60_000);
  limpezas = [() => sub.remove(), () => subApp.remove(), () => clearInterval(intervalo)];

  Network.getNetworkStateAsync()
    .then((e) => publicar({ online: !!e.isConnected && e.isInternetReachable !== false }))
    .catch(() => undefined);

  await r.limparSincronizadasAntigas();
  await atualizarFila();
  void atualizarCatalogo();
  void sincronizarAgora({ ignorarEspera: true });
}

export function pararSincronizacao() {
  limpezas.forEach((f) => f());
  limpezas = [];
  motor = null;
  sessaoAtual = null;
}

export async function sincronizarAgora(opcoes: { ignorarEspera?: boolean } = {}) {
  if (!motor) return null;
  publicar({ sincronizando: true });
  try {
    const resultado = await motor.sincronizar(opcoes);
    publicar({ ultimoResultado: resultado, ...(resultado.sincronizadas ? { ultimaSincronizacaoEm: new Date().toISOString() } : {}) });
    return resultado;
  } finally {
    publicar({ sincronizando: false });
    await atualizarFila();
  }
}

/** Baixa a carteira de produtores e o catálogo para trabalhar sem sinal. Falha em silêncio offline. */
export async function atualizarCatalogo(): Promise<boolean> {
  if (!sessaoAtual) return false;
  const s = sessaoAtual;
  try {
    const [produtores, produtos] = await Promise.all([buscarProdutores(s.token), buscarProdutos(s.token)]);
    const r = await obterRepositorio();
    await r.salvarCache(`produtores:${s.consultorId}`, produtores);
    await r.salvarCache(`produtos:${s.consultorId}`, produtos);
    publicar({});
    return true;
  } catch {
    return false;
  }
}

export function notificarMudanca() {
  void atualizarFila();
}

export function useEstadoSincronizacao() {
  const [e, setE] = useState(estado);
  useEffect(() => {
    ouvintes.add(setE);
    setE(estado);
    return () => {
      ouvintes.delete(setE);
    };
  }, []);
  return e;
}
