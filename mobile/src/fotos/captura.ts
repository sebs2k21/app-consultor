import { Platform } from "react-native";
import * as ImagePicker from "expo-image-picker";
import * as Location from "expo-location";

export type ImagemCapturada = { uri: string; largura: number; altura: number };
export type Posicao = { lat: number; lng: number; precisaoM: number | null };

// Sem base64 e sem qualidade 1: a 3.4.0 mandava ~4,2 MB por foto (Android) em base64 dentro do
// JSON, o que estourava o tempo limite em 2G/3G (98% das falhas em fotos).
const OPCOES: ImagePicker.ImagePickerOptions = { mediaTypes: "images", quality: 0.8, exif: false, base64: false };

const paraImagem = (a: ImagePicker.ImagePickerAsset): ImagemCapturada => ({ uri: a.uri, largura: a.width, altura: a.height });

export async function abrirCamera(): Promise<ImagemCapturada | null> {
  const permissao = await ImagePicker.requestCameraPermissionsAsync();
  try {
    if (!permissao.granted) throw new Error("Permissão de câmera negada.");
    const r = await ImagePicker.launchCameraAsync(OPCOES);
    return r.canceled ? null : paraImagem(r.assets[0]);
  } catch (e) {
    // Simulador iOS não tem câmera: em desenvolvimento, usa a galeria para a demonstração.
    if (__DEV__) {
      const r = await ImagePicker.launchImageLibraryAsync(OPCOES);
      return r.canceled ? null : paraImagem(r.assets[0]);
    }
    throw e;
  }
}

/**
 * Android pode destruir a Activity do app enquanto a câmera está aberta (pouca memória).
 * Ao reabrir, a foto tirada fica disponível aqui — com o rascunho salvo no banco, nada se perde.
 */
export async function recuperarFotoPendente(): Promise<ImagemCapturada | null> {
  if (Platform.OS !== "android") return null;
  try {
    const r = await ImagePicker.getPendingResultAsync();
    if (r && "canceled" in r && !r.canceled && r.assets?.length) return paraImagem(r.assets[0]);
  } catch {
    // sem resultado pendente
  }
  return null;
}

/**
 * GPS funciona sem sinal de celular, mas o primeiro fix pode demorar. Tenta a posição atual por
 * até `tempoMs`; senão usa a última conhecida; senão devolve null (a visita segue e é sinalizada).
 */
export async function obterPosicao(tempoMs = 15_000): Promise<Posicao | null> {
  try {
    const permissao = await Location.requestForegroundPermissionsAsync();
    if (!permissao.granted) return null;
    const atual = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      new Promise<null>((r) => setTimeout(() => r(null), tempoMs)),
    ]);
    const pos = atual ?? (await Location.getLastKnownPositionAsync({ maxAge: 10 * 60_000, requiredAccuracy: 500 }));
    return pos ? { lat: pos.coords.latitude, lng: pos.coords.longitude, precisaoM: pos.coords.accuracy ?? null } : null;
  } catch {
    return null;
  }
}

/** Posição rápida para a foto (última conhecida); não segura o consultor esperando GPS. */
export async function posicaoRapida(): Promise<Posicao | null> {
  try {
    const pos = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000 });
    return pos ? { lat: pos.coords.latitude, lng: pos.coords.longitude, precisaoM: pos.coords.accuracy ?? null } : null;
  } catch {
    return null;
  }
}
