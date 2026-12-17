# Onde estou ❤️ — localização persistente em tempo real

Aplicativo web (PWA) privado para compartilhar sua localização em tempo real com outra pessoa, com banco PostgreSQL próprio e hospedagem do site no Netlify.

## O que foi incluído

- **Sessão persistente e recuperação**: crie links permanentes (ou com validade de 24h, 7 dias ou 30 dias), altere o recado exibido no mapa e recupere o controle em outro aparelho usando o código `XXXX-XXXX-XXXX`.
- **Banco PostgreSQL próprio (`db/schema.sql`)**: armazena sessões (`location_sessions`) e o rastro recente do trajeto (`location_points`, até 200 pontos por sessão) com tokens protegidos por hash SHA-256.
- **PWA instalável**: `manifest.webmanifest`, ícones e Service Worker para instalar na tela inicial do celular.
- **Continuidade no navegador**: `Screen Wake Lock` para manter a tela ativa, retomada automática ao voltar do segundo plano e fila de reenvio offline.
- **Rastreamento 24/7 em segundo plano (`/api/webhook`)**: compatível com **OwnTracks** (modo HTTP), **GPSLogger** e atalhos HTTP para continuar atualizando mesmo com a tela bloqueada.
- **Mapa em tempo real**: OpenStreetMap via Leaflet com marcador de coração pulsante, círculo de precisão, trajeto percorrido, velocidade, bateria, botão de centralizar e links diretos para Google Maps e Waze.

## 1. Preparar o banco PostgreSQL no servidor

No servidor PostgreSQL (`187.87.206.181`):

```bash
sudo -u postgres psql -c "CREATE USER onde_estou WITH PASSWORD 'SENHA_FORTE';"
sudo -u postgres psql -c "CREATE DATABASE onde_estou OWNER onde_estou;"
psql "postgresql://onde_estou:SENHA_FORTE@127.0.0.1:5432/onde_estou" -f db/schema.sql
```

Libere conexões externas com SSL no `postgresql.conf` (`listen_addresses = '*'`, `ssl = on`) e `pg_hba.conf`, além da porta `5432/tcp` no firewall para que as funções do Netlify acessem o banco.

## 2. Variáveis de ambiente

Copie `.env.example` para `.env.local` (uso local) e configure as mesmas variáveis no Netlify:

```env
DATABASE_URL=postgresql://onde_estou:SENHA_FORTE@187.87.206.181:5432/onde_estou
DATABASE_SSL=prefer-no-verify
APP_URL=https://seu-site.netlify.app
```

> Nunca exponha `DATABASE_URL` com prefixo `NEXT_PUBLIC_`.

## 3. Rodar localmente

Requer Node.js 18.17 ou superior:

```bash
npm install
npm run dev
```

Para testar a conexão com o banco, acesse `GET /api/health`.

## 4. Publicar no Netlify

1. Conecte o repositório GitHub (`LyusHenrique/geocaliza-o`) no Netlify (`Add new site -> Import an existing project`).
2. O arquivo `netlify.toml` já define `command = "npm run build"` e `publish = ".next"`.
3. Em **Site configuration -> Environment variables**, adicione `DATABASE_URL`, `DATABASE_SSL` e `APP_URL`.
4. Faça o deploy.

## 5. Rastreamento 24/7 com tela bloqueada (opcional)

Depois de criar seu link na tela inicial, abra a seção **Rastreamento 24/7 em segundo plano (OwnTracks / GPSLogger)** e copie a URL `/api/webhook?s=...&k=...`:

- **OwnTracks (Android / iOS)**: Preferences -> Connection -> Mode: `HTTP` -> URL: cole a URL do webhook.
- **GPSLogger (Android)**: Logging Details -> Log to Custom URL -> cole a URL do webhook com parâmetros `&lat=%LAT&lon=%LON&acc=%ACC&spd=%SPD&batt=%BATT`.
