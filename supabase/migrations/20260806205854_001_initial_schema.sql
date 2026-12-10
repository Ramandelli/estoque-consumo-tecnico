/*
# Controle de Estoque de Consumo - Schema Inicial

## Visão Geral
Cria o schema completo para um sistema desktop de controle de estoque de produtos de consumo,
com autenticação customizada baseada em usuário/senha (bcrypt), perfis (ADMIN/USUARIO),
controle de primeiro acesso, produtos, colaboradores, movimentações de entrada e saída,
e função atômica para registro de saídas com validação de estoque.

## Tabelas Criadas

1. **usuarios** - Usuários do sistema com login por username (não email)
   - id (uuid, PK)
   - username (text, unique, not null) - login do usuário
   - senha_hash (text, not null) - hash bcrypt da senha
   - nome (text) - nome completo
   - perfil (text, not null) - 'ADMIN' ou 'USUARIO'
   - primeiro_acesso (boolean, default true) - força troca de senha no primeiro login
   - ativo (boolean, default true)
   - created_at, updated_at (timestamptz)

2. **produtos** - Cadastro de produtos de consumo
   - id (uuid, PK)
   - codigo (text, unique) - código automático (gerado pela aplicação)
   - descricao (text, unique, not null) - descrição em maiúsculas
   - unidade (text, not null) - UN, CX, PCT, LT, KG
   - estoque_minimo (integer, default 0) - mínimo positivo
   - estoque_atual (integer, default 0) - saldo atual
   - observacoes (text)
   - created_at, updated_at

3. **colaboradores** - Cadastro de colaboradores
   - id (uuid, PK)
   - nome (text, not null) - nome completo
   - setor (text) - setor/departamento
   - ativo (boolean, default true)
   - created_at, updated_at

4. **movimentacoes** - Registro de entradas e saídas
   - id (uuid, PK)
   - produto_id (uuid, FK -> produtos)
   - tipo (text, not null) - 'ENTRADA' ou 'SAIDA'
   - quantidade (integer, not null)
   - colaborador_id (uuid, FK -> colaboradores, nullable) - apenas saídas
   - usuario_id (uuid) - usuário que registrou
   - usuario_nome (text) - nome do usuário (denormalizado para relatórios)
   - observacao (text)
   - created_at (timestamptz) - data/hora da movimentação

## Segurança (RLS)
- Todas as tabelas com RLS habilitado.
- Políticas allow anon+authenticated CRUD (app desktop, auth em nível aplicação).

## Funções
- **registrar_saida()** - SECURITY DEFINER, transação atômica para saída de estoque:
  valida estoque disponível, impede estoque negativo, insere movimentação, atualiza estoque.

## Seeds
- Usuário admin (senha: 1234, perfil ADMIN, primeiro_acesso=true)
- Usuário teste (senha: teste, perfil USUARIO, primeiro_acesso=false)
*/

-- ============================================================
-- TABELA: usuarios
-- ============================================================
CREATE TABLE IF NOT EXISTS usuarios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text UNIQUE NOT NULL,
  senha_hash text NOT NULL,
  nome text,
  perfil text NOT NULL DEFAULT 'USUARIO' CHECK (perfil IN ('ADMIN', 'USUARIO')),
  primeiro_acesso boolean NOT NULL DEFAULT true,
  ativo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE usuarios ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_usuarios" ON usuarios;
CREATE POLICY "anon_select_usuarios" ON usuarios FOR SELECT
  TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_insert_usuarios" ON usuarios;
CREATE POLICY "anon_insert_usuarios" ON usuarios FOR INSERT
  TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "anon_update_usuarios" ON usuarios;
CREATE POLICY "anon_update_usuarios" ON usuarios FOR UPDATE
  TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "anon_delete_usuarios" ON usuarios;
CREATE POLICY "anon_delete_usuarios" ON usuarios FOR DELETE
  TO anon, authenticated USING (true);

-- ============================================================
-- TABELA: produtos
-- ============================================================
CREATE TABLE IF NOT EXISTS produtos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo text UNIQUE,
  descricao text UNIQUE NOT NULL,
  unidade text NOT NULL DEFAULT 'UN' CHECK (unidade IN ('UN', 'CX', 'PCT', 'LT', 'KG')),
  estoque_minimo integer NOT NULL DEFAULT 0 CHECK (estoque_minimo >= 0),
  estoque_atual integer NOT NULL DEFAULT 0 CHECK (estoque_atual >= 0),
  observacoes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE produtos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_produtos" ON produtos;
CREATE POLICY "anon_select_produtos" ON produtos FOR SELECT
  TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_insert_produtos" ON produtos;
CREATE POLICY "anon_insert_produtos" ON produtos FOR INSERT
  TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "anon_update_produtos" ON produtos;
CREATE POLICY "anon_update_produtos" ON produtos FOR UPDATE
  TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "anon_delete_produtos" ON produtos;
CREATE POLICY "anon_delete_produtos" ON produtos FOR DELETE
  TO anon, authenticated USING (true);

-- ============================================================
-- TABELA: colaboradores
-- ============================================================
CREATE TABLE IF NOT EXISTS colaboradores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL,
  setor text,
  ativo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE colaboradores ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_colaboradores" ON colaboradores;
CREATE POLICY "anon_select_colaboradores" ON colaboradores FOR SELECT
  TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_insert_colaboradores" ON colaboradores;
CREATE POLICY "anon_insert_colaboradores" ON colaboradores FOR INSERT
  TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "anon_update_colaboradores" ON colaboradores;
CREATE POLICY "anon_update_colaboradores" ON colaboradores FOR UPDATE
  TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "anon_delete_colaboradores" ON colaboradores;
CREATE POLICY "anon_delete_colaboradores" ON colaboradores FOR DELETE
  TO anon, authenticated USING (true);

-- ============================================================
-- TABELA: movimentacoes
-- ============================================================
CREATE TABLE IF NOT EXISTS movimentacoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  produto_id uuid NOT NULL REFERENCES produtos(id) ON DELETE RESTRICT,
  tipo text NOT NULL CHECK (tipo IN ('ENTRADA', 'SAIDA')),
  quantidade integer NOT NULL CHECK (quantidade > 0),
  colaborador_id uuid REFERENCES colaboradores(id) ON DELETE SET NULL,
  usuario_id uuid,
  usuario_nome text,
  observacao text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE movimentacoes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_select_movimentacoes" ON movimentacoes;
CREATE POLICY "anon_select_movimentacoes" ON movimentacoes FOR SELECT
  TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "anon_insert_movimentacoes" ON movimentacoes;
CREATE POLICY "anon_insert_movimentacoes" ON movimentacoes FOR INSERT
  TO anon, authenticated WITH CHECK (true);

DROP POLICY IF EXISTS "anon_update_movimentacoes" ON movimentacoes;
CREATE POLICY "anon_update_movimentacoes" ON movimentacoes FOR UPDATE
  TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "anon_delete_movimentacoes" ON movimentacoes;
CREATE POLICY "anon_delete_movimentacoes" ON movimentacoes FOR DELETE
  TO anon, authenticated USING (true);

-- ============================================================
-- ÍNDICES
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_produtos_descricao ON produtos (descricao);
CREATE INDEX IF NOT EXISTS idx_produtos_codigo ON produtos (codigo);
CREATE INDEX IF NOT EXISTS idx_movimentacoes_produto_id ON movimentacoes (produto_id);
CREATE INDEX IF NOT EXISTS idx_movimentacoes_tipo ON movimentacoes (tipo);
CREATE INDEX IF NOT EXISTS idx_movimentacoes_created_at ON movimentacoes (created_at);
CREATE INDEX IF NOT EXISTS idx_movimentacoes_colaborador_id ON movimentacoes (colaborador_id);
CREATE INDEX IF NOT EXISTS idx_colaboradores_nome ON colaboradores (nome);

