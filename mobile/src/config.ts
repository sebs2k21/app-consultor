import { Platform } from "react-native";

// Emulador Android enxerga o computador em 10.0.2.2; navegador e simulador iOS, em localhost.
// Celular físico: trocar pelo IP do computador na rede (ex.: http://192.168.0.10:3333).
export const API_URL = Platform.OS === "android" ? "http://10.0.2.2:3333" : "http://localhost:3333";

export const API_KEY = "MC-CONSULTORIA-2024-7f3a9c";
