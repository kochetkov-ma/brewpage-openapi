# BrewPage MCP on Yandex Cloud (self-hosted)

[English](#english) | [Русский](#русский)

## English

Your own copy of the BrewPage MCP server (brewpage-mcp 3.7.0 or newer) on a Yandex Cloud VM. It calls the public `https://brewpage.app` API: publications land on brewpage.app, the VM keeps only the optional sign-in token.

### 1. No Docker needed?

Connect the hosted server `https://brewpage.app/mcp` instead: nothing to deploy, and account sign-in (OAuth) works there through your client. A self-hosted copy has no OAuth.

### 2. Deploy

1. Create a VM from the Container Optimized Image and paste [`docker-compose.yaml`](docker-compose.yaml) as its Docker Compose specification (the `docker-compose` metadata key in the CLI).
2. To protect the port, uncomment `BREWPAGE_HTTP_AUTH_TOKEN` and set 32 or more random letters and digits. It is required before the server can store a profile token.
3. Allow inbound TCP `3000` in the VM's security group, only from the addresses of your agents.
4. Add `http://<vm-address>:3000/mcp` to your MCP client as a Streamable HTTP server. With the access token, the client sends it as a header. Claude Code:

```bash
claude mcp add --transport http brewpage-self http://<vm-address>:3000/mcp --header "Authorization: Bearer <access token>"
```

Other clients (`.mcp.json` style):

```json
{ "mcpServers": { "brewpage-self": { "type": "http", "url": "http://<vm-address>:3000/mcp",
  "headers": { "Authorization": "Bearer <access token>" } } } }
```

Without any sign-in, publishing works at once: each answer returns the page link, a management link and an owner token. Keep the management link and the token privately; they are how you edit or delete the page later.

### 3. Sign in to your BrewPage profile

All three ways need `BREWPAGE_HTTP_AUTH_TOKEN`.

1. **By link (recommended):** ask the agent to sign the server in to BrewPage. It shows a link to https://account.brewpage.app/link with a code. Open it, sign in if asked, check that the page shows the same code and press **Allow**. The server receives its own Publish token and from then on publishes into your profile. The token never appears in the chat.
2. **By code on another device:** open https://account.brewpage.app/link anywhere you are signed in and type the code the agent showed.
3. **Paste a token, or set it at deploy time:** open https://account.brewpage.app/tokens, click **New token**, keep the **Publish** scope, copy the token and paste it into the chat with a request to sign the server in. Or set it as `BREWPAGE_OWNER_TOKEN` in the compose file: then it never passes through the chat and cannot be replaced or removed from it.

Optional: `BREWPAGE_MCP_CLIENT_LABEL` names this server on the approval page.

### 4. Sign out or rotate

Ask the agent to sign the server out (`account`, action `sign_out`); this deletes the stored token and cancels a sign-in link that is still open. To rotate, revoke the old token at https://account.brewpage.app/tokens, sign the server out and sign in again. A token set with `BREWPAGE_OWNER_TOKEN` changes only in the compose file. Sign out before removing `BREWPAGE_HTTP_AUTH_TOKEN`: a server that keeps a stored token without it refuses to start and says how to fix it.

### 5. Security

- The server speaks plain HTTP, and calls carry owner tokens and management links. Keep the security group open only to your agents, and put HTTPS in front (for example Yandex Application Load Balancer) before the server is used over the open internet.
- Behind a load balancer or proxy, set `BREWPAGE_TRUSTED_PROXY_CIDRS` to its addresses (comma list). The server then reads each agent's address from `X-Forwarded-For`; otherwise every agent shares the proxy's address and its per-address limits.
- Allow a sign-in link only when its code matches the one your agent showed. A token pasted into the chat passes through your AI provider; sign-in by link and `BREWPAGE_OWNER_TOKEN` avoid that.
- One container holds one BrewPage account: everyone using this server publishes into that profile. Other people pass their own `ownerToken` per call, which always wins over the server's token.
- The stored token lives in the `brewpage-mcp-state` volume. It survives restarts and image updates; deleting the volume or the VM disk signs the server out.

### Marketplace card text

> BrewPage MCP lets AI agents publish HTML pages, sites, files, JSON and key-value data to brewpage.app and get a shareable link back. This image runs your own copy of the server; it calls the public brewpage.app API. It works without an account: each answer returns the link, a management link and an owner token to keep. To publish into your BrewPage profile, set an access token on the server and ask the agent to sign in: open the link it shows and press Allow (or type its code at account.brewpage.app/link). A Publish token pasted into the chat or set at deploy time works too. Account sign-in through your AI client (OAuth) is available on the hosted server https://brewpage.app/mcp, with nothing to deploy. Open port 3000 only to your agents and put HTTPS in front.

## Русский

Своя копия MCP-сервера BrewPage (brewpage-mcp 3.7.0 или новее) на ВМ Yandex Cloud. Сервер обращается к публичному API `https://brewpage.app`: публикации появляются на brewpage.app, на ВМ хранится только необязательный токен входа.

### 1. Docker не нужен?

Подключите готовый сервер `https://brewpage.app/mcp`: ничего разворачивать не надо, и вход в аккаунт (OAuth) там работает через ваш клиент. На своей копии сервера OAuth нет.

### 2. Развёртывание

1. Создайте ВМ из Container Optimized Image и вставьте [`docker-compose.yaml`](docker-compose.yaml) как Docker Compose-спецификацию (ключ метаданных `docker-compose` в CLI).
2. Чтобы защитить порт, раскомментируйте `BREWPAGE_HTTP_AUTH_TOKEN` и задайте 32 или больше случайных букв и цифр. Без него сервер не сохранит токен профиля.
3. Откройте входящий TCP `3000` в группе безопасности ВМ только для адресов ваших агентов.
4. Добавьте `http://<адрес-ВМ>:3000/mcp` в MCP-клиент как Streamable HTTP-сервер. Если задан токен доступа, клиент передаёт его в заголовке. Claude Code:

```bash
claude mcp add --transport http brewpage-self http://<адрес-ВМ>:3000/mcp --header "Authorization: Bearer <токен доступа>"
```

Другие клиенты (в стиле `.mcp.json`):

```json
{ "mcpServers": { "brewpage-self": { "type": "http", "url": "http://<адрес-ВМ>:3000/mcp",
  "headers": { "Authorization": "Bearer <токен доступа>" } } } }
```

Без входа публиковать можно сразу: в каждом ответе есть ссылка на страницу, ссылка управления и токен владельца. Сохраните ссылку управления и токен в надёжном месте: только с ними страницу можно изменить или удалить.

### 3. Вход в свой профиль BrewPage

Для всех трёх способов нужен `BREWPAGE_HTTP_AUTH_TOKEN`.

1. **По ссылке (рекомендуем):** попросите агента войти на сервере в BrewPage. Он покажет ссылку на https://account.brewpage.app/link с кодом. Откройте её, при необходимости войдите, проверьте, что на странице тот же код, и нажмите **Allow**. Сервер получит собственный токен Publish и дальше будет публиковать в ваш профиль. Токен не появляется в чате.
2. **По коду на другом устройстве:** откройте https://account.brewpage.app/link там, где вы вошли в аккаунт, и введите код, который показал агент.
3. **Вставить токен или задать при развёртывании:** откройте https://account.brewpage.app/tokens, нажмите **New token**, оставьте право **Publish**, скопируйте токен и вставьте его в чат с просьбой войти на сервере. Или задайте его в `BREWPAGE_OWNER_TOKEN` в compose-файле: тогда он не проходит через чат и из чата его нельзя заменить или удалить.

Необязательно: `BREWPAGE_MCP_CLIENT_LABEL` задаёт имя сервера на странице подтверждения.

### 4. Выход и замена токена

Попросите агента выйти на сервере (`account`, действие `sign_out`): сохранённый токен будет удалён, а ещё открытая ссылка для входа отменена. Чтобы заменить токен, отзовите старый на https://account.brewpage.app/tokens, выйдите на сервере и войдите снова. Токен из `BREWPAGE_OWNER_TOKEN` меняется только в compose-файле. Выйдите на сервере, прежде чем убирать `BREWPAGE_HTTP_AUTH_TOKEN`: сервер с сохранённым токеном без него не запустится и подскажет, как это исправить.

### 5. Безопасность

- Сервер работает по обычному HTTP, а в вызовах передаются токены владельца и ссылки управления. Держите группу безопасности открытой только для своих агентов и поставьте перед сервером HTTPS (например, Yandex Application Load Balancer), прежде чем пользоваться им через открытый интернет.
- За балансировщиком или прокси задайте `BREWPAGE_TRUSTED_PROXY_CIDRS` с его адресами (через запятую). Тогда сервер берёт адрес каждого агента из `X-Forwarded-For`; иначе все агенты делят адрес прокси и его лимиты на адрес.
- Нажимайте Allow, только если код на странице совпадает с кодом от агента. Токен, вставленный в чат, проходит через вашего ИИ-провайдера; вход по ссылке и `BREWPAGE_OWNER_TOKEN` этого избегают.
- Один контейнер хранит один аккаунт BrewPage: все, кто пользуется этим сервером, публикуют в этот профиль. Другие люди передают свой `ownerToken` в каждом вызове, он всегда важнее токена сервера.
- Сохранённый токен лежит в томе `brewpage-mcp-state`. Он переживает перезапуски и обновления образа; удаление тома или диска ВМ означает выход.

### Текст для карточки Marketplace

> BrewPage MCP позволяет ИИ-агентам публиковать HTML-страницы, сайты, файлы, JSON и данные «ключ-значение» на brewpage.app и сразу получать ссылку. Образ запускает вашу копию сервера, которая обращается к публичному API brewpage.app. Работает без аккаунта: в каждом ответе есть ссылка, ссылка управления и токен владельца, которые нужно сохранить. Чтобы публиковать в свой профиль BrewPage, задайте на сервере токен доступа и попросите агента войти: откройте показанную ссылку и нажмите Allow (или введите код на account.brewpage.app/link). Подойдёт и токен Publish, вставленный в чат или заданный при развёртывании. Вход в аккаунт через ИИ-клиент (OAuth) доступен на готовом сервере https://brewpage.app/mcp, без развёртывания. Открывайте порт 3000 только для своих агентов и ставьте перед сервером HTTPS.
