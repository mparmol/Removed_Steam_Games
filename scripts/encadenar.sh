#!/usr/bin/env bash
# Encadena las ejecuciones de Vigilancia sin depender del cron.
#
# Las pasadas multiples (ver vigilar.sh) no bastaron. Medido del 2 al 9 de diciembre:
# cada ejecucion cubre 5,4 h y acaba bien, pero entre una y otra el cron de Actions
# pasaba de media hora a siete sin disparar, y la vigilancia cubrio el 51% del tiempo.
# El 9 de diciembre RemGC publico la retirada de flyingshapes en pleno hueco (casi 6 h
# sin ninguna ejecucion) y no aviso nadie.
#
# Al acabar, cada ejecucion lanza la siguiente con workflow_dispatch: es uno de los dos
# eventos que el GITHUB_TOKEN SI puede disparar (los demas no crean ejecuciones, para
# evitar bucles). El cron se queda de respaldo para arrancar la cadena si se rompe.
#
# Uso:
#   encadenar.sh esperando WF...  exit 0 si alguna ejecucion de esos workflows espera turno
#   encadenar.sh lanzar           lanza la siguiente Vigilancia, salvo que ya haya alguien
#                                 esperando turno en el grupo
#
# Entorno: GITHUB_TOKEN y GITHUB_REPOSITORY (los pone Actions), GITHUB_REF_NAME (rama).
# Para `lanzar`, opcionalmente INICIO (epoch en que empezo a vigilar) y MIN_MINUTOS:
# si duro menos, NO se encadena. Es el freno contra un bucle de ejecuciones que fallan
# nada mas arrancar y se relanzan sin fin.
set -euo pipefail

case "${1:-}" in
  esperando | lanzar) ;;
  *) echo "uso: $0 esperando WF... | lanzar" >&2; exit 2 ;;
esac

API="${GITHUB_API_URL:-https://api.github.com}/repos/${GITHUB_REPOSITORY:?falta GITHUB_REPOSITORY}"
TOKEN="${GITHUB_TOKEN:?falta GITHUB_TOKEN}"

# Cuantas ejecuciones de los workflows dados esperan turno. Una ejecucion que espera
# al grupo de concurrencia sale como `pending`; las otras por si acaso. Las de mas de
# 12 h no cuentan: una atascada no puede tener la vigilancia cediendo el turno siempre.
cuantos_esperando() {
  local total=0 n wf
  for wf in "$@"; do
    n=$(curl -fsS --max-time 20 \
          -H "Authorization: Bearer ${TOKEN}" -H "Accept: application/vnd.github+json" \
          "${API}/actions/workflows/${wf}/runs?per_page=20" |
        node -e '
          let d = "";
          process.stdin.on("data", (c) => (d += c)).on("end", () => {
            const espera = new Set(["queued", "pending", "waiting", "requested"]);
            const ahora = Date.now();
            let runs;
            try { runs = JSON.parse(d).workflow_runs; } catch { process.exit(1); }
            const n = runs.filter(
              (r) => espera.has(r.status) && ahora - Date.parse(r.created_at) < 12 * 3600e3,
            ).length;
            console.log(n);
          });
        ') || return 1
    total=$(( total + n ))
  done
  echo "$total"
}

esperando() {
  local n
  # Si la API falla se sigue vigilando: cortar la vigilancia por una consulta caida
  # costaria horas, y retrasar un barrido unos minutos no cuesta nada.
  if ! n=$(cuantos_esperando "$@"); then
    echo "encadenar: no se pudo consultar la cola; se sigue como si no esperase nadie" >&2
    return 1
  fi
  [ "$n" -gt 0 ]
}

lanzar() {
  if [ -n "${MIN_MINUTOS:-}" ]; then
    if [ -z "${INICIO:-}" ]; then
      echo "::warning::no consta cuando empezo la vigilancia: no se encadena, queda el cron"
      return 0
    fi
    local duro=$(( ($(date -u +%s) - INICIO) / 60 ))
    if [ "$duro" -lt "$MIN_MINUTOS" ]; then
      echo "::warning::la vigilancia solo duro ${duro} min (minimo ${MIN_MINUTOS}): no se encadena, queda el cron"
      return 0
    fi
  fi

  # Si ya espera alguien (un barrido, o una Vigilancia del cron), lanzar otra solo
  # serviria para cancelarlo: en un grupo de concurrencia la ultima en llegar desplaza
  # a la que esperaba. Y un barrido desplazado es un barrido perdido.
  local n
  if n=$(cuantos_esperando watch.yml sweep.yml bootstrap.yml) && [ "$n" -gt 0 ]; then
    echo "ya hay ${n} ejecucion(es) esperando turno: no hace falta encadenar"
    return 0
  fi

  if curl -fsS --max-time 20 --retry 3 --retry-all-errors --retry-delay 10 -X POST \
       -H "Authorization: Bearer ${TOKEN}" -H "Accept: application/vnd.github+json" \
       "${API}/actions/workflows/watch.yml/dispatches" \
       -d "{\"ref\":\"${GITHUB_REF_NAME:-main}\"}"; then
    echo "siguiente Vigilancia lanzada"
  else
    echo "::error::no se pudo lanzar la siguiente Vigilancia: la cadena se rompe hasta que dispare el cron"
    return 1
  fi
}

case "$1" in
  esperando) shift; esperando "$@" ;;
  lanzar) lanzar ;;
esac
