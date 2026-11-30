# Publicação e serviços

O código-fonte permanece no GitHub. A interface está sendo preparada para Cloudflare Pages, com Functions e D1 para login, cotas e assinaturas. Consulte CLOUDFLARE_SETUP.md para configurar a prévia da branch codex/cloudflare-pages-plans.

A página atual continua em GitHub Pages até a prévia Cloudflare ser revisada. Não altere DNS nem remova a publicação atual durante essa avaliação.

## Prévia de vídeos públicos

O serviço FastAPI em backend/ continua separado no Render, porque usa Python e yt-dlp. Cloudflare Workers não executa esse serviço como está. Depois de criar o projeto Pages, inclua a origem pages.dev na variável FRONTEND_ORIGINS do Render para liberar CORS. Mantenha também a origem atual enquanto o GitHub Pages estiver publicado.

O Render é configurado por render.yaml e usa backend/Dockerfile. O serviço pode ficar inativo quando não recebe tráfego; a primeira requisição após o período parado pode demorar. A importação de links depende dos formatos e acessos públicos que TikTok e Instagram permitirem ao yt-dlp.

## Editor e conversão

O editor, o corte e a conversão FFmpeg WASM permanecem no navegador. Os arquivos escolhidos da galeria continuam sem ser enviados ao servidor. As cotas são reservadas pela API quando o usuário inicia uma criação e liberadas se a conversão falhar.

Como a conversão continua local e o JavaScript é público, as cotas controlam o fluxo oficial do site, mas não bloqueiam uma pessoa que modifique o app e execute o FFmpeg por fora.