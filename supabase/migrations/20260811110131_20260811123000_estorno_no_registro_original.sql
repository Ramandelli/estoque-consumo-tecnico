/*
# Registrar estorno no movimento original

1. Visão geral
- Altera o estorno para manter uma única movimentação original e marcar seu status como ESTORNADA.
- A reversão do estoque continua atômica e protegida por bloqueio das linhas envolvidas.

2. Novas colunas em `movimentacoes`
- `estornada_at`: data e hora em que o estorno foi realizado.
- `estornada_usuario_id`: identificador do usuário responsável pelo estorno.
- `estornada_usuario_nome`: nome do usuário responsável pelo estorno para auditoria histórica.
- `estornada_motivo`: justificativa informada no momento do estorno.

3. Função modificada
- `estornar_movimentacao` agora recebe o motivo, atualiza o registro original e não insere uma nova movimentação.
- Entradas estornadas reduzem o estoque; saídas estornadas devolvem o estoque.
- Movimentações já estornadas, tipos inválidos, produtos ausentes, estoque negativo e motivos vazios são rejeitados.

4. Segurança e integridade
- A função continua SECURITY DEFINER com `search_path` fixo em `public`.
- Nenhuma tabela, coluna ou registro existente é removido.
- Registros antigos de estorno permanecem preservados para auditoria.
*/

ALTER TABLE movimentacoes
  ADD COLUMN IF NOT EXISTS estornada_at timestamptz,
  ADD COLUMN IF NOT EXISTS estornada_usuario_id uuid,
  ADD COLUMN IF NOT EXISTS estornada_usuario_nome text,
  ADD COLUMN IF NOT EXISTS estornada_motivo text;

CREATE OR REPLACE FUNCTION estornar_movimentacao(
  p_movimentacao_id uuid,
  p_usuario_id uuid DEFAULT NULL,
  p_usuario_nome text DEFAULT NULL,
  p_motivo text DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mov movimentacoes%ROWTYPE;
  v_novo_estoque integer;
BEGIN
  IF NULLIF(trim(p_motivo), '') IS NULL THEN
    RETURN json_build_object('success', false, 'message', 'Informe o motivo do estorno.');
  END IF;

  SELECT * INTO v_mov
  FROM movimentacoes
  WHERE id = p_movimentacao_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN json_build_object('success', false, 'message', 'Movimentação não encontrada.');
  END IF;

  IF v_mov.estornada THEN
    RETURN json_build_object('success', false, 'message', 'Esta movimentação já foi estornada.');
  END IF;

  IF v_mov.tipo NOT IN ('ENTRADA', 'SAIDA') THEN
    RETURN json_build_object('success', false, 'message', 'Apenas entradas e saídas podem ser estornadas.');
  END IF;

  SELECT estoque_atual INTO v_novo_estoque
  FROM produtos
  WHERE id = v_mov.produto_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN json_build_object('success', false, 'message', 'Produto não encontrado.');
  END IF;

  IF v_mov.tipo = 'ENTRADA' THEN
    v_novo_estoque := v_novo_estoque - v_mov.quantidade;
  ELSE
    v_novo_estoque := v_novo_estoque + v_mov.quantidade;
  END IF;

  IF v_novo_estoque < 0 THEN
    RETURN json_build_object('success', false, 'message', 'Estoque insuficiente para estornar esta entrada. O estoque ficaria negativo.');
  END IF;

  UPDATE produtos
  SET estoque_atual = v_novo_estoque, updated_at = now()
  WHERE id = v_mov.produto_id;

  UPDATE movimentacoes
  SET estornada = true,
      estornada_at = now(),
      estornada_usuario_id = p_usuario_id,
      estornada_usuario_nome = p_usuario_nome,
      estornada_motivo = trim(p_motivo)
  WHERE id = p_movimentacao_id;

  RETURN json_build_object(
    'success', true,
    'message', 'Estorno realizado com sucesso.',
    'novo_estoque', v_novo_estoque
  );
END;
$$;