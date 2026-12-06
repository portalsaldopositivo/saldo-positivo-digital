# Configuração do Supabase — Saldo Positivo Digital

## O que esta primeira versão prepara
- Perfis ligados às contas de autenticação.
- Catálogo de produtos públicos apenas quando ativos.
- Encomendas e respetivos itens.
- Assinaturas Essencial, Plus e Premium.
- Pedidos de serviços e respetivo estado.
- Políticas RLS para cada cliente consultar apenas os próprios dados.

## Passo 1 — Criar o projeto
1. Acede a https://supabase.com/dashboard
2. Cria uma conta ou inicia sessão.
3. Escolhe **New project**.
4. Nome sugerido: **Saldo Positivo Digital**.
5. Guarda a palavra-passe da base de dados num gestor de palavras-passe. Não a envies no chat nem a coloques no GitHub.
6. Escolhe uma região disponível adequada aos teus utilizadores e confirma os custos antes de criar.

## Passo 2 — Criar as tabelas
1. Abre o projeto.
2. Entra em **SQL Editor**.
3. Abre o ficheiro `supabase/schema.sql` neste repositório.
4. Copia todo o conteúdo, cola no SQL Editor e executa.
5. Confirma em **Table Editor** que aparecem as tabelas: profiles, products, orders, order_items, subscriptions e service_requests.

## Passo 3 — Configurar autenticação
1. Abre **Authentication → URL Configuration**.
2. Define como Site URL: `https://portalsaldopositivo.github.io`.
3. Adiciona às Redirect URLs: `https://portalsaldopositivo.github.io/saldo-positivo-digital/**`.
4. Em Authentication → Providers, ativa Email.
5. Mantém a confirmação de email ativada para produção. Podemos ajustar o fluxo de testes depois.

## Passo 4 — Guardar os dados públicos de ligação
No projeto, abre **Project Settings → API** (ou **API Keys**, conforme a interface).
Precisaremos apenas de:
- Project URL
- Publishable key (ou a chave pública legada anon)

Estas duas informações podem ser usadas no frontend com políticas RLS corretamente configuradas. **Nunca partilhes nem publiques a Secret key, service_role, palavra-passe da base de dados ou tokens privados.** Se tiveres dúvida sobre qual é a chave, não a envies.

## Segurança e limites desta fase
- Este esquema é uma base inicial; ainda não está ligado ao portal.
- Não ativa pagamentos nem cria assinaturas pagas.
- As encomendas e assinaturas não podem ser marcadas como pagas pelo navegador.
- A confirmação de pagamentos terá de passar por uma Edge Function que valide o webhook do fornecedor.
- Os ficheiros pagos devem ficar em armazenamento privado, com entrega autorizada.
- Antes de abrir ao público, vamos testar políticas RLS, recuperação de palavra-passe, confirmação de email e isolamento entre contas.

Documentação oficial:
- Auth: https://supabase.com/docs/guides/auth
- Segurança/RLS: https://supabase.com/docs/guides/database/secure-data
- Edge Functions: https://supabase.com/docs/guides/functions


## Núcleo administrativo unificado

A migração `supabase/migrations/20261206_admin_core.sql` cria a autorização administrativa central e o registo de auditoria, sem apagar nem substituir as tabelas CV, encomendas, produtos, subscrições ou direitos Gumroad existentes. Os utilizadores já autorizados em `cv_admins` são copiados como administradores principais.

A função `admin-core` valida a sessão Supabase e o papel ativo no servidor. Nesta primeira entrega disponibiliza consultas protegidas para o resumo, encomendas, produtos, serviços, subscrições, encomendas CV e auditoria. Não permite confirmar pagamentos, emitir reembolsos, movimentar dinheiro, alterar dados bancários ou publicar/apagar produtos.

### Ativação

1. No SQL Editor do projeto, executar uma vez o ficheiro `supabase/migrations/20261206_admin_core.sql`.
2. Publicar a Edge Function `admin-core` no Supabase com verificação JWT ativada.
3. Abrir `https://portalsaldopositivo.github.io/saldo-positivo-digital/admin/` e entrar com a conta administrativa já autorizada.

O painel é de consulta nesta etapa. O módulo CV existente continua separado no seu fluxo de confirmação manual e não é substituído. O webhook Gumroad continua responsável por validar as compras diretamente com a API Gumroad.


### Gestão de produtos por rascunhos

A migração `supabase/migrations/20261206_admin_product_drafts.sql` cria uma área isolada para preparar produtos sem tocar no catálogo público. Executar essa migração no SQL Editor antes de utilizar o separador **Rascunhos**.

Depois, publicar novamente a Edge Function `admin-core` com a versão atualizada de `supabase/functions/admin-core/index.ts`. Atualizar também o ficheiro `admin/index.html` no GitHub Pages.

Fluxo:
1. Owner ou manager cria/edita um rascunho.
2. O rascunho pode ser submetido para aprovação.
3. Apenas owner pode aprovar ou rejeitar.
4. A aprovação não publica o produto: a publicação no catálogo continua a ser uma operação separada e não está incluída nesta fase.

Os rascunhos não são apresentados aos clientes e não alteram os produtos existentes.
