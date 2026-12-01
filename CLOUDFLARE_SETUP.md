# Preparar a publicação Cloudflare

O site estático continua com o GitHub como repositório. A branch de revisão é codex/cloudflare-pages-plans. Não a mescle em main até revisar a prévia. O projeto Pages sound-sticker-studio.pages.dev agora está criado e conectado ao GitHub. Implantações de produção e prévias estão desligadas; a branch atual não foi publicada. O site GitHub Pages continua como versão atual.

## Pages e Functions

1. O projeto sound-sticker-studio.pages.dev está conectado ao repositório nicollashuntton/sound-sticker-studio, com main como branch de produção.
2. O projeto usa a raiz do repositório, saída de build "." e comando de build vazio. O HTML, CSS e JavaScript não exigem compilação.
3. O wrangler.toml define as Functions em functions/ e os bindings D1 separados por ambiente.
4. Para revisar uma prévia, habilite somente a branch codex/cloudflare-pages-plans depois de configurar o login e confirmar a publicação de prévia. As implantações de produção e as prévias estão desligadas agora.
5. Não altere o domínio atual nem o DNS durante a revisão. Depois de uma prévia, inclua https://sound-sticker-studio.pages.dev em FRONTEND_ORIGINS do Render, mantendo também a origem GitHub Pages.

## Banco e migração

O banco gratuito sound-sticker-studio foi criado na conta Cloudflare conectada e recebeu as seis tabelas da migração desta branch; não há usuários ou assinaturas cadastrados. Ele está na região ENAM (Estados Unidos). O app guarda um identificador Google com hash e o e-mail verificado para contas e assinaturas de teste. Antes de abrir o cadastro ao público, publique um aviso de privacidade que explique esse armazenamento. Aplique a migração com Wrangler nos dois bancos para registrar o histórico da ferramenta. As tabelas já foram criadas; a migração usa CREATE IF NOT EXISTS:

    npx wrangler d1 migrations apply sound-sticker-studio --remote
    npx wrangler d1 migrations apply sound-sticker-studio-preview --remote

A Function usa a binding D1 chamada DB. A produção aponta a sound-sticker-studio e a prévia aponta a sound-sticker-studio-preview; mantenha os bancos separados para que assinaturas de teste nunca liberem planos na produção. A aplicação grava o hash do identificador Google, o e-mail verificado, a sessão, o uso diário e o estado da assinatura. O banco está na região ENAM (Estados Unidos); antes de abrir o cadastro ao público, publique um aviso de privacidade que explique esse armazenamento. O e-mail é necessário para criar uma assinatura no modo de teste do Mercado Pago.

## Login Google

Crie um OAuth Client do tipo aplicação Web no Google Cloud Console. Adicione como URI de redirecionamento autorizado:

    https://SEU-PROJETO.pages.dev/api/auth/callback

Para uma prévia de branch, também autorize a URL completa de callback da prévia. Configure GOOGLE_CLIENT_ID como variável e GOOGLE_CLIENT_SECRET como segredo no ambiente Preview e, depois da revisão, no Production. Nunca grave segredos no GitHub.

## Assinaturas: somente sandbox

A interface apresenta os quatro planos confirmados. O checkout só aceita credenciais de teste do Mercado Pago com prefixo TEST-, PAYMENTS_MODE=test e PAYMENTS_ENABLED=true. Por padrão, o Wrangler mantém pagamentos desligados. Configure MP_ACCESS_TOKEN e MP_WEBHOOK_SECRET como segredos somente no ambiente Preview; não use credenciais de produção.

Configure no painel do Mercado Pago os eventos de assinatura subscription_preapproval e subscription_authorized_payment, além de payments, usando:

    https://SEU-PROJETO.pages.dev/api/webhooks/mercadopago

O endpoint confere o HMAC-SHA256 de x-signature, request-id e data.id e consulta a assinatura ao Mercado Pago antes de mudar o plano. Confirme o comportamento com contas e credenciais de teste antes de considerar qualquer mudança.

## Serviço de prévia TikTok/Instagram

O importador atual usa Python, yt-dlp e um serviço web configurado no Render. Ele não roda como está dentro de Cloudflare Workers. A branch preserva esse serviço e prepara o CORS para incluir a origem do Pages; após escolher o nome final do projeto, adicione a origem pages.dev à variável FRONTEND_ORIGINS do Render. O editor local e o FFmpeg WASM continuam no navegador.

## Limitações de operação

O contador diário usa o fuso America/Sao_Paulo e a cota é reservada ao iniciar a conversão. Se a conversão falhar, a interface libera a reserva; uma aba fechada abruptamente pode deixar uma reserva até o dia seguinte. Como a conversão é local e o código do navegador é público, o servidor protege o fluxo oficial do site, mas não consegue impedir que alguém modifique o JavaScript e rode o FFmpeg localmente por fora.
