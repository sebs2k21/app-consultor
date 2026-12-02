import type { SQLiteDatabase } from "expo-sqlite";
import type { RepositorioSincronizacao } from "../nucleo/motorSincronizacao";
import type { FotoLocal, ProdutoCache, ProdutorCache, VisitaLocal } from "../nucleo/tipos";
import { RETENCAO_SINCRONIZADAS_DIAS } from "../nucleo/regras";
import { apagarArquivoSilencioso } from "./arquivos";

type LinhaVisita = {
  id: string;
  consultor_id: number;
  produtor_id: number;
  produtor_nome: string;
  fazenda: string;
  etapa: number;
  estado: VisitaLocal["estado"];
  dados: string;
  criada_em: string;
  finalizada_em: string | null;
  visita_enviada: number;
  tentativas: number;
  proxima_tentativa_em: string | null;
  ultimo_erro: string | null;
  sincronizada_em: string | null;
};
type LinhaFoto = {
  id: string;
  visita_id: string;
  ocorrencia_id: string | null;
  arquivo: string;
  tirada_em: string;
  lat: number | null;
  lng: number | null;
  tamanho_bytes: number;
  sha256: string;
  enviada: number;
};

// Campos de conteúdo da visita vão juntos numa coluna JSON; os de controle da fila, em colunas.
type Dados = Pick<VisitaLocal, "checkin" | "checklist" | "recomendacoes" | "confirmacao" | "retorno" | "sinalizacoes">;
const dadosDe = (v: VisitaLocal): Dados => ({
  checkin: v.checkin, checklist: v.checklist, recomendacoes: v.recomendacoes, confirmacao: v.confirmacao, retorno: v.retorno, sinalizacoes: v.sinalizacoes,
});

function paraVisita(l: LinhaVisita): VisitaLocal {
  const dados = JSON.parse(l.dados) as Dados;
  return {
    id: l.id,
    consultorId: l.consultor_id,
    produtorId: l.produtor_id,
    produtorNome: l.produtor_nome,
    fazenda: l.fazenda,
    etapa: l.etapa,
    estado: l.estado,
    ...dados,
    criadaEm: l.criada_em,
    finalizadaEm: l.finalizada_em,
    visitaEnviada: !!l.visita_enviada,
    tentativas: l.tentativas,
    proximaTentativaEm: l.proxima_tentativa_em,
    ultimoErro: l.ultimo_erro,
    sincronizadaEm: l.sincronizada_em,
  };
}

const paraFoto = (l: LinhaFoto): FotoLocal => ({
  id: l.id,
  visitaId: l.visita_id,
  ocorrenciaId: l.ocorrencia_id,
  arquivo: l.arquivo,
  tiradaEm: l.tirada_em,
  lat: l.lat,
  lng: l.lng,
  tamanhoBytes: l.tamanho_bytes,
  sha256: l.sha256,
  enviada: !!l.enviada,
});

export type ResumoFila = { rascunhos: number; pendentes: number; comErro: number; maisAntigaPendenteEm: string | null };

export class RepositorioSqlite implements RepositorioSincronizacao {
  constructor(private db: SQLiteDatabase) {}

  // ------------------------------------------------------------------ visitas
  async salvarVisita(v: VisitaLocal) {
    const dados = dadosDe(v);
    await this.db.runAsync(
      `INSERT INTO visita (id, consultor_id, produtor_id, produtor_nome, fazenda, etapa, estado, dados, criada_em, finalizada_em,
         visita_enviada, tentativas, proxima_tentativa_em, ultimo_erro, sincronizada_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         produtor_id = excluded.produtor_id, produtor_nome = excluded.produtor_nome, fazenda = excluded.fazenda,
         etapa = excluded.etapa, estado = excluded.estado, dados = excluded.dados, finalizada_em = excluded.finalizada_em,
         visita_enviada = excluded.visita_enviada, tentativas = excluded.tentativas,
         proxima_tentativa_em = excluded.proxima_tentativa_em, ultimo_erro = excluded.ultimo_erro,
         sincronizada_em = excluded.sincronizada_em`,
      [v.id, v.consultorId, v.produtorId, v.produtorNome, v.fazenda, v.etapa, v.estado, JSON.stringify(dados), v.criadaEm, v.finalizadaEm,
        v.visitaEnviada ? 1 : 0, v.tentativas, v.proximaTentativaEm, v.ultimoErro, v.sincronizadaEm],
    );
  }

