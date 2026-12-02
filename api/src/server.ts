import { criarApp } from "./app";
import { PORTA } from "./config";

if (!process.env.TOKEN_SECRET) {
  console.warn("TOKEN_SECRET não definido: usando segredo temporário (tokens valem só até reiniciar a API).");
}

// 0.0.0.0 para o celular físico na mesma rede conseguir acessar.
criarApp().listen(PORTA, "0.0.0.0", () => console.log(`API do App do Consultor rodando na porta ${PORTA}`));
