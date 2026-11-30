# Sound Sticker Studio

Editor web para criar figurinhas sonoras. O corte e a conversão com FFmpeg WASM acontecem no navegador; o arquivo escolhido da galeria não é enviado ao servidor.

## Planos

| Plano | Preço | Criações por dia |
| --- | ---: | ---: |
| Free | Grátis | 1 |
| Starter | R$ 4,99/mês | 10 |
| Premium | R$ 9,99/mês | 20 |
| Premium Plus | R$ 24,99/mês | Ilimitadas |

A branch codex/cloudflare-pages-plans prepara Pages Functions e D1 para login, cotas por conta e assinaturas. As cotas usam o dia de São Paulo. A reserva é feita ao iniciar uma conversão e liberada se a conversão falhar.

## Estado da migração

- O GitHub continua sendo o repositório.
- A branch de revisão não foi mesclada em main nem publicada.
- Os bancos D1 gratuitos sound-sticker-studio (produção) e sound-sticker-studio-preview (prévia) foram criados e receberam o esquema inicial; nenhum contém contas. Os dados de assinatura de teste ficam isolados na prévia.
- A criação do projeto Pages falhou por um erro interno da instalação Git do Cloudflare Pages. Repare/reconecte essa integração antes de ligar o repositório e publicar uma prévia.
- O importador de vídeos públicos continua no serviço Python/yt-dlp configurado no Render. O Worker gratuito não executa esse serviço como está; o importador fica separado durante a migração.
- O checkout Mercado Pago só aceita credenciais TEST- no ambiente de prévia. O ambiente de produção fica com pagamentos desligados.

Leia CLOUDFLARE_SETUP.md para configurar o projeto e as credenciais de teste. Leia DEPLOYMENT.md para detalhes do editor e do serviço de prévia.

As cotas do servidor controlam o fluxo oficial do site. Como a conversão permanece no navegador e o JavaScript é público, elas não impedem alguém de modificar o cliente e converter arquivos por fora.