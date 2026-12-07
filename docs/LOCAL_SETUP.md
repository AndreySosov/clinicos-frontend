# Локальный запуск ClinicOS

Frontend и backend хранятся в соседних каталогах: `ClinicOS_frontend` и `ClinicOS`. Для полного сценария проверки предложений нужны оба проекта: Vite отдаёт React-интерфейс и проксирует запросы `/api` в FastAPI.

## Требования

- Python `>=3.14,<3.15` и `uv` — для backend;
- Node.js и npm — для frontend;
- PowerShell или другая оболочка, в которой доступны приведённые команды.

## Первый запуск

Откройте первое окно PowerShell из каталога `ClinicOS_frontend` и запустите backend:

```powershell
Set-Location ..\ClinicOS
uv sync --extra dev
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
uv run clinicos db upgrade
uv run clinicos demo seed
uv run clinicos serve
```

Backend будет доступен на `http://127.0.0.1:8000`; документация API находится на `http://127.0.0.1:8000/docs`. Команда `demo seed` добавляет watchlist для постановления № 736 и синтетический внутренний документ. Она сама по себе не создаёт предложение на проверку. Чтобы получить предложение, выполните описанный в `../ClinicOS/README.md` шаг проверки источника и анализа. Для него может понадобиться сетевой доступ к официальному источнику и LLM-настройки из `ClinicOS/.env`; ключ LLM не требуется для одного только запуска интерфейса.

Публичной регистрации нет. Пользователя создаёт администратор backend; пример команды есть в `../ClinicOS/README.md` (`clinicos auth create-owner`). Не задавайте пароль во frontend и не добавляйте его в `.env` frontend.

Оставьте backend запущенным. Во втором окне PowerShell из каталога `ClinicOS_frontend` выполните:

```powershell
npm ci
npm run dev
```

Откройте `http://127.0.0.1:5173`. По умолчанию Vite направляет относительные запросы `/api` на `http://127.0.0.1:8000`. Войдите под созданной администратором учетной записью. Bearer-токен хранится только в памяти браузера; после перезагрузки страницы нужно войти снова.

## Адрес API и развёртывание на VPS

Адрес задаётся публичной переменной сборки `VITE_API_BASE_URL` (это адрес, а не секрет). Пустое значение использует относительный `/api`; в dev-режиме запросы проксирует Vite на локальный backend. Пример переменной находится в `.env.example`.

Для VPS рекомендуется отдать frontend и API под одним origin: собрать frontend с пустым `VITE_API_BASE_URL`, настроить веб-сервер на раздачу `dist/` и reverse proxy `/api/` на FastAPI (`127.0.0.1:8000`). Для SPA настройте возврат `index.html` для frontend-маршрутов. При одном origin CORS не требуется.

Текущий FastAPI app не регистрирует `CORSMiddleware` (см. `../ClinicOS/src/api/app.py`). Если frontend и API будут на разных origin, одного `VITE_API_BASE_URL` недостаточно: backend/edge должен разрешить точный origin frontend, методы `GET`, `POST`, `PUT`, `DELETE` и заголовки `Authorization`, `Content-Type` (включая preflight `OPTIONS`). Для bearer-заголовка cookies не нужны, поэтому `allow_credentials` оставляйте выключенным; не используйте wildcard origin. Backend в рамках frontend-задач не меняется.

Например, для отдельного API домена задайте перед сборкой:

```powershell
$env:VITE_API_BASE_URL = 'https://api.example.org'
npm run build
```

Изменение переменной требует новой сборки frontend. Не включайте в неё пароли, access-токены или другие секреты.

## Проверки и сборка

Из `ClinicOS_frontend`:

```powershell
npm test
npm run build
```

`npm test` запускает тесты API-клиента. `npm run build` проверяет TypeScript и создаёт статические файлы в `dist/`.

Для production разместите `dist/` на статическом сервере и настройте reverse proxy `/api` на backend. Прокси Vite работает только в режиме разработки.

## Если интерфейс не загружает предложения

- Убедитесь, что backend запущен в первом окне и доступен на порту `8000`.
- Проверьте, что миграции выполнены (`uv run clinicos db upgrade`) и демо-данные добавлены (`uv run clinicos demo seed`). Эти команды выполняются из `ClinicOS`. Seed не создаёт предложение: для него требуется отдельно выполнить проверку источника и анализ, см. `../ClinicOS/README.md`.
- Посмотрите сообщение интерфейса и вывод процесса backend. Не публикуйте содержимое `.env`.

Интерфейс использует существующие backend-маршруты `GET /api/proposals`, `GET /api/proposals/{id}`, `POST /api/proposals/{id}/accept` и `POST /api/proposals/{id}/reject`. Backend-код и подробности его настройки находятся в `../ClinicOS`; см. `../ClinicOS/docs/DEVELOPMENT.md`.
