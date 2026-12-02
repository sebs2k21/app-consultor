import { Platform } from "react-native";
import Constants from "expo-constants";

// Emulador Android enxerga o computador em 10.0.2.2; simulador iOS e navegador, em localhost.
// Celular físico (Expo Go): crie mobile/.env com EXPO_PUBLIC_API_URL=http://<IP do computador>:3333
const padrao = Platform.OS === "android" ? "http://10.0.2.2:3333" : "http://localhost:3333";
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || padrao).replace(/\/$/, "");

export const VERSAO_APP = Constants.expoConfig?.version ?? "dev";

// Não existe mais API key no app: qualquer chave embutida no pacote pode ser extraída.
// A autenticação é só o token do consultor, guardado no Keychain/Keystore.
