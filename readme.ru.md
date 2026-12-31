# BrewPage API: открытая публичная часть

[English](README.md)

Этот репозиторий — открытая часть [BrewPage](https://brewpage.app): контракт OpenAPI, документация и MCP-сервер `brewpage-mcp`. Сам сервис (бэкенд, фронтенд и инфраструктура) закрыт.

**Документация:** https://kochetkov-ma.github.io/brewpage-openapi/ | **Справочник API:** https://kochetkov-ma.github.io/brewpage-openapi/api-reference/

## Что такое BrewPage

[BrewPage](https://brewpage.app) — бесплатный хостинг HTML-страниц, Markdown-документов, многофайловых сайтов, AI-артефактов, JSON-документов, хранилищ ключ-значение и файлов. Регистрация и API-ключ не нужны. Используйте ссылку `link` из ответа без изменений: публикация может открываться по пути BrewPage или на собственном поддомене.

- **HTML и Markdown** — сырой HTML или Markdown, отрисованный в оформленную страницу, до 5 МиБ, с короткой ссылкой.
- **Сайты** — ZIP-архив или отдельные файлы (до 300 файлов, до 5 МиБ каждый (видео до 20 МиБ), всего до 20 МиБ; актуальные значения: `GET /api/limits`).
- **Ключ-значение** — пары в хранилище по namespace и ID, до 1000 ключей, изменяются владельцем на месте.
- **JSON** — произвольные документы до 1 МиБ, до 10 000 документов в namespace.
- **Файлы** — изображения, PDF, видео, аудио, архивы, код; до 5 МиБ (видео до 20 МиБ, через REST с `X-Owner-Token` бесплатного профиля до 50 МиБ), с предпросмотром.
- **Видимость** — без `?ns=` публикация приватная: не попадает в галерею и поиск, но открывается у любого, у кого есть ссылка. `ns=public` показывает страницы, сайты и файлы в галерее и карте сайта, их находят поисковые системы и AI-поиск. Секреты в открытые публикации не кладите. Публикации с паролем, JSON и ключ-значение не попадают в списки никогда.
- **Owner token** — каждый ответ на публикацию содержит `ownerToken`: им публикацию обновляют (ссылка не меняется), удаляют и перечисляют свои ресурсы. Аккаунт не нужен; по желанию можно бесплатно войти на https://account.brewpage.app, чтобы не терять страницы и токены. Ответ также содержит приватную ссылку управления `manageUrl`: ассистент отдаёт её пользователю вместе со ссылкой; публиковать её нельзя — кто её получил, может изменить или удалить страницу.
- **Срок хранения** — параметр `ttl` (в днях) при создании: до 30 дней без аккаунта (до 15 для 5 МиБ и больше, у сайта в сумме), до 90 с бесплатным профилем. Без `ttl` действует срок по умолчанию; обновление не продлевает срок, ориентируйтесь на `expiresAt` из ответа.
- **Доступ** — чтение без пароля и создание не требуют аккаунта. Защищённое чтение — заголовок `X-Password`, изменение и удаление — `X-Owner-Token`. При `429` ждите `Retry-After`.

Базовый адрес API: `https://brewpage.app`.

## Быстрый старт

Опубликовать HTML-страницу и получить ссылку:

```bash
curl -X POST 'https://brewpage.app/api/html?ns=public&format=html' \
  -H "Content-Type: application/json" \
  -H "User-Agent: MyAgent/1.0" \
  -d '{"content": "<h1>Привет, мир!</h1>"}'
```

Опубликовать файл приватно:

```bash
curl -X POST 'https://brewpage.app/api/files' \
  -H "User-Agent: MyAgent/1.0" \
  -F "file=@report.pdf"
```

Опубликовать собранный сайт из ZIP:

```bash
curl -X POST 'https://brewpage.app/api/sites?ns=public' \
  -H "User-Agent: MyAgent/1.0" \
  -F "archive=@site.zip"
```

Откройте `link` из ответа в браузере — больше ничего делать не нужно.

## Для LLM и агентов

Агентам часто нужно поделиться результатом — отчётом, сгенерированным HTML, промежуточным JSON — по одной ссылке, которая не меняется при обновлении. BrewPage делает это одним `POST` без OAuth, бакетов и инфраструктуры. Краткая инструкция для моделей: https://brewpage.app/llms.txt, полная: https://brewpage.app/llms-full.txt.

## MCP-сервер

`brewpage-mcp` предоставляет 13 инструментов для MCP-клиентов, включая Claude, Codex, Gemini и Cursor. Старые вызовы сохраняются. [Полный список](mcp-server/README.md)

Удалённый сервер `https://brewpage.app/mcp` работает через Streamable HTTP: публиковать можно сразу, без входа, но войти рекомендуем. Команда для Claude Code:

```bash
claude mcp add --transport http brewpage --scope user https://brewpage.app/mcp
```

> **Удалённый MCP: рекомендуем войти.** BrewPage работает и без входа, поэтому большинство ИИ-клиентов не предлагают войти. Войдите в клиенте один раз, и всё, что вы там публикуете, попадёт в ваш аккаунт BrewPage: страницы можно открыть с любого устройства и во всех клиентах, где вы вошли. Без входа страницу хранит токен владельца, который есть только у этого клиента.
>
> - Claude Code: `/mcp` → **brewpage** → **Authenticate** или `claude mcp login brewpage` в терминале.
> - Codex: `codex mcp add brewpage --url https://brewpage.app/mcp`, затем `codex mcp login brewpage`.
> - Приложения Claude: в Authentication выберите **Sign in when needed**, попросите «Опубликуй это в моём аккаунте BrewPage» и нажмите **Connect**.
> - ChatGPT: для своего MCP-сервера выберите **OAuth or no authentication**, попросите «Опубликуй это в моём аккаунте BrewPage» и войдите, когда ChatGPT предложит.
> - Cursor: попросите «Опубликуй это в моём аккаунте BrewPage» и войдите, когда Cursor откроет BrewPage.
> - Gemini CLI: `gemini mcp add --transport http --scope user brewpage https://brewpage.app/mcp`, затем `/mcp auth brewpage`.
> - Агенты Notion (Custom Agents): добавьте BrewPage как свой MCP-сервер (**Custom MCP server**) и нажмите **Connect**; войдите, когда Notion откроет BrewPage.
> - Другие клиенты: начните вход рядом с BrewPage в списке MCP-серверов (часто кнопка **Authenticate**).
>
> Страницы, опубликованные до входа, остаются как есть; чтобы добавить такую страницу в аккаунт, откройте https://account.brewpage.app/claim и вставьте её ссылку управления. Все инструкции: https://brewpage.app/integrations#mcp-sign-in

Локально через stdio (нужен Node.js):

```json
{
  "mcpServers": {
    "brewpage": {
      "command": "npx",
      "args": ["-y", "brewpage-mcp@3.18.0"]
    }
  }
}
```

### Yandex Cloud

Свою копию MCP-сервера можно запустить на ВМ Yandex Cloud с Container Optimized Image: вставьте [`mcp-server/yandex-cloud/docker-compose.yaml`](mcp-server/yandex-cloud/docker-compose.yaml) как Docker Compose-спецификацию ВМ и подключите `http://<адрес-ВМ>:3000/mcp`. Сервер обращается к публичному API `https://brewpage.app`. На своей копии нет OAuth (он остаётся на `https://brewpage.app/mcp`, где ничего не нужно разворачивать); вход в профиль выполняется по ссылке, которую вы подтверждаете на account.brewpage.app (или по её коду на account.brewpage.app/link), либо токеном Publish, вставленным в чат или заданным при развёртывании. Токен доступа, вход, выход и HTTPS: [инструкция](mcp-server/yandex-cloud/README.md#русский).

## Ресурсы

| Ресурс | Адрес |
|--------|-------|
| Сервис | https://brewpage.app |
| Контекст для LLM | https://brewpage.app/llms.txt |
| Полный справочник для LLM | https://brewpage.app/llms-full.txt |
| Спецификация OpenAPI (YAML) | [`openapi/openapi.yaml`](openapi/openapi.yaml) |
| MCP-сервер | [`mcp-server/`](mcp-server/) |
| npm-пакет | https://www.npmjs.com/package/brewpage-mcp |
| Интерактивная документация | https://kochetkov-ma.github.io/brewpage-openapi/ |
| GitHub Action | https://github.com/kochetkov-ma/brewpage-action |
| Плагины и навык публикации | https://github.com/kochetkov-ma/brewpage-publish-plugins |
| Код 27 официальных шаблонов, каждый в одном HTML-файле: например, игры, формы, опросы и планировщики, которые сохраняют то, что вводят посетители | https://github.com/kochetkov-ma/brewpage-templates |
| Релизы | https://github.com/kochetkov-ma/brewpage-openapi/releases |

Зеркала репозитория: [GitFlic](https://gitflic.ru/project/brewcode/brewpage-openapi), [SourceCraft](https://sourcecraft.dev/kochetkov-ma/brewpage-openapi), [GitVerse](https://gitverse.ru/brewpage/brewpage-openapi).

## Лицензия

[Apache 2.0](LICENSE) распространяется на контракт и документацию в этом репозитории. MCP-сервер, который пакуется отдельно, распространяется под [MIT](mcp-server/LICENSE). Сервис BrewPage (бэкенд, фронтенд и инфраструктура) остаётся закрытым.

---

Ещё от автора: [Yasna](https://yasna.bot) — личный ИИ-помощник в делах и в семье: напоминания, покупки, бюджет и планы в одном чате в Telegram и MAX.
