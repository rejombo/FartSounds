# FartSounds

Приватное mobile-first PWA для персонального стриминга музыки (iOS/Safari-first) с метаданными из **iTunes Search API** и **Genius API**, строгой изоляцией пользователей и потоковой отдачей аудио через HTTP `Range` (`206 Partial Content`).

## Структура проекта

- `backend/` — FastAPI (async), SQLAlchemy 2.0, Alembic, Pydantic v2, iTunes/Genius клиенты, фоновая нормализация аудио через `ffmpeg` (`loudnorm`, M4A/AAC), HTTP `Range` стриминг.
- `web/` — React 18 + TypeScript + Vite + Tailwind CSS + Framer Motion + Zustand + TanStack Query + `vite-plugin-pwa` (Service Worker с явным обходом `/api/stream/*` мимо кэша).
- `docker-compose.yml` — `postgres`, `redis`, `backend`, `worker` (ARQ), `web` (Nginx с `X-Accel-Redirect` и `Accept-Ranges: bytes`).
- `.env.example` — шаблон переменных окружения.

## 1. Быстрый старт (Docker Compose)

```bash
cp .env.example .env
# Заполните JWT_SECRET, INVITE_CODE и (опционально) GENIUS_ACCESS_TOKEN
docker compose up --build -d
```

После запуска:
- Веб-приложение: `http://localhost:8080`
- OpenAPI документация бэкенда (внутри сети или при пробросе порта): `/docs`

## 2. Локальный запуск для разработки

### Backend (SQLite без PostgreSQL/Redis)
```bash
cd backend
python -m venv .venv
source .venv/bin/activate  # Windows: .venv\Scripts\activate
pip install -r requirements.txt
# Убедитесь, что ffmpeg установлен в системе
uvicorn app.main:app --reload --port 8000
```

### Frontend
```bash
cd web
npm install
npm run dev
```

Откройте `http://localhost:5173` (прокси `/api` уже настроен на `http://127.0.0.1:8000`).

## 3. HTTPS и установка на экран «Домой» iPhone (iOS)

Для работы **PWA**, **Service Worker** и **Media Session API** на экране блокировки iOS необходим валидный **HTTPS**.

Варианты:
1. **Caddy** (автоматический Let's Encrypt):
   ```caddy
   music.example.com {
       reverse_proxy localhost:8080
   }
   ```
2. **Cloudflare Tunnel** (`cloudflared`) — быстрый HTTPS без проброса портов.
3. **Tailscale Serve** — приватный HTTPS внутри вашей сети.

На iPhone откройте сайт в **Safari** → нажмите **«Поделиться»** → **«На экран Домой»**.

## 4. Проверка HTTP `Range` (`206 Partial Content`)

```bash
curl -i -H "Range: bytes=0-1023" \
  "http://localhost:8080/api/stream/<TRACK_ID>?token=<ACCESS_TOKEN>"
```

Ожидаемый ответ:
- Статус: `HTTP/1.1 206 Partial Content`
- Заголовки: `Accept-Ranges: bytes`, `Content-Range: bytes 0-1023/<TOTAL_SIZE>`, `Content-Length: 1024`.

## 5. Проверка строгой изоляции между двумя пользователями

1. Зарегистрируйте пользователя `alice` с `INVITE_CODE` через `POST /api/auth/register`.
2. Зарегистрируйте пользователя `bob` с `INVITE_CODE` через `POST /api/auth/register`.
3. От имени `alice`:
   - Найдите трек через `GET /api/search?q=...` и добавьте через `POST /api/tracks/add`.
   - Создайте плейлист `POST /api/playlists` и добавьте в него трек.
   - Поставьте лайк `POST /api/tracks/<id>/like` и сохраните позицию `PUT /api/player-state`.
4. От имени `bob`:
   - Проверьте `GET /api/tracks/library` — список **пуст**.
   - Проверьте `GET /api/playlists` — список **пуст**.
   - Проверьте `GET /api/player-state` — пустое состояние.
   - Проверьте `GET /api/tracks/shared` — готовый трек виден без указания источника, `in_library: false`.
   - Добавьте его в медиатеку `bob` через `POST /api/tracks/add` (мгновенное добавление без повторной обработки).
   - Удалите трек у `alice` через `DELETE /api/tracks/<id>/library` — у `bob` трек и файл остаются на месте.
