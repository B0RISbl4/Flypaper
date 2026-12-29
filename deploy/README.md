# Обновление Flypaper

[GitHub Actions](https://github.com/B0RISbl4/Flypaper/actions/workflows/ci-cd.yml)
запускает pytest на Python 3.10 и 3.12 и проверяет синтаксис модулей JavaScript
при каждом push в `main`, а также в pull request. Push в `dev` сам по себе
не запускает проверки. Если из `dev` уже открыт pull request, новые коммиты
запускают проверки этого pull request.

1. Отправьте изменения в `dev` и откройте pull request в `main`.
2. Проверьте результаты тестов и объедините изменения.
3. После проверок итогового коммита в `main` задание `deploy` обновит сайт.
   Прямой push в `main` тоже запускает деплой.

Чтобы повторить деплой, выберите **Flypaper → Run workflow → main**.
Сервер принимает только текущий коммит `main`. Для возврата к старому коду
через GitHub отмените нужные изменения с помощью `git revert` и влейте исправление в `main`.

## Как устроен сервер

Окружение GitHub `production` разрешает деплой только из ветки `main`.
Оно хранит адрес `DEPLOY_HOST`, закрытый ключ `DEPLOY_KEY` и проверенную запись
`DEPLOY_KNOWN_HOSTS`. Ключ привязан через `restrict,command="/usr/local/bin/flypaper-deploy"`
к отдельной учётной записи `flypaper-deploy`. У неё есть право через sudo
перезапускать только `flypaper.service`.

Скрипт [flypaper-deploy](flypaper-deploy) получает коммит из публичного репозитория
в локальную копию Git, готовит отдельное окружение Python в `/srv/flypaper/releases`
и переключает ссылку `/srv/flypaper/current`. Nginx читает статику через
`/opt/flypaper/public`, а systemd запускает Python из текущего релиза.
Если главная страница или JSON API не проходят проверку, скрипт восстанавливает
предыдущий релиз и перезапускает службу. Первоначальная установка сохранена
в `/opt/flypaper`.

## Команды администратора на сервере

Проверка активной версии и журнала службы

```sh
readlink -f /srv/flypaper/current
readlink -f /srv/flypaper/previous
journalctl -u flypaper.service -n 50 --no-pager
```

Для экстренного отката на предыдущий успешный релиз выполните

```sh
sudo -u flypaper-deploy /usr/local/bin/flypaper-deploy rollback
```

Эта команда меняет местами текущую и предыдущую версии. Следующий успешный
деплой снова установит версию из `main`.

Серверная копия скрипта принадлежит root. После проверки изменений скрипта
обновите её отдельно из доверенной копии репозитория на сервере

```sh
sudo install -o root -g root -m 755 deploy/flypaper-deploy /usr/local/bin/flypaper-deploy
```
