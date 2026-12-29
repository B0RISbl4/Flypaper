# Flypaper

Живые обои: небо над Санкт-Петербургом с реальным положением солнца и луны
и ближайший к городу самолёт — рейс, маршрут, борт, высота, скорость.
Чистые HTML, CSS и JS без сборки, плюс небольшой Python-сервер.

## Структура

```
public/                         корень сайта — сервер отдаёт только эту папку
├── index.html                  обои
└── assets/
    ├── css/pages/wallpapers.css
    ├── js/wallpapers/          main.js, цвета неба, облака, демо-рейсы, а также
    │                           astronomy.js (солнце и луна), moon.js (диск луны), stars.js (звёзды, метеор),
    │                           planets.js (положение и блеск планет),
    │                           star-catalog.js (координаты и блеск 2900 звёзд, Yale Bright Star Catalogue)
    └── img/
        ├── moon.jpg            карта Луны (NASA’s Scientific Visualization Studio, CGI Moon Kit)
        ├── liveries/           хвосты авиакомпаний по коду IATA: XX.png + empty.png
        └── shapes/             силуэты самолётов по типу ICAO

server/                         Python-сервер (пакет flypaper)
├── pyproject.toml              зависимости и команда запуска
├── src/flypaper/
│   ├── config.py               адрес, порт, координаты, радиус, интервал опроса
│   ├── app.py                  HTTP: статика из public/ и JSON-API
│   ├── pollers.py              фоновый опрос FlightRadar24
│   ├── flights.py              ближайшие самолёты
│   ├── registration.py         страна регистрации по бортовому номеру
│   └── ratelimit.py            пауза при ответе 429
└── tests/                      тесты (pytest)
```

## Запуск

Нужен Python 3.10+. Один раз установить сервер в виртуальное окружение:

```
python -m venv .venv
.venv\Scripts\activate             # Windows; на Linux/macOS: source .venv/bin/activate
python -m pip install -e "./server[dev]"
```

Запуск (из любой папки):

```
python -m flypaper                 # http://127.0.0.1:8000
```

Открыть для других устройств в сети (адрес и порт задаются переменными окружения):

```
# Linux / macOS
HOST=0.0.0.0 PORT=8000 python -m flypaper
# Windows PowerShell
$env:HOST="0.0.0.0"; $env:PORT="8000"; python -m flypaper
```

Папку сайта можно указать явно: `FLYPAPER_PUBLIC_DIR=/путь/к/public`.

Если API недоступен, обои переходят в демо-режим. Скрипты подключены как ES-модули,
поэтому страницу нужно открывать через HTTP, а не двойным щелчком по файлу.

## API

`GET /api/aircraft` — `{"aircraft": {...}}`, ближайший к Петербургу самолёт или `null`.
Фоновый поток опрашивает FlightRadar24 раз в 10 секунд.

## CI/CD

[Автоматические проверки, деплой из `main` и откат](deploy/README.md)

## Тесты

```
python -m pytest server
```
