# App do Consultor — módulo de Visitas Técnicas

Entregue pela consultoria em 2024. Versão do app: 3.4.0 · versão da API: 1.8.2.

## Estrutura

```
app-consultor/
├── api/      API Node.js (Express + TypeScript)
└── mobile/   App React Native (Expo)
```

## Rodar localmente

Pré-requisito: Node.js 20 LTS.

**API** (porta 3333, banco em memória):

```
cd api
npm install
npm run dev
```

**App:**

```
cd mobile
npm install
npx expo start
```

- `w` abre no navegador · `a` abre no emulador Android · `i` abre no simulador iOS (só macOS).
- Usuário de teste: `ana.souza@exemplo.com` / `campo123`.
- Celular físico: ajustar `API_URL` em `mobile/src/config.ts` para o IP do computador na rede.

## Observações

- O check-in só é aceito perto da sede da fazenda. No ambiente local essa validação fica desligada (`GEOFENCE_ATIVO`).
- Em produção a API roda na AWS com PostgreSQL. O banco em memória é só para desenvolvimento.
