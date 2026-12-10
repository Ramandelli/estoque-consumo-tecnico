/*
# Adicionar Estorno de Movimentações

## Visão Geral
Permite estornar qualquer entrada ou saída registrada no sistema. O estorno reverte o impacto no estoque
e registra uma nova movimentação de tipo ESTORNO_ENTRADA ou ESTORNO_SAIDA, mantendo o histórico completo.

## Mudanças

1. **Coluna `estornada` (boolean, default false)** na tabela `movimentacoes`
   - Marca se uma movimentação foi estornada (não pode ser estornada novamente).

2. **Coluna `estornada_de` (uuid, nullable)** na tabela `movimentacoes`
   - Referencia a movimentação original que foi estornada.
   - Apenas preenchida nos registros de estorno (ESTORNO_ENTRADA / ESTORNO_SAIDA).

3. **Extensão do CHECK de `tipo`**
   - Adiciona 'ESTORNO_ENTRADA' e 'ESTORNO_SAIDA' aos valores permitidos.

4. **Função `estornar_movimentacao(p_movimentacao_id, p_usuario_id, p_usuario_nome)`**
   - SECURITY DEFINER, transação atômica.
   - Valida que a movimentação existe, não foi estornada e é do tipo ENTRADA ou SAIDA.
   - Reverte o estoque: se ENTRADA → subtrai do estoque; se SAIDA → soma ao estoque.
   - Marca a movimentação original como `estornada = true`.
   - Insere nova movimentação de estorno com `estornada_de` apontando para a original.
   - Retorna JSON com success, message e novo_estoque.

5. **RLS**
   - Sem mudanças nas políticas existentes — a tabela já permite CRUD para anon+authenticated.

## Notas Importantes
- O estorno não exclui a movimentação original; apenas a marca como estornada.
- Uma movimentação estornada não pode ser estornada novamente.
- O estoque resultante nunca fica negativo (validação na função).
*/

-- ============================================================
-- 1. Adicionar coluna estornada
-- ============================================================
ALTER TABLE movimentacoes
  ADD COLUMN IF NOT EXISTS estornada boolean NOT NULL DEFAULT false;

-- ============================================================
-- 2. Adicionar coluna estornada_de
-- ============================================================
ALTER TABLE movimentacoes
  ADD COLUMN IF NOT EXISTS estornada_de uuid;

-- ============================================================
-- 3. Estender CHECK de tipo
-- ============================================================
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'movimentacoes_tipo_check'
      AND contype = 'c'
      AND conrelid = 'movimentacoes'::regclass
  ) THEN
    ALTER TABLE movimentacoes
      ADD CONSTRAINT movimentacoes_tipo_check
      CHECK (tipo IN ('ENTRADA', 'SAIDA', 'ESTORNO_ENTRADA', 'ESTORNO_SAIDA'));
  END IF;
END $$;

-- Se a constraint antiga existe (apenas ENTRADA/SAIDA), substitui
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'movimentacoes_tipo_check'
      AND contype = 'c'
      AND conrelid = 'movimentacoes'::regclass
      AND pg_get_constraintdef(oid) NOT LIKE '%ESTORNO%'
  ) THEN
    ALTER TABLE movimentacoes DROP CONSTRAINT movimentacoes_tipo_check;
    ALTER TABLE movimentacoes
      ADD CONSTRAINT movimentacoes_tipo_check
      CHECK (tipo IN ('ENTRADA', 'SAIDA', 'ESTORNO_ENTRADA', 'ESTORNO_SAIDA'));
  END IF;
END $$;

-- ============================================================
-- 4. Índice para estornada_de
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_movimentacoes_estornada_de ON movimentacoes (estornada_de);

-- ============================================================
-- 5. Função: estornar_movimentacao
-- ============================================================
CREATE OR REPLACE FUNCTION estornar_movimentacao(
  p_movimentacao_id uuid,
  p_usuario_id uuid DEFAULT NULL,
  p_usuario_nome text DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mov movimentacoes%ROWTYPE;
  v_novo_estoque integer;
  v_tipo_estorno text;
BEGIN
  -- Lock the movement row
  SELECT * INTO v_mov
  FROM movimentacoes
  WHERE id = p_movimentacao_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN json_build_object('success', false, 'message', 'Movimentação não encontrada.');
  END IF;

  -- Cannot estornar a movement that is already estornada
  IF v_mov.estornada THEN
    RETURN json_build_object('success', false, 'message', 'Esta movimentação já foi estornada.');
  END IF;

  -- Can only estornar ENTRADA or SAIDA
  IF v_mov.tipo NOT IN ('ENTRADA', 'SAIDA') THEN
    RETURN json_build_object('success', false, 'message', 'Apenas entradas e saídas podem ser estornadas.');
  END IF;

  -- Lock the product row
  SELECT estoque_atual INTO v_novo_estoque
  FROM produtos
  WHERE id = v_mov.produto_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN json_build_object('success', false, 'message', 'Produto não encontrado.');
  END IF;

  -- Reverse the stock impact
  IF v_mov.tipo = 'ENTRADA' THEN
    -- Estorno de entrada: subtrai do estoque
    v_novo_estoque := v_novo_estoque - v_mov.quantidade;
    v_tipo_estorno := 'ESTORNO_ENTRADA';
  ELSE
    -- Estorno de saída: soma ao estoque
    v_novo_estoque := v_novo_estoque + v_mov.quantidade;
    v_tipo_estorno := 'ESTORNO_SAIDA';
  END IF;

  -- Prevent negative stock
  IF v_novo_estoque < 0 THEN
    RETURN json_build_object('success', false, 'message', 'Estoque insuficiente para estornar esta entrada. O estoque ficaria negativo.');
  END IF;

  -- Update stock
  UPDATE produtos
  SET estoque_atual = v_novo_estoque, updated_at = now()
  WHERE id = v_mov.produto_id;

  -- Mark original movement as estornada
  UPDATE movimentacoes
  SET estornada = true
  WHERE id = p_movimentacao_id;

  -- Insert estorno movement record
  INSERT INTO movimentacoes (produto_id, tipo, quantidade, colaborador_id, usuario_id, usuario_nome, observacao, estornada_de)
  VALUES (
    v_mov.produto_id,
    v_tipo_estorno,
    v_mov.quantidade,
    v_mov.colaborador_id,
    p_usuario_id,
    p_usuario_nome,
    'Estorno de ' || v_mov.tipo || ' - ' || COALESCE(v_mov.observacao, ''),
    p_movimentacao_id
  );

  RETURN json_build_object(
    'success', true,
    'message', 'Estorno realizado com sucesso.',
    'novo_estoque', v_novo_estoque,
    'tipo_estorno', v_tipo_estorno
  );
END;
$$;