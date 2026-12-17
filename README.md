# Onde estou ❤️ — pertinho, mesmo de longe

Site privado para compartilhar a localização de um aparelho com outra pessoa, sem que ela instale app ou crie conta.

## Como funciona

- A página inicial cria uma sessão com dois segredos aleatórios: um para controlar o compartilhamento e outro para visualizar.
- O link de visualização é enviado à pessoa escolhida.
- O navegador do dono pede permissão de localização e envia coordenadas para uma API protegida.
- A página de acompanhamento consulta a API automaticamente a cada 3 segundos.
- O mapa usa OpenStreetMap com Leaflet e um marcador de coração rosa pulsante que acompanha a posição recebida.
- O link expira em 24 horas. O botão **Encerrar e invalidar o link** desativa a sessão e apaga as coordenadas atuais.

**Importante:** atualização quase em tempo real por consulta a cada 3 segundos (não é rastreamento garantido em segundo plano). iOS/Android podem suspender geolocalização quando o navegador fica em segundo plano, a tela bloqueia ou a economia de bateria entra em ação. Para melhor continuidade, mantenha a página principal aberta e o aparelho com permissões de localização habilitadas.

## 1. Criar o banco Supabase

1. Crie um projeto em https://supabase.com/.
2. Abra **SQL Editor**.
3. Cole e execute o conteúdo de `supabase.sql`.
4. Em **Project Settings → API**, copie:
   - Project URL
   - `service_role` secret (não use a chave `anon` aqui).

## 2. Configurar variáveis

Crie `.env.local` na raiz:

```env
SUPABASE_URL=https://SEU-PROJETO.supabase.co
SUPABASE_SERVICE_ROLE_KEY=SUA_SERVICE_ROLE_KEY
APP_URL=http://localhost:3000
```

Nunca compartilhe a `SUPABASE_SERVICE_ROLE_KEY`, nem a coloque em variáveis `NEXT_PUBLIC_`.

## 3. Rodar localmente

Requer Node.js 18.17 ou superior.

```bash
npm install
npm run dev
```

Abra http://localhost:3000. Para testar geolocalização fora de localhost, use HTTPS.

## 4. Publicar na Vercel

1. Envie esta pasta para um repositório GitHub.
2. Na Vercel, escolha **Add New → Project** e importe o repositório.
3. Em **Settings → Environment Variables**, adicione:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `APP_URL` com a URL pública, por exemplo `https://onde-estou-seu-nome.vercel.app`
4. Faça Deploy. Se mudar variáveis depois, faça novo Deploy.

## Uso

1. Abra o site no seu celular.
2. Toque em **Criar meu link privado**.
3. Toque em **Enviar pelo WhatsApp / compartilhar** e mande o link para sua namorada.
4. Toque em **Ativar minha localização** e permita o acesso.
5. Para parar definitivamente, toque em **Encerrar e invalidar o link**.

Pausar atualizações neste aparelho interrompe o envio, mas mantém a sessão e o link válidos. Encerrar invalida o link.

## Mapa

O mapa utiliza os tiles públicos do OpenStreetMap com a biblioteca Leaflet. A atribuição aos colaboradores do OpenStreetMap aparece no próprio mapa. O marcador personalizado em formato de coração pulsa e se reposiciona quando chegam novas coordenadas.

## Segurança e limitações

- O link de acompanhamento funciona como uma senha: envie somente à pessoa desejada.
- O segredo do proprietário fica no armazenamento local do navegador do aparelho que criou a sessão.
- A API usa hash SHA-256 dos segredos no banco.
- O banco não é acessível diretamente por usuários anônimos; a chave de serviço fica somente no servidor.
- A localização é dado sensível. Compartilhe apenas com consentimento e encerre quando não precisar mais.
- Sessões expiram após 24 horas. A limpeza física de registros antigos pode ser automatizada no Supabase.
- O projeto não promete rastreamento contínuo com o navegador fechado ou em segundo plano.
# geocaliza-o
# geocaliza-o