  /**
   * Grava o conteúdo de um rascunho enquanto o consultor digita. Só altera a linha se ela ainda
   * for rascunho: uma gravação atrasada nunca devolve uma visita concluída para a edição nem
   * recria um rascunho descartado.
   */
  async salvarRascunho(v: VisitaLocal) {
    await this.db.runAsync("UPDATE visita SET dados = ? WHERE id = ? AND estado = 'rascunho'", [JSON.stringify(dadosDe(v)), v.id]);
  }

  async obterVisita(id: string): Promise<VisitaLocal | null> {
    const l = await this.db.getFirstAsync<LinhaVisita>("SELECT * FROM visita WHERE id = ?", [id]);
    return l ? paraVisita(l) : null;
  }

  async listarVisitas(consultorId: number): Promise<VisitaLocal[]> {
    const linhas = await this.db.getAllAsync<LinhaVisita>(
      `SELECT * FROM visita WHERE consultor_id = ?
       ORDER BY CASE estado WHEN 'com_erro' THEN 0 WHEN 'rascunho' THEN 1 WHEN 'pendente' THEN 2 WHEN 'enviando' THEN 2 ELSE 3 END, criada_em DESC`,
      [consultorId],
    );
    return linhas.map(paraVisita);
  }

  async resumoFila(consultorId: number): Promise<ResumoFila> {
    const l = await this.db.getFirstAsync<{ rascunhos: number; pendentes: number; com_erro: number; mais_antiga: string | null }>(
      `SELECT
         SUM(estado = 'rascunho') AS rascunhos,
         SUM(estado IN ('pendente','enviando')) AS pendentes,
         SUM(estado = 'com_erro') AS com_erro,
         MIN(CASE WHEN estado IN ('pendente','enviando','com_erro') THEN criada_em END) AS mais_antiga
       FROM visita WHERE consultor_id = ?`,
      [consultorId],
    );
    return { rascunhos: l?.rascunhos ?? 0, pendentes: l?.pendentes ?? 0, comErro: l?.com_erro ?? 0, maisAntigaPendenteEm: l?.mais_antiga ?? null };
  }

  /** Tira do rascunho e põe na fila (a partir daqui a visita não é mais editada). */
  async finalizar(id: string, finalizadaEm: string) {
    await this.db.runAsync("UPDATE visita SET estado = 'pendente', etapa = 6, finalizada_em = ?, proxima_tentativa_em = NULL WHERE id = ? AND estado = 'rascunho'", [finalizadaEm, id]);
  }

  /** "Tentar de novo" numa visita recusada. */
  async reenfileirar(id: string) {
    await this.db.runAsync("UPDATE visita SET estado = 'pendente', proxima_tentativa_em = NULL, visita_enviada = 0 WHERE id = ? AND estado = 'com_erro'", [id]);
  }

  async excluirRascunho(id: string) {
    const fotos = await this.fotosDaVisita(id);
    await this.db.runAsync("DELETE FROM visita WHERE id = ? AND estado = 'rascunho'", [id]);
    fotos.forEach((f) => apagarArquivoSilencioso(f.arquivo));
  }

