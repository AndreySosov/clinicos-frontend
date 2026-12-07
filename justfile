set shell := ["powershell.exe", "-NoLogo", "-Command"]

default:
    @just --list

# Установить зависимости frontend из package-lock.json.
install:
    npm ci

# Запустить frontend на http://127.0.0.1:5173.
dev:
    npm run dev

# Запустить тесты frontend.
test:
    npm test

# Собрать production-версию frontend в dist/.
build:
    npm run build

# Выполнить тесты и production-сборку.
check: test build
