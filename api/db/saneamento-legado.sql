-- Saneamento das visitas duplicadas criadas pela v1 (antes do UUID).
-- Causa (docs/B-dimensionamento.md): o check-in que estourava o tempo no app já tinha sido gravado;
-- a nova tentativa automática criava outro registro. As cópias ficam 'em_andamento', sem fotos e
-- sem recomendações, e o app seguiu usando o último id recebido.
--
-- Não apaga nada: marca as cópias numa tabela à parte e o relatório passa a ler a view.

CREATE TABLE IF NOT EXISTS visita_copia_legado (
  visita_id     bigint PRIMARY KEY REFERENCES visita (id),
  original_id   bigint NOT NULL REFERENCES visita (id),
  marcada_em    timestamptz NOT NULL DEFAULT now()
);

-- Cópia = visita v1 em andamento, vazia, do mesmo consultor e produtor de outra visita cujo
-- check-in foi registrado até 3 minutos depois (o app reenviava em segundos; o tempo-limite era 60 s).
INSERT INTO visita_copia_legado (visita_id, original_id)
SELECT DISTINCT ON (c.id) c.id, o.id
  FROM visita c
  JOIN visita o
    ON o.consultor_id = c.consultor_id
   AND o.produtor_id = c.produtor_id
   AND o.id <> c.id
   AND o.checkin_em >  c.checkin_em
   AND o.checkin_em <= c.checkin_em + interval '3 minutes'
 WHERE c.origem = 'v1'
   AND c.status = 'em_andamento'
   AND c.checklist IS NULL
   AND NOT EXISTS (SELECT 1 FROM foto f WHERE f.visita_id = c.id)
   AND NOT EXISTS (SELECT 1 FROM recomendacao r WHERE r.visita_id = c.id)
 ORDER BY c.id, o.checkin_em
ON CONFLICT (visita_id) DO NOTHING;

-- Relatório: sem as cópias.
CREATE OR REPLACE VIEW visita_relatorio AS
SELECT v.*
  FROM visita v
 WHERE NOT EXISTS (SELECT 1 FROM visita_copia_legado c WHERE c.visita_id = v.id);

-- Fotos duplicadas pela v1 (reenvio do lote inteiro depois de um timeout): a partir de agora o
-- índice foto_v1_conteudo_uk impede novas; as antigas, mesma imagem na mesma visita, podem ser listadas assim:
-- SELECT visita_id, sha256, count(*) - 1 AS extras FROM foto WHERE uuid IS NULL GROUP BY 1, 2 HAVING count(*) > 1;
