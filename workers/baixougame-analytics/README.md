# BaixouGame Analytics Worker

Worker privado que fornece estatísticas agregadas da Cloudflare para a página /admin/analytics/.

## Segurança

- A rota fica sob baixougame.com.br/admin/*, já protegida pelo Cloudflare Access.
- O Worker valida a assinatura, o emissor, o público e a validade do JWT do Access.
- O token da API Cloudflare é armazenado como secret do Worker (CF_ANALYTICS_TOKEN).
- O token deve ter somente a permissão Analytics Read, restrita à zona baixougame.com.br.
- Nenhum token ou endereço IP de visitante é enviado ao navegador.
- O Worker não grava dados de visitantes.

## Configuração necessária

No Cloudflare, crie um API Token com permissão de leitura de Analytics e restrinja os recursos à zona baixougame.com.br. Não use Global API Key nem um token com permissões de edição.

Depois, no Worker baixougame-analytics, abra Settings → Variables and Secrets e adicione:
- Name: CF_ANALYTICS_TOKEN
- Type: Secret
- Value: o token criado para leitura de Analytics

A rota esperada é baixougame.com.br/admin/analytics-api*.
A aplicação Cloudflare Access existente para baixougame.com.br/admin/* deve continuar protegendo a página e a API.

## Métricas

- IPs únicos estimados por dia (não equivalem a pessoas únicas).
- Visualizações de página, requisições e bytes transferidos.
- URLs, países e navegadores com mais requisições.

As datas seguem os agrupamentos UTC fornecidos pela Cloudflare. O dia atual pode estar incompleto e as tabelas de requisições incluem tráfego automatizado.
