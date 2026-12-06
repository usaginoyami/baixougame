# Publicador seguro do catálogo Recomp

Este Worker substitui o token pessoal do GitHub usado anteriormente no navegador.

## Arquitetura

- O painel continua lendo o catálogo público do repositório.
- O Worker só aceita POST de `https://baixougame.com.br`.
- O Worker valida a assinatura, emissor, audiência e validade do JWT emitido pelo Cloudflare Access.
- O GitHub App gera tokens temporários no servidor.
- Cada publicação cria uma branch e uma Pull Request em `usaginoyami/UsagiGameLauncher`; nunca atualiza `main` diretamente.
- O Worker valida campos do catálogo, identificadores duplicados, links HTTPS e capas JPEG (tipo, tamanho e dimensões).

## Configuração no Cloudflare

1. Crie um Worker chamado `baixougame-publisher` e publique o conteúdo de `src/index.js`.
2. Configure o domínio personalizado `publisher.baixougame.com.br` para esse Worker.
3. Crie uma aplicação Cloudflare Access para `publisher.baixougame.com.br/*` e permita somente seu e-mail.
4. Crie também uma aplicação Access para proteger `baixougame.com.br/admin/recomp/*`, com a mesma política de acesso.
5. Na aplicação Access do publicador, copie a **Application Audience (AUD) Tag**.
6. Configure os três valores abaixo como **Secrets**, não como variáveis de texto:
   - `ACCESS_AUD`: a Application Audience Tag do Access.
   - `ACCESS_TEAM_DOMAIN`: domínio do seu time Access, sem `https://` (ex.: `meutime.cloudflareaccess.com`).
   - `GITHUB_PRIVATE_KEY`: chave privada PEM do GitHub App.
7. Para cada secret, execute o comando abaixo e cole o valor somente no prompt seguro do Wrangler:

```sh
npx wrangler secret put ACCESS_AUD
npx wrangler secret put ACCESS_TEAM_DOMAIN
npx wrangler secret put GITHUB_PRIVATE_KEY
```

8. Depois de configurar o Access, abra `https://publisher.baixougame.com.br/` no navegador e conclua o login uma vez. Como o publicador fica em um subdomínio separado, essa etapa cria a sessão Access que o painel usará na chamada de publicação.
9. Confirme que a instalação do GitHub App está limitada ao repositório `UsagiGameLauncher` e que as permissões são Contents: Read and write; Pull requests: Read and write; Metadata: Read-only.
10. Confira os valores não secretos em `wrangler.toml`. O `GITHUB_REPOSITORY_ID` deve corresponder ao ID numérico do repositório de destino. Não coloque `ACCESS_AUD`, `ACCESS_TEAM_DOMAIN` ou a chave privada em `[vars]`.
11. Publique:

```sh
cd worker
npx wrangler deploy
```

Se usar o dashboard, configure as mesmas variáveis não secretas em Settings > Variables and Secrets e mantenha os três valores acima como Secrets. O arquivo `wrangler.toml` declara esses nomes em `secrets.required`, para que o Wrangler valide sua presença antes do deploy.

## Teste seguro

- Sem sessão Access, `POST /publish` deve responder 401.
- Origem diferente de `https://baixougame.com.br` deve responder 403.
- Um catálogo inválido deve ser rejeitado.
- Uma publicação válida deve criar uma branch `catalog-update-*` e uma PR em `UsagiGameLauncher`.
- Verifique que a branch `main` do repositório destino não é alterada pelo Worker.

O painel aponta para `https://publisher.baixougame.com.br`. Ele não funcionará para publicar até o Worker e as aplicações Access estarem configurados. O painel continuará podendo carregar o catálogo público.

## Diagnóstico de erro JWT do GitHub App

Se o painel retornar `A JSON web token could not be decoded`, o Worker agora mostra, sem revelar a chave privada nem o JWT, o formato PEM, o tamanho da chave RSA, a validação local da assinatura, o valor `iss` e o fingerprint SHA-256 da chave pública derivada.

Compare o fingerprint informado pelo Worker com o fingerprint exibido em **GitHub > Settings > Developer settings > GitHub Apps > BaixouGame Publisher > Credentials > Key pairs**. Eles precisam ser idênticos. Se forem diferentes, gere uma nova chave privada dentro do próprio aplicativo **BaixouGame Publisher** e atualize somente o secret `GITHUB_PRIVATE_KEY` do Worker com o PEM completo. Mantenha a chave antiga ativa até confirmar que a nova funciona; nunca envie o PEM, o JWT ou outros secrets em mensagens e nunca os adicione ao repositório.

A verificação local confirma que a assinatura corresponde à chave privada carregada, mas somente a comparação do fingerprint confirma que essa chave é uma das chaves públicas cadastradas no GitHub para o aplicativo.
