
#! /bin/zsh

set -e

docker compose build taskboard
docker compose create taskboard
docker compose start taskboard
tailscale serve --bg 3000