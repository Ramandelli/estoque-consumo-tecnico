# Estoque Consumo Técnico

Sistema desktop de controle de estoque de produtos de consumo para assistência técnica, com **modo offline completo**: funciona sem internet e sincroniza sozinha quando a conexão volta.

## Funcionalidades

- **Arquitetura offline-first**: IndexedDB em cache + fila de alterações com detecção de conectividade — sincroniza sozinha ao voltar a rede (detalhes em [`OFFLINE.md`](./OFFLINE.md))
- **Engine de sincronização** com resolução de conflitos e garantia de idempotência — nenhuma movimentação é duplicada nem perdida
- Dashboard com gráficos de entrada, saída e consumo por período (Recharts)
- Relatórios em PDF gerados no próprio app (jsPDF + autotable), com totais, filtros e identificação do responsável
- Estorno de movimentações com trilha de auditoria
- Controle de colaboradores e usuários com senha em hash bcrypt
- Instalador Windows (`.exe`) gerado com electron-builder

## Stack

| Camada | Tecnologias |
| --- | --- |
| Desktop | Electron |
| Front-end | React 19, TypeScript, Vite, Tailwind CSS |
| Backend | Supabase (banco e autenticação) |
| Persistência local | IndexedDB |
| Gráficos e relatórios | Recharts, jsPDF |

## Como rodar

```sh
npm install
npm run dev             # apenas a interface (Vite)
npm run electron:dev    # interface + janela Electron
npm run build           # build web de produção
npm run electron:build  # gera o instalador .exe (Windows)
```

## Estrutura

```
src/          interface (React + TypeScript)
electron/     processo principal do Electron
supabase/     migrations e funções do backend
OFFLINE.md    documentação do modo offline-first
```


## Credenciais

O repositório não inclui credenciais — **crie as suas**:

1. Crie um projeto em [supabase.com](https://supabase.com)
2. Em **Project Settings → API**, copie a *Project URL* e a *anon key*
3. Substitua os placeholders em `src/lib/supabase.ts`:
   - `https://SEU-PROJETO.supabase.co`
   - `SUA_CHAVE_SUPABASE_AQUI`
4. Aplique as migrations de `supabase/migrations/` no SQL Editor do Supabase
