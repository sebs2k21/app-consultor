-- Esquema PostgreSQL (15+) da API do App do Consultor — versão 2.
-- Equivale ao banco em memória de src/db.ts. A idempotência (RN09) está nas restrições UNIQUE:
-- o aplicativo gera o UUID da visita, de cada foto e de cada recomendação, e reenviar o mesmo
-- UUID nunca cria um segundo registro (INSERT ... ON CONFLICT DO NOTHING).

-- Banco já existente (v1): criar as colunas e tabelas novas, rodar saneamento-legado.sql e só então
-- criar foto_v1_conteudo_uk (o índice falha enquanto houver fotos repetidas na mesma visita).

-- ------------------------------------------------------------------ cadastros
CREATE TABLE consultor (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nome        text NOT NULL,
  email       text NOT NULL,
  senha_hash  text NOT NULL,              -- scrypt$sal$hash (src/seguranca/senha.ts); nunca a senha
  regiao      text NOT NULL,
  ativo       boolean NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX consultor_email_uk ON consultor (lower(email));

CREATE TABLE produtor (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nome            text NOT NULL,
  cpf             text NOT NULL,          -- dado pessoal: não sai da API (listagens omitem)
  fazenda         text NOT NULL,
  municipio       text NOT NULL,
  uf              char(2) NOT NULL,
  lat             double precision NOT NULL,
  lng             double precision NOT NULL,
  consultor_id    bigint NOT NULL REFERENCES consultor (id),
  proxima_visita  date                    -- RN08: derivada de historico_retorno
);
CREATE INDEX produtor_consultor_ix ON produtor (consultor_id);

CREATE TABLE produto (
  id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  nome     text NOT NULL,
  unidade  text NOT NULL,
  ativo    boolean NOT NULL DEFAULT true
);

-- ------------------------------------------------------------------ visita
CREATE TABLE visita (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,  -- id interno (a v1 usa)
  uuid               uuid UNIQUE,            -- gerado no aparelho (v2). NULL só nas visitas da v1
  origem             text NOT NULL CHECK (origem IN ('v1', 'v2')),
  consultor_id       bigint NOT NULL REFERENCES consultor (id),
  produtor_id        bigint NOT NULL REFERENCES produtor (id),
  status             text NOT NULL CHECK (status IN ('em_andamento', 'aguardando_fotos', 'concluida')),
  checkin_em         timestamptz NOT NULL,   -- RN02: hora do check-in NO APARELHO, com fuso
  recebida_em        timestamptz NOT NULL DEFAULT now(),  -- quando chegou ao servidor
  lat                double precision,       -- NULL: aparelho sem posição (sinalizado)
  lng                double precision,
  distancia_sede_km  numeric(8, 3),
  checklist          jsonb,                  -- cultura, estádio e ocorrências (cada uma com UUID)
  confirmado_por     text,
  confirmado_em      timestamptz,
  retorno_em         date,
  sinalizacoes       jsonb NOT NULL DEFAULT '[]',  -- RN03/RN06/RN10: aceita, mas sinalizada ao gestor
  hash_conteudo      char(64),               -- SHA-256 do corpo canônico: reenvio igual = 200, diferente = 409
  CHECK (origem = 'v1' OR (uuid IS NOT NULL AND hash_conteudo IS NOT NULL))
);
CREATE INDEX visita_consultor_checkin_ix ON visita (consultor_id, checkin_em DESC);
CREATE INDEX visita_pendente_ix ON visita (status) WHERE status <> 'concluida';

-- Fotos que a visita declarou (id, hash e tamanho). A visita só fica 'concluida' quando todas chegam.
CREATE TABLE foto_declarada (
  foto_uuid      uuid PRIMARY KEY,
  visita_id      bigint NOT NULL REFERENCES visita (id) ON DELETE CASCADE,
  ocorrencia_id  uuid,
  tirada_em      timestamptz NOT NULL,        -- RN05: data e hora da foto
  lat            double precision,            -- RN05: local da foto (NULL se o GPS não respondeu)
  lng            double precision,
  tamanho_bytes  integer NOT NULL CHECK (tamanho_bytes BETWEEN 1 AND 5242880),
  sha256         char(64) NOT NULL
);
CREATE INDEX foto_declarada_visita_ix ON foto_declarada (visita_id);

CREATE TABLE foto (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  uuid           uuid UNIQUE,                 -- = foto_declarada.foto_uuid (v2). NULL na v1
  visita_id      bigint NOT NULL REFERENCES visita (id) ON DELETE CASCADE,
  ocorrencia_id  uuid,
  tirada_em      timestamptz,
  lat            double precision,
  lng            double precision,
  tamanho_bytes  integer NOT NULL,
  sha256         char(64) NOT NULL,
  chave_s3       text NOT NULL,               -- visitas/<visita_uuid>/<foto_uuid>.jpg (chave determinística)
  criada_em      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX foto_visita_ix ON foto (visita_id);
-- v1 (apps antigos, sem UUID): a mesma imagem não entra duas vezes na mesma visita.
CREATE UNIQUE INDEX foto_v1_conteudo_uk ON foto (visita_id, sha256) WHERE uuid IS NULL;

CREATE TABLE recomendacao (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  uuid             uuid UNIQUE,               -- gerado no aparelho (v2). NULL na v1
  visita_id        bigint NOT NULL REFERENCES visita (id) ON DELETE CASCADE,
  produto_id       bigint NOT NULL REFERENCES produto (id),
  dose             numeric(10, 3) NOT NULL CHECK (dose > 0),
  observacao       text NOT NULL DEFAULT '',
  produto_inativo  boolean NOT NULL DEFAULT false  -- RN06: produto descontinuado até a sincronização
);
CREATE INDEX recomendacao_visita_ix ON recomendacao (visita_id);

-- RN08: um registro por visita com a data sugerida; a "próxima visita" do produtor é derivada daqui.
CREATE TABLE historico_retorno (
  visita_id      bigint PRIMARY KEY REFERENCES visita (id) ON DELETE CASCADE,
  produtor_id    bigint NOT NULL REFERENCES produtor (id),
  consultor_id   bigint NOT NULL REFERENCES consultor (id),
  data_visita    date NOT NULL,               -- data local do check-in
  data_sugerida  date NOT NULL,
  registrado_em  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX historico_retorno_produtor_ix ON historico_retorno (produtor_id);

-- Recalcula a próxima visita a partir do histórico: entre as datas sugeridas depois da visita
-- mais recente ao produtor, vale a mais próxima. O resultado não depende da ordem de chegada
-- das visitas offline. Chamar dentro da transação, depois de travar a linha do produtor.
CREATE OR REPLACE FUNCTION recalcular_proxima_visita(p_produtor bigint) RETURNS void
LANGUAGE sql AS $$
  UPDATE produtor p
     SET proxima_visita = (
       SELECT min(h.data_sugerida)
         FROM historico_retorno h
        WHERE h.produtor_id = p_produtor
          AND h.data_sugerida > (SELECT max(data_visita) FROM historico_retorno WHERE produtor_id = p_produtor)
     )
   WHERE p.id = p_produtor;
$$;

-- ------------------------------------------------------------------ como a API usa
-- PUT /v2/visitas/:uuid  (uma transação)
--
--   BEGIN;
--   INSERT INTO visita (uuid, origem, consultor_id, produtor_id, status, checkin_em, ..., hash_conteudo)
--        VALUES ($1, 'v2', $2, $3, CASE WHEN $qtd_fotos > 0 THEN 'aguardando_fotos' ELSE 'concluida' END, ...)
--   ON CONFLICT (uuid) DO NOTHING
--   RETURNING id;
--   -- nenhuma linha devolvida => a visita já existe:
--   --   SELECT id, consultor_id, hash_conteudo FROM visita WHERE uuid = $1;
--   --   outro consultor ou hash diferente => ROLLBACK e 409; mesmo hash => ROLLBACK e 200 (reenvio)
--   INSERT INTO foto_declarada (...) VALUES ... ON CONFLICT (foto_uuid) DO NOTHING;
--   INSERT INTO recomendacao  (uuid, ...) VALUES ... ON CONFLICT (uuid) DO NOTHING;
--   INSERT INTO historico_retorno (...) VALUES (...) ON CONFLICT (visita_id) DO NOTHING;
--   SELECT 1 FROM produtor WHERE id = $3 FOR UPDATE;   -- serializa RN08 entre consultores
--   SELECT recalcular_proxima_visita($3);
--   COMMIT;
--
-- PUT /v2/visitas/:uuid/fotos/:fotoUuid
--
--   1. O corpo é lido inteiro e o SHA-256 conferido com foto_declarada antes de qualquer gravação
--      (conexão que cai no meio = nada gravado).
--   2. PutObject no S3 com a chave determinística: repetir sobrescreve com o mesmo conteúdo.
--   3. BEGIN;
--      INSERT INTO foto (uuid, visita_id, ..., chave_s3) VALUES (...) ON CONFLICT (uuid) DO NOTHING;
--      UPDATE visita v SET status = 'concluida'
--       WHERE v.id = $visita AND v.status = 'aguardando_fotos'
--         AND NOT EXISTS (SELECT 1 FROM foto_declarada d
--                          WHERE d.visita_id = v.id
--                            AND NOT EXISTS (SELECT 1 FROM foto f WHERE f.uuid = d.foto_uuid));
--      COMMIT;
