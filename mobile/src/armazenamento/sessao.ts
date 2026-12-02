// Sessão do consultor no Keychain (iOS) / Keystore (Android) — antes ficava no AsyncStorage,
// em texto puro. AFTER_FIRST_UNLOCK permite que a sincronização em segundo plano leia o token
// com o aparelho bloqueado; THIS_DEVICE_ONLY impede que vá para backup/outro aparelho.
import * as SecureStore from "expo-secure-store";

export type Sessao = { token: string; expiraEm: string; consultorId: number; nome: string };

const CHAVE = "sessao-v1";
export const OPCOES_COFRE: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

export async function carregarSessao(): Promise<Sessao | null> {
  const bruto = await SecureStore.getItemAsync(CHAVE, OPCOES_COFRE);
  if (!bruto) return null;
  try {
    return JSON.parse(bruto) as Sessao;
  } catch {
    return null;
  }
}

export async function salvarSessao(s: Sessao) {
  await SecureStore.setItemAsync(CHAVE, JSON.stringify(s), OPCOES_COFRE);
}

export async function apagarSessao() {
  await SecureStore.deleteItemAsync(CHAVE, OPCOES_COFRE);
}
