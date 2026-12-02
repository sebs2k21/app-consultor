// Banco local da visita (SQLite).
// - Cifrado com SQLCipher nos builds de loja/dev (plugin expo-sqlite com useSQLCipher em app.json).
//   A chave (256 bits aleatórios) fica no Keychain/Keystore, nunca no código.
//   No Expo Go o SQLCipher não vem compilado e o PRAGMA key é ignorado: lá vale só a criptografia
//   do sistema (Data Protection no iOS / File-Based Encryption no Android).
// - WAL + transações: um app morto pelo sistema no meio da gravação não corrompe a visita.
import * as SQLite from "expo-sqlite";
import * as SecureStore from "expo-secure-store";
import * as Crypto from "expo-crypto";
import { OPCOES_COFRE } from "./sessao";

const NOME_BANCO = "consultor.db";
const CHAVE_BANCO = "chave-banco-v1";

const MIGRACOES: string[] = [
  // v1
  `
  CREATE TABLE IF NOT EXISTS visita (
    id TEXT PRIMARY KEY NOT NULL,
    consultor_id INTEGER NOT NULL,
    produtor_id INTEGER NOT NULL,
    produtor_nome TEXT NOT NULL,
    fazenda TEXT NOT NULL,
    etapa INTEGER NOT NULL DEFAULT 0,
    estado TEXT NOT NULL,
    dados TEXT NOT NULL,
    criada_em TEXT NOT NULL,
    finalizada_em TEXT,
    visita_enviada INTEGER NOT NULL DEFAULT 0,
    tentativas INTEGER NOT NULL DEFAULT 0,
    proxima_tentativa_em TEXT,
    ultimo_erro TEXT,
    sincronizada_em TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_visita_fila ON visita (consultor_id, estado, proxima_tentativa_em);
  CREATE TABLE IF NOT EXISTS foto (
    id TEXT PRIMARY KEY NOT NULL,
    visita_id TEXT NOT NULL REFERENCES visita(id) ON DELETE CASCADE,
    ocorrencia_id TEXT,
    arquivo TEXT NOT NULL,
    tirada_em TEXT NOT NULL,
    lat REAL,
    lng REAL,
    tamanho_bytes INTEGER NOT NULL,
    sha256 TEXT NOT NULL,
    enviada INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_foto_visita ON foto (visita_id);
  CREATE TABLE IF NOT EXISTS cache (
    chave TEXT PRIMARY KEY NOT NULL,
    valor TEXT NOT NULL,
    atualizado_em TEXT NOT NULL
  );
  `,
];

async function obterChaveBanco(): Promise<string> {
  let chave = await SecureStore.getItemAsync(CHAVE_BANCO, OPCOES_COFRE);
  if (!chave) {
    const bytes = Crypto.getRandomBytes(32);
    chave = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    await SecureStore.setItemAsync(CHAVE_BANCO, chave, OPCOES_COFRE);
  }
  return chave;
}

let aberto: Promise<SQLite.SQLiteDatabase> | null = null;

export function abrirBanco(): Promise<SQLite.SQLiteDatabase> {
  if (!aberto) {
    aberto = (async () => {
      const chave = await obterChaveBanco();
      const db = await SQLite.openDatabaseAsync(NOME_BANCO);
      // Precisa ser o primeiro comando depois de abrir (SQLCipher).
      await db.execAsync(`PRAGMA key = "x'${chave}'";`);
      await db.execAsync("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
      const linha = await db.getFirstAsync<{ user_version: number }>("PRAGMA user_version");
      let versao = linha?.user_version ?? 0;
      while (versao < MIGRACOES.length) {
        await db.withTransactionAsync(async () => {
          await db.execAsync(MIGRACOES[versao]);
        });
        versao++;
        await db.execAsync(`PRAGMA user_version = ${versao}`);
      }
      return db;
    })().catch((e) => {
      aberto = null;
      throw e;
    });
  }
  return aberto;
}