  // ------------------------------------------------------------------ fotos
  async salvarFoto(f: FotoLocal) {
    await this.db.runAsync(
      `INSERT OR REPLACE INTO foto (id, visita_id, ocorrencia_id, arquivo, tirada_em, lat, lng, tamanho_bytes, sha256, enviada)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [f.id, f.visitaId, f.ocorrenciaId, f.arquivo, f.tiradaEm, f.lat, f.lng, f.tamanhoBytes, f.sha256, f.enviada ? 1 : 0],
    );
  }
  async marcarOcorrenciaDaFoto(fotoId: string, ocorrenciaId: string | null) {
    await this.db.runAsync("UPDATE foto SET ocorrencia_id = ? WHERE id = ?", [ocorrenciaId, fotoId]);
  }
  async removerFoto(f: FotoLocal) {
    await this.db.runAsync("DELETE FROM foto WHERE id = ?", [f.id]);
    apagarArquivoSilencioso(f.arquivo);
  }

  // ------------------------------------------------------------------ fila (RepositorioSincronizacao)
  async listarParaSincronizar(consultorId: number, agora: Date, ignorarEspera: boolean) {
    const linhas = await this.db.getAllAsync<LinhaVisita>(
      `SELECT * FROM visita
       WHERE consultor_id = ? AND estado IN ('pendente','enviando')
         AND (? = 1 OR proxima_tentativa_em IS NULL OR proxima_tentativa_em <= ?)
       ORDER BY finalizada_em`,
      [consultorId, ignorarEspera ? 1 : 0, agora.toISOString()],
    );
    return linhas.map(paraVisita);
  }

  async fotosDaVisita(visitaId: string) {
    const linhas = await this.db.getAllAsync<LinhaFoto>("SELECT * FROM foto WHERE visita_id = ? ORDER BY tirada_em, id", [visitaId]);
    return linhas.map(paraFoto);
  }

  async atualizarVisita(id: string, campos: Partial<VisitaLocal>) {
    const atual = await this.obterVisita(id);
    if (atual) await this.salvarVisita({ ...atual, ...campos });
  }

  async marcarFotoEnviada(fotoId: string) {
    await this.db.runAsync("UPDATE foto SET enviada = 1 WHERE id = ?", [fotoId]);
  }

  /** RN11: assim que o servidor confirmou, as fotos saem do aparelho. */
  async aoSincronizar(visitaId: string) {
    const fotos = await this.fotosDaVisita(visitaId);
    fotos.forEach((f) => apagarArquivoSilencioso(f.arquivo));
  }

  // ------------------------------------------------------------------ privacidade (RN11)
  /** Visitas sincronizadas há mais de 7 dias saem do aparelho. */
  async limparSincronizadasAntigas(agora = new Date()) {
    const limite = new Date(agora.getTime() - RETENCAO_SINCRONIZADAS_DIAS * 24 * 3600_000).toISOString();
    await this.apagarSincronizadas("sincronizada_em < ?", [limite]);
  }

  /** Ao sair da conta: apaga tudo que já foi sincronizado e o cache da carteira. */
  async limparAoSair(consultorId: number) {
    await this.apagarSincronizadas("consultor_id = ?", [consultorId]);
    await this.db.runAsync("DELETE FROM cache WHERE chave LIKE ?", [`%:${consultorId}`]);
  }

  private async apagarSincronizadas(condicao: string, params: (string | number)[]) {
    const ids = await this.db.getAllAsync<{ id: string }>(`SELECT id FROM visita WHERE estado = 'sincronizada' AND ${condicao}`, params);
    for (const { id } of ids) {
      (await this.fotosDaVisita(id)).forEach((f) => apagarArquivoSilencioso(f.arquivo));
      await this.db.runAsync("DELETE FROM visita WHERE id = ?", [id]);
    }
  }

  // ------------------------------------------------------------------ cache da carteira (para trabalhar sem sinal)
  async salvarCache(chave: string, valor: unknown) {
    await this.db.runAsync("INSERT OR REPLACE INTO cache (chave, valor, atualizado_em) VALUES (?, ?, ?)", [chave, JSON.stringify(valor), new Date().toISOString()]);
  }
  async lerCache<T>(chave: string): Promise<{ valor: T; atualizadoEm: string } | null> {
    const l = await this.db.getFirstAsync<{ valor: string; atualizado_em: string }>("SELECT valor, atualizado_em FROM cache WHERE chave = ?", [chave]);
    return l ? { valor: JSON.parse(l.valor) as T, atualizadoEm: l.atualizado_em } : null;
  }
  produtores(consultorId: number) {
    return this.lerCache<ProdutorCache[]>(`produtores:${consultorId}`);
  }
  produtos(consultorId: number) {
    return this.lerCache<ProdutoCache[]>(`produtos:${consultorId}`);
  }
}