-- ============================================================
-- FUNÇÃO: registrar_saida (transação atômica)
-- ============================================================
CREATE OR REPLACE FUNCTION registrar_saida(
  p_produto_id uuid,
  p_quantidade integer,
  p_colaborador_id uuid DEFAULT NULL,
  p_usuario_id uuid DEFAULT NULL,
  p_usuario_nome text DEFAULT NULL,
  p_observacao text DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_estoque_atual integer;
  v_novo_estoque integer;
  v_produto_descricao text;
  v_result json;
BEGIN
  -- Lock the product row for the duration of the transaction
  SELECT estoque_atual, descricao INTO v_estoque_atual, v_produto_descricao
  FROM produtos
  WHERE id = p_produto_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN json_build_object('success', false, 'message', 'Produto não encontrado.');
  END IF;

  -- Validate: cannot exceed available stock
  IF p_quantidade > v_estoque_atual THEN
    RETURN json_build_object(
      'success', false,
      'message', 'Quantidade maior que o estoque disponível.',
      'estoque_atual', v_estoque_atual
    );
  END IF;

  v_novo_estoque := v_estoque_atual - p_quantidade;

  -- Prevent negative stock (safety check)
  IF v_novo_estoque < 0 THEN
    RETURN json_build_object('success', false, 'message', 'Estoque insuficiente.');
  END IF;

  -- Update stock
  UPDATE produtos
  SET estoque_atual = v_novo_estoque, updated_at = now()
  WHERE id = p_produto_id;

  -- Insert movement record
  INSERT INTO movimentacoes (produto_id, tipo, quantidade, colaborador_id, usuario_id, usuario_nome, observacao)
  VALUES (p_produto_id, 'SAIDA', p_quantidade, p_colaborador_id, p_usuario_id, p_usuario_nome, p_observacao);

  -- Build alert info
  v_result := json_build_object(
    'success', true,
    'message', 'Saída registrada com sucesso.',
    'novo_estoque', v_novo_estoque,
    'produto_descricao', v_produto_descricao,
    'estoque_minimo', (SELECT estoque_minimo FROM produtos WHERE id = p_produto_id)
  );

  RETURN v_result;
END;
$$;

-- ============================================================
-- FUNÇÃO: registrar_entrada (transação atômica)
-- ============================================================
CREATE OR REPLACE FUNCTION registrar_entrada(
  p_produto_id uuid,
  p_quantidade integer,
  p_usuario_id uuid DEFAULT NULL,
  p_usuario_nome text DEFAULT NULL,
  p_observacao text DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_estoque_atual integer;
  v_novo_estoque integer;
  v_produto_descricao text;
BEGIN
  SELECT estoque_atual, descricao INTO v_estoque_atual, v_produto_descricao
  FROM produtos
  WHERE id = p_produto_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN json_build_object('success', false, 'message', 'Produto não encontrado.');
  END IF;

  v_novo_estoque := v_estoque_atual + p_quantidade;

  UPDATE produtos
  SET estoque_atual = v_novo_estoque, updated_at = now()
  WHERE id = p_produto_id;

  INSERT INTO movimentacoes (produto_id, tipo, quantidade, usuario_id, usuario_nome, observacao)
  VALUES (p_produto_id, 'ENTRADA', p_quantidade, p_usuario_id, p_usuario_nome, p_observacao);

  RETURN json_build_object(
    'success', true,
    'message', 'Entrada registrada com sucesso.',
    'novo_estoque', v_novo_estoque,
    'produto_descricao', v_produto_descricao
  );
END;
$$;

-- ============================================================
-- SEED: Usuários iniciais
-- ============================================================
INSERT INTO usuarios (username, senha_hash, nome, perfil, primeiro_acesso, ativo)
SELECT 'admin', '$2b$10$GgEDV6ktQWTSPzVe9btFIe9ZJo186mVjD8BwrS.83vCBRCiLy1YKq', 'Administrador', 'ADMIN', true, true
WHERE NOT EXISTS (SELECT 1 FROM usuarios WHERE username = 'admin');

INSERT INTO usuarios (username, senha_hash, nome, perfil, primeiro_acesso, ativo)
SELECT 'teste', '$2b$10$j65jt.ELwVAz6D8U.wx63ebIdu..sRUGWAq7LTCcrlDI4RgDdoLge', 'Usuário de Teste', 'USUARIO', false, true
WHERE NOT EXISTS (SELECT 1 FROM usuarios WHERE username = 'teste');
