# Sistema Offline-First

## Visão geral

O app foi adaptado para funcionar **offline-first**: continua totalmente
utilizável sem internet, guarda as alterações localmente, e sincroniza tudo
com o Supabase assim que a conexão volta.

Nenhuma dependência nova foi adicionada — tudo usa APIs nativas do navegador
(IndexedDB) já disponíveis no Electron.

## Arquivos novos

```
src/lib/localdb.ts       Wrapper de baixo nível sobre IndexedDB
src/lib/connectivity.ts  Detecção real de conectividade (não só navigator.onLine)
src/lib/offlineCache.ts  Cache local das tabelas + fila de alterações pendentes ("outbox")
src/lib/db.ts            Facade compatível com a API do supabase-js usada no app
src/lib/syncEngine.ts    Motor que sincroniza a fila quando há conexão
src/hooks/useSyncStatus.ts        Hook React para status de conexão/sincronização
src/components/SyncStatusCard.tsx Indicador + modal exibidos no Dashboard
```

## Como funciona

### 1. Camada de dados (`db.ts`)

Todas as páginas trocaram `import { supabase } from '@/lib/supabase'` por
`import { db } from '@/lib/db'`. A API do `db` é intencionalmente idêntica ao
subconjunto do supabase-js já usado (`.from(tabela).select().eq().order()...`,
`.rpc(nome, params)`), então as páginas quase não precisaram mudar.

Para cada operação:

- **Leitura (`select`)**: se online, busca no Supabase, atualiza o cache local
  e retorna o resultado. Se offline (ou a rede falhar no meio do caminho),
  responde com os dados do cache local, aplicando os mesmos filtros/ordenação
  que seriam aplicados no servidor.
- **Escrita (`insert`/`update`/`delete`)**: se online, tenta enviar direto ao
  Supabase. Se a chamada falhar por causa da rede (não por erro de validação
  normal, que continua sendo mostrado ao usuário como sempre), ou se já
  estiver offline, a alteração é aplicada no cache local imediatamente e
  registrada na fila (`outbox`) para ser reenviada depois.
- **`rpc` (`registrar_entrada`, `registrar_saida`, `estornar_movimentacao`)**:
  mesma lógica. Offline, a lógica de negócio dessas funções é replicada em
  JavaScript (calcula novo estoque, valida saldo disponível, etc.) para que o
  app continue confiável sem internet. A validação final e definitiva sempre
  acontece no servidor quando a operação é sincronizada.

### 2. Fila de alterações (`offlineCache.ts`)

Cada alteração feita offline vira um "outbox op" com uma descrição legível
("Entrada (offline): 5 UN de Papel A4", "Novo colaborador: João Silva"...).
As operações guardam a ordem de criação (`seq`) para serem reproduzidas na
mesma sequência durante a sincronização.

Casos especiais tratados:

- Editar ou excluir um registro que **ainda nem foi sincronizado** (criado
  offline) não gera uma operação nova — a operação de criação pendente é
  atualizada ou cancelada diretamente.
- Estornar um lançamento que ainda não foi sincronizado cancela o lançamento
  original em vez de gerar um estorno para algo que o servidor nem conhece.

### 3. Sincronização (`syncEngine.ts`)

Quando a conectividade volta (detectada por `connectivity.ts`, que faz uma
verificação real contra o Supabase, não apenas `navigator.onLine`):

1. A fila é reproduzida **na ordem em que foi criada**.
2. Ao inserir um registro criado offline (produto, colaborador, usuário), o
   id temporário é mapeado para o id real devolvido pelo servidor — e esse
   mapeamento é aplicado às operações seguintes da mesma fila que referenciam
   aquele id (por exemplo, uma entrada de estoque para um produto cadastrado
   offline momentos antes).
3. Se uma operação falhar por um motivo de negócio real (ex.: outro
   computador já zerou o estoque enquanto este estava offline), a
   sincronização para naquele ponto, marca a operação com erro, e tudo fica
   visível no modal de sincronização para o usuário decidir (tentar de novo
   ou descartar aquela alteração específica).
4. **Só quando a fila inteira é confirmada sincronizada com sucesso** é que o
   cache local é atualizado com os dados definitivos do servidor e a fila é
   considerada vazia — ou seja, os dados "pendentes" locais só somem depois
   da confirmação completa, conforme solicitado.

### 4. Indicador no Dashboard

`SyncStatusCard` mostra:

- Bolinha verde/cinza + "Online"/"Offline".
- Quantas alterações estão aguardando sincronização.
- Ao clicar, abre um modal com a lista detalhada de cada alteração pendente
  (o que é, quando foi feita, e se deu erro), um botão "Sincronizar agora" e
  a opção de descartar operações que ficaram com erro.

## Limitações conhecidas

- O cache de relatórios (`Relatorios.tsx`) guarda por padrão os últimos 6
  meses de movimentações para uso offline; períodos mais antigos exigem
  conexão. Isso é só para a leitura de relatórios — lançar entradas/saídas/
  estornos funciona offline independente de período.
- Como qualquer sistema offline-first, se dois dispositivos alterarem o
  mesmo registro enquanto ambos estão offline, quem sincronizar por último
  pode receber um erro de conflito (e não uma sobrescrita silenciosa) — o
  usuário vê isso no modal de sincronização e decide como proceder.
