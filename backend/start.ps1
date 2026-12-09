$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $RootDir

$ApiHost = "127.0.0.1"
$ApiPort = 8000
$UiPort = 5173

$UvicornExe = Join-Path $RootDir ".venv\Scripts\uvicorn.exe"
$PythonExe = Join-Path $RootDir ".venv\Scripts\python.exe"

if (-not (Test-Path $UvicornExe)) {
    Write-Host "Error: .venv\Scripts\uvicorn.exe not found." -ForegroundColor Red
    Write-Host "Create the virtual environment and install dependencies first:"
    Write-Host "  py -m venv .venv"
    Write-Host "  .\.venv\Scripts\pip install litellm fastapi 'uvicorn[standard]' keyring pytest"
    exit 1
}

if ($args -contains "--desktop") {
    & $PythonExe (Join-Path $RootDir "desktop.py")
    exit $LASTEXITCODE
}

$Processes = @()

try {
    Write-Host "Starting Continuum FastAPI backend on ${ApiHost}:${ApiPort}..."
    $ApiProc = Start-Process -FilePath $UvicornExe `
        -ArgumentList "api.app:app", "--host", $ApiHost, "--port", "$ApiPort", "--reload" `
        -WorkingDirectory $RootDir `
        -PassThru -NoNewWindow
    $Processes += $ApiProc

    $NpmCmd = Get-Command npm -ErrorAction SilentlyContinue
    $UiNodeModules = Join-Path $RootDir "ui\node_modules"
    $UiDistIndex = Join-Path $RootDir "ui\dist\index.html"

    if ($NpmCmd -and (Test-Path $UiNodeModules)) {
        Write-Host "Starting Continuum Vite dev server on port ${UiPort}..."
        $UiProc = Start-Process -FilePath $NpmCmd.Source `
            -ArgumentList "run", "dev", "--", "--port", "$UiPort" `
            -WorkingDirectory (Join-Path $RootDir "ui") `
            -PassThru -NoNewWindow
        $Processes += $UiProc
        Write-Host ""
        Write-Host "Continuum is running:"
        Write-Host "  - UI (Vite dev):   http://localhost:${UiPort}"
        Write-Host "  - API (FastAPI):   http://${ApiHost}:${ApiPort}"
        Write-Host "  - Debug Console:   http://${ApiHost}:${ApiPort}/test-ui"
    }
    elseif (Test-Path $UiDistIndex) {
        Write-Host ""
        Write-Host "Continuum is running (serving built ui\dist via FastAPI):"
        Write-Host "  - Workspace UI:    http://${ApiHost}:${ApiPort}/"
        Write-Host "  - Debug Console:   http://${ApiHost}:${ApiPort}/test-ui"
    }
    else {
        Write-Host ""
        Write-Host "Continuum FastAPI backend is running on http://${ApiHost}:${ApiPort}"
        Write-Host "  - Debug Console:   http://${ApiHost}:${ApiPort}/test-ui"
        Write-Host "  - Tip: run 'cd ui; npm install; npm run build' to enable the full React UI."
    }

    Write-Host "Press Ctrl+C to stop."
    Wait-Process -Id $ApiProc.Id
}
finally {
    Write-Host "`nShutting down Continuum services..."
    foreach ($Proc in $Processes) {
        if ($Proc -and -not $Proc.HasExited) {
            Stop-Process -Id $Proc.Id -Force -ErrorAction SilentlyContinue
        }
    }
}
