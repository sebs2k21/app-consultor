// Transporte real usado no aparelho: JSON para a visita, binário para cada foto.
import { Platform } from "react-native";
import { File, UploadType } from "expo-file-system";
import { API_URL, VERSAO_APP } from "../config";
import { fetchComTempo, lerJson } from "../api/cliente";
import { ErroDeRede, type TransporteSincronizacao } from "../nucleo/motorSincronizacao";

const TEMPO_VISITA_MS = 30_000;
// Foto: 30 s fixos + 1 s a cada 10 KB (≈ 2G ruim). Uma foto de 300 KB tem até 60 s.
const tempoFotoMs = (bytes: number) => 30_000 + Math.ceil(bytes / 10);

export function criarTransporteHttp(obterToken: () => string | null): TransporteSincronizacao {
  const cabecalhoAuth = () => ({ Authorization: `Bearer ${obterToken() ?? ""}` });

  return {
    async enviarVisita(id, corpo, tentativa) {
      const r = await fetchComTempo(
        `${API_URL}/v2/visitas/${id}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json", ...cabecalhoAuth() },
          body: JSON.stringify({ ...corpo, app: { versao: VERSAO_APP, plataforma: Platform.OS, tentativa } }),
        },
        TEMPO_VISITA_MS,
      );
      return { status: r.status, corpo: await lerJson(r) };
    },

    async enviarFoto(visitaId, foto) {
      const arquivo = new File(foto.arquivo);
      if (!arquivo.exists) {
        return { status: 400, corpo: { erro: "foto_ausente", mensagem: "O arquivo da foto não está mais no aparelho." } };
      }
      // Upload nativo direto do arquivo (não passa a foto pela memória do JS). No iOS a sessão
      // padrão é "background": o envio continua se o consultor bloquear a tela ou trocar de app.
      const controle = new AbortController();
      const timer = setTimeout(() => controle.abort(), tempoFotoMs(foto.tamanhoBytes));
      try {
        const r = await arquivo.upload(`${API_URL}/v2/visitas/${visitaId}/fotos/${foto.id}`, {
          httpMethod: "PUT",
          uploadType: UploadType.BINARY_CONTENT,
          mimeType: "image/jpeg",
          headers: { "Content-Type": "image/jpeg", ...cabecalhoAuth() },
          signal: controle.signal,
        });
        let corpo: any = {};
        try {
          corpo = r.body ? JSON.parse(r.body) : {};
        } catch {
          corpo = { erro: "resposta_invalida" };
        }
        return { status: r.status, corpo };
      } catch (e) {
        throw new ErroDeRede((e as Error)?.message || "falha no envio da foto", controle.signal.aborted ? "timeout" : "sem_rede");
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
