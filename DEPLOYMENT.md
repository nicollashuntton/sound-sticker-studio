# Prévia de vídeos por URL

A interface continua hospedada no GitHub Pages. O serviço FastAPI em `backend/` obtém prévias de links públicos e devolve o vídeo para o navegador; FFmpeg WASM continua fazendo a edição localmente.

## Publicar o serviço no Render

1. No Render, crie um Blueprint a partir deste repositório e selecione o arquivo `render.yaml`.
2. Confirme o serviço `sound-sticker-studio-media`. O arquivo configura o domínio esperado pela interface: `https://sound-sticker-studio-media.onrender.com`.
3. Mantenha `FRONTEND_ORIGIN` definido como a origem do GitHub Pages, sem caminho (por exemplo, `https://nicollashuntton.github.io`). Se a origem real do Pages for diferente, ajuste a variável no Render.
4. Aguarde o deploy e confirme que `/health` retorna `{"status":"ok"}`.
5. Ative/publica o GitHub Pages após revisar e integrar esta branch.

Se o Render atribuir outro domínio, atualize a constante `MEDIA_API` em `index.html` para esse domínio e publique a interface. CORS libera somente a origem indicada em `FRONTEND_ORIGIN`.

## Limites e privacidade

- Aceita somente links HTTPS públicos de páginas de vídeo do TikTok e Instagram; URLs de outros sites, posts privados, conteúdo que exija login e lives são recusados.
- O serviço não recebe cookies nem credenciais. Ele não tenta entrar em contas nem contornar controles de acesso.
- O limite é 80 MB e 3 minutos por vídeo; duas transferências podem ser processadas ao mesmo tempo.
- Arquivos são gravados em uma pasta temporária exclusiva e apagados ao concluir a resposta ou em caso de falha. O Render pode desligar instâncias gratuitas quando ociosas, e a primeira solicitação pode demorar.
- O vídeo obtido passa pelo backend para a prévia. A etapa de corte/conversão continua no aparelho usando FFmpeg WASM.
- A extração depende dos formatos e acessos públicos que TikTok/Instagram permitem ao yt-dlp naquele momento; links podem deixar de funcionar sem aviso.
- CORS limita quais páginas podem usar a API em navegadores, mas não é autenticação nem impede chamadas diretas. O serviço público pode ser usado por clientes fora do site; use limites do provedor ou adicione controle contra abuso antes de oferecer a um público amplo.
- Respeite os direitos e as regras aplicáveis ao conteúdo. Não use para acessar material privado.
