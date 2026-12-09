#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

API_HOST="127.0.0.1"
API_PORT="8000"
UI_PORT="5173"
API_URL="http://${API_HOST}:${API_PORT}"
DESKTOP_PROFILE_DIR="${TMPDIR:-/tmp}/continuum-desktop-profile"

if [ ! -x "$ROOT_DIR/.venv/bin/uvicorn" ]; then
  echo "Error: .venv/bin/uvicorn not found."
  echo "Create the virtual environment and install dependencies first:"
  echo "  python3 -m venv .venv && .venv/bin/pip install litellm fastapi 'uvicorn[standard]' keyring pytest"
  exit 1
fi

PIDS=()

cleanup() {
  echo ""
  echo "Shutting down Continuum services..."
  for pid in "${PIDS[@]:-}"; do
    if kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
    fi
  done
  wait 2>/dev/null || true
  exit 0
}

trap cleanup INT TERM

is_api_listening() {
  if command -v curl >/dev/null 2>&1; then
    curl -fsS --max-time 1 "${API_URL}/health" >/dev/null 2>&1
  else
    "$ROOT_DIR/.venv/bin/python" -c "import urllib.request; urllib.request.urlopen('${API_URL}/health', timeout=1)" >/dev/null 2>&1
  fi
}

wait_for_api() {
  local attempts=0
  while [ "$attempts" -lt 48 ]; do
    if is_api_listening; then
      return 0
    fi
    sleep 0.25
    attempts=$((attempts + 1))
  done
  return 1
}

open_default_browser() {
  if command -v open >/dev/null 2>&1; then
    open "$API_URL"
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$API_URL" >/dev/null 2>&1 &
  else
    echo "Open ${API_URL} in your browser."
  fi
}

if [ "${1:-}" = "--desktop" ]; then
  STARTED_API=0
  if is_api_listening; then
    echo "Continuum FastAPI backend is already running on ${API_URL}; reusing it."
  else
    echo "Starting Continuum FastAPI backend on ${API_URL}..."
    "$ROOT_DIR/.venv/bin/uvicorn" api.app:app --host "$API_HOST" --port "$API_PORT" --reload &
    PIDS+=("$!")
    STARTED_API=1
    if ! wait_for_api; then
      echo "Error: FastAPI backend failed to start on ${API_URL}." >&2
      cleanup
      exit 1
    fi
  fi

  CHROME_BIN=""
  for candidate in \
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser" \
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge" \
    "/Applications/Chromium.app/Contents/MacOS/Chromium" \
    "$(command -v google-chrome 2>/dev/null || true)" \
    "$(command -v chromium 2>/dev/null || true)"; do
    if [ -n "$candidate" ] && [ -x "$candidate" ]; then
      CHROME_BIN="$candidate"
      break
    fi
  done

  LAUNCHED_APP=0
  if [ -n "$CHROME_BIN" ]; then
    mkdir -p "$DESKTOP_PROFILE_DIR"
    echo "Opening Continuum desktop window (${CHROME_BIN##*/}) with isolated profile..."
    "$CHROME_BIN" \
      --app="$API_URL" \
      --user-data-dir="$DESKTOP_PROFILE_DIR" \
      --no-first-run \
      --no-default-browser-check \
      --window-size=1280,820 >/dev/null 2>&1 &
    APP_PID="$!"
    sleep 0.8
    if kill -0 "$APP_PID" 2>/dev/null; then
      LAUNCHED_APP=1
      if [ "$STARTED_API" -eq 1 ]; then
        echo "Press Ctrl+C to stop Continuum."
        wait "$APP_PID" || true
        cleanup
      fi
    else
      echo "Desktop app window exited early; falling back to default browser..."
    fi
  fi

  if [ "$LAUNCHED_APP" -eq 0 ]; then
    echo "Opening ${API_URL} in your default browser..."
    open_default_browser
    if [ "$STARTED_API" -eq 1 ]; then
      echo "FastAPI backend is running. Press Ctrl+C to stop."
      wait
    fi
  fi
  exit 0
fi

if is_api_listening; then
  echo "Continuum FastAPI backend is already running on ${API_URL}; reusing it."
else
  echo "Starting Continuum FastAPI backend on ${API_HOST}:${API_PORT}..."
  "$ROOT_DIR/.venv/bin/uvicorn" api.app:app --host "$API_HOST" --port "$API_PORT" --reload &
  PIDS+=("$!")
fi

if command -v npm >/dev/null 2>&1 && [ -d "$ROOT_DIR/ui/node_modules" ]; then
  echo "Starting Continuum Vite dev server on port ${UI_PORT}..."
  (cd "$ROOT_DIR/ui" && npm run dev -- --port "$UI_PORT") &
  PIDS+=("$!")
  echo ""
  echo "Continuum is running:"
  echo "  • UI (Vite dev):   http://localhost:${UI_PORT}"
  echo "  • API (FastAPI):   ${API_URL}"
  echo "  • Debug Console:   ${API_URL}/test-ui"
elif [ -f "$ROOT_DIR/ui/dist/index.html" ]; then
  echo ""
  echo "Continuum is running (serving built ui/dist via FastAPI):"
  echo "  • Workspace UI:    ${API_URL}/"
  echo "  • Debug Console:   ${API_URL}/test-ui"
else
  echo ""
  echo "Continuum FastAPI backend is running on ${API_URL}"
  echo "  • Debug Console:   ${API_URL}/test-ui"
  echo "  • Tip: run 'cd ui && npm install && npm run build' to enable the full React UI."
fi

echo "Press Ctrl+C to stop."
wait
