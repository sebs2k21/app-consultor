// Repositório em memória com a mesma semântica do SQLite. Usado nos testes automatizados
// (do app e no teste ponta a ponta com a API real).
import type { RepositorioSincronizacao } from "./motorSincronizacao";
import type { FotoLocal, VisitaLocal } from "./tipos";

export class RepositorioMemoria implements RepositorioSincronizacao {
  visitas = new Map<string, VisitaLocal>();
  fotos = new Map<string, FotoLocal>();
  sincronizadasRemovidas: string[] = [];

  salvarVisita(v: VisitaLocal) {
    this.visitas.set(v.id, structuredClone(v));
  }
  salvarFoto(f: FotoLocal) {
    this.fotos.set(f.id, structuredClone(f));
  }
  visita(id: string) {
    return this.visitas.get(id)!;
  }

  async listarParaSincronizar(consultorId: number, agora: Date, ignorarEspera: boolean) {
    return [...this.visitas.values()]
      .filter((v) => v.consultorId === consultorId)
      .filter((v) => v.estado === "pendente" || v.estado === "enviando")
      .filter((v) => ignorarEspera || !v.proximaTentativaEm || Date.parse(v.proximaTentativaEm) <= agora.getTime())
      .sort((a, b) => (a.finalizadaEm ?? "").localeCompare(b.finalizadaEm ?? ""))
      .map((v) => structuredClone(v));
  }
  async fotosDaVisita(visitaId: string) {
    return [...this.fotos.values()].filter((f) => f.visitaId === visitaId).map((f) => structuredClone(f));
  }
  async atualizarVisita(id: string, campos: Partial<VisitaLocal>) {
    const v = this.visitas.get(id);
    if (v) this.visitas.set(id, { ...v, ...structuredClone(campos) });
  }
  async marcarFotoEnviada(fotoId: string) {
    const f = this.fotos.get(fotoId);
    if (f) f.enviada = true;
  }
  async aoSincronizar(visitaId: string) {
    this.sincronizadasRemovidas.push(visitaId);
  }
}
