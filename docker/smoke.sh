#!/bin/sh
# Sobe a imagem vazia e confere o básico: uso: sh docker/smoke.sh imagem [porta]
set -eu
image="$1"
port="${2:-3217}"
name="finanzas-smoke-$$"
volume="$name-data"
cleanup() {
  docker rm -f "$name" >/dev/null 2>&1 || true
  docker volume rm "$volume" >/dev/null 2>&1 || true
}
trap cleanup EXIT

start() {
  docker run -d --name "$name" -p "127.0.0.1:$port:3210" -v "$volume:/app/data" "$image" >/dev/null
  for _ in $(seq 1 60); do
    curl -fsS "http://127.0.0.1:$port/configuracoes" >/dev/null 2>&1 && return 0
    sleep 1
  done
  docker logs "$name"
  return 1
}

start
for path in / /lancamentos /limites "/configuracoes?aba=dados" /api/backup; do
  curl -fsS -o /dev/null "http://127.0.0.1:$port$path" || { echo "falhou: $path"; docker logs "$name"; exit 1; }
done

# nem segredos nem banco dentro da imagem
found=$(docker run --rm --entrypoint sh "$image" -c 'find /app -name ".env*" -o -name "*.db"')
[ -z "$found" ] || { echo "arquivos indevidos na imagem: $found"; exit 1; }

# os dados continuam depois de recriar o contêiner
docker exec "$name" node -e "require('fs').writeFileSync('/app/data/marca','ok')"
docker rm -f "$name" >/dev/null
start
docker exec "$name" node -e "process.exit(require('fs').existsSync('/app/data/finanzas.db') && require('fs').existsSync('/app/data/marca') ? 0 : 1)"
echo "imagem ok"
