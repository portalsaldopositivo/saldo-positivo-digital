# Ativação do assistente de encomendas CV

O código do portal está preparado, mas as funções só entram em funcionamento depois de aplicar a migração e publicar as Edge Functions no projeto Supabase.

## 1. Aplicar a base de dados
No projeto Supabase `sngotvozjhmhorwvilfp`, abrir **SQL Editor**, criar uma query, colar o conteúdo de `supabase/migrations/20261206_cv_assistant.sql` e executar.

## 2. Criar o primeiro administrador
1. Criar/iniciar sessão com a conta que será usada no painel em `/conta/`.
2. No Supabase, abrir **Authentication → Users** e copiar o UUID desse utilizador.
3. No SQL Editor, executar (substituindo o UUID):
```sql
insert into public.cv_admins (user_id)
values ('COLOCAR-AQUI-O-UUID-DO-UTILIZADOR')
on conflict (user_id) do nothing;
```
Só os UUIDs adicionados manualmente a esta tabela podem consultar e confirmar encomendas.

## 3. Publicar as Edge Functions
Com Supabase CLI instalado e autenticado, na pasta do repositório:
```bash
supabase link --project-ref sngotvozjhmhorwvilfp
supabase functions deploy create-cv-order --no-verify-jwt
supabase functions deploy cv-admin
supabase functions deploy redeem-cv-code --no-verify-jwt
```
As funções usam as variáveis geridas pelo Supabase: `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY`. Nunca copiar a service role key para HTML, GitHub ou mensagens.

## 4. Painel privado
Abrir `https://portalsaldopositivo.github.io/saldo-positivo-digital/carreira/assistente-encomendas.html` e iniciar sessão com a conta cujo UUID foi autorizado.

## 5. Teste obrigatório
Criar uma encomenda de teste no portal, verificar que aparece no painel, confirmar apenas depois de verificar o crédito real no banco, e validar o código de entrega no criador de CV. Confirmar que o código só libera o modelo correspondente e não libera qualquer outro modelo.

## Funcionamento
- As referências de encomenda têm o formato `SP-CV-XXXXX`.
- O código de entrega tem o formato `ENT-XXXXXXXX` e identifica a entrega do modelo comprado; o mesmo cliente pode voltar a validar o código para reabrir esse modelo no dispositivo.
- O cliente escolhe um dos oito modelos premium disponíveis e a função determina o preço no servidor (700 Kz profissional; 500 Kz primeiro emprego).
- A confirmação bancária é sempre manual. O sistema não interpreta comprovativos nem consulta a conta bancária.
- A função de criação guarda apenas o número WhatsApp de contacto e os dados do modelo/encomenda. Não guarda nome, e-mail ou dados do currículo.
- A entrega do modelo ocorre no navegador do cliente após validar o código. O cliente pode então guardar/imprimir em PDF.
- O WhatsApp continua a abrir uma conversa pré-preenchida; o envio de mensagens automático via API Meta fica para a integração futura.
