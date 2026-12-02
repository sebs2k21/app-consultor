// Tipos do domínio no aparelho. Este diretório (src/nucleo) é TypeScript puro, sem React Native
// nem Expo, para ser testado no Node e reutilizado no teste ponta a ponta com a API.

export type NivelOcorrencia = "baixo" | "medio" | "alto";
export type TipoOcorrencia = "praga" | "doenca" | "daninha";

export type Ocorrencia = { id: string; tipo: TipoOcorrencia; nome: string; nivel: NivelOcorrencia };

export type Checkin = {
  em: string; // ISO com o fuso do aparelho (RN02)
  lat: number | null;
  lng: number | null;
  precisaoM: number | null;
  distanciaSedeKm: number | null; // calculada no aparelho para avisar o consultor (RN03)
};

export type Checklist = { cultura: string; estadio: string; ocorrencias: Ocorrencia[] };

export type RecomendacaoLocal = { id: string; produtoId: number; produtoNome: string; unidade: string; dose: number; observacao: string };

export type FotoLocal = {
  id: string;
  visitaId: string;
  ocorrenciaId: string | null;
  arquivo: string; // URI do arquivo no armazenamento privado do app
  tiradaEm: string;
  lat: number | null;
  lng: number | null;
  tamanhoBytes: number;
  sha256: string;
  enviada: boolean; // o servidor confirmou o recebimento
};

/**
 * Estados da visita no aparelho:
 *  rascunho      -> sendo preenchida (salva a cada etapa; sobrevive ao app ser fechado)
 *  pendente      -> finalizada, na fila esperando rede
 *  enviando      -> sincronização em andamento
 *  sincronizada  -> servidor confirmou visita + todas as fotos
 *  com_erro      -> servidor recusou (regra violada/conflito): precisa de ação, não é reenviada sozinha
 */
export type EstadoVisita = "rascunho" | "pendente" | "enviando" | "sincronizada" | "com_erro";

export type Sinalizacao = { tipo: string; detalhe: string };

export type VisitaLocal = {
  id: string; // UUID gerado no aparelho no início da visita: é a chave de idempotência
  consultorId: number;
  produtorId: number;
  produtorNome: string;
  fazenda: string;
  etapa: number; // 0..5: etapa onde o consultor parou (para retomar o rascunho)
  estado: EstadoVisita;
  checkin: Checkin | null;
  checklist: Checklist;
  recomendacoes: RecomendacaoLocal[];
  confirmacao: { nome: string; em: string } | null;
  retorno: { data: string } | null;
  criadaEm: string;
  finalizadaEm: string | null;
  visitaEnviada: boolean; // o PUT da visita já foi confirmado pelo servidor
  tentativas: number;
  proximaTentativaEm: string | null;
  ultimoErro: string | null;
  sincronizadaEm: string | null;
  sinalizacoes: Sinalizacao[];
};

export type ProdutorCache = {
  id: number;
  nome: string;
  fazenda: string;
  municipio: string;
  uf: string;
  lat: number;
  lng: number;
  proximaVisita: string | null;
};
export type ProdutoCache = { id: number; nome: string; unidade: string; ativo: boolean };
