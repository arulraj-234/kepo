# Kepo v2 - Local Development Startup Script
param (
    [switch]$WithLocalSaavn,
    [switch]$ValidateOnly
)

Write-Host ""
Write-Host "==============================" -ForegroundColor Cyan
Write-Host "   KEPO v2 - Starting Up...   " -ForegroundColor Cyan
Write-Host "==============================" -ForegroundColor Cyan
Write-Host ""

$API_DIR = "$PSScriptRoot\v2\api"
$WEB_DIR = "$PSScriptRoot\v2\web"
$SAAVN_DIR = "$PSScriptRoot\jiosaavn-api"
$VENV_PYTHON = "$API_DIR\venv\Scripts\python.exe"

if (-not (Test-Path $VENV_PYTHON)) {
    Write-Host "Creating Python virtual environment in v2\api\venv ..." -ForegroundColor Yellow
    Push-Location $API_DIR
    & python -m venv venv
    if ($LASTEXITCODE -ne 0) {
        Write-Host "ERROR: Failed to create virtual environment." -ForegroundColor Red
        Pop-Location
        exit 1
    }
    & $VENV_PYTHON -m pip install -r requirements.txt
    if ($LASTEXITCODE -ne 0) {
        Write-Host "ERROR: Failed to install API dependencies." -ForegroundColor Red
        Pop-Location
        exit 1
    }
    Pop-Location
}

if (-not (Test-Path "$WEB_DIR\node_modules")) {
    Write-Host "Installing web dependencies in v2\web ..." -ForegroundColor Yellow
    Push-Location $WEB_DIR
    npm install
    Pop-Location
}

if ($ValidateOnly) {
    Push-Location $API_DIR
    $env:PYTHONPATH = "."
    & $VENV_PYTHON -m compileall -q app tests
    & $VENV_PYTHON -c "import app.main; print('API IMPORT OK')"
    Pop-Location
    Write-Host "Validation complete." -ForegroundColor Green
    exit 0
}

Write-Host "[1/2] Starting FastAPI backend on http://localhost:8000 ..." -ForegroundColor Yellow
$api = Start-Process powershell -ArgumentList "-ExecutionPolicy", "Bypass", "-NoExit", "-Command", "cd '$API_DIR'; & '$VENV_PYTHON' -m uvicorn app.main:app --reload --port 8000" -PassThru
Write-Host "  API started (PID: $($api.Id))." -ForegroundColor Green

if ($WithLocalSaavn) {
    Write-Host "[+] Starting local JioSaavn API on http://localhost:3001 ..." -ForegroundColor Yellow
    $saavn = Start-Process powershell -ArgumentList "-ExecutionPolicy", "Bypass", "-NoExit", "-Command", "cd '$SAAVN_DIR'; node serve.mjs" -PassThru
    Write-Host "  JioSaavn API started (PID: $($saavn.Id))." -ForegroundColor Green
}

Write-Host "[2/2] Starting Vite web app on http://localhost:5173 ..." -ForegroundColor Yellow
$web = Start-Process powershell -ArgumentList "-ExecutionPolicy", "Bypass", "-NoExit", "-Command", "cd '$WEB_DIR'; npm run dev" -PassThru
Write-Host "  Web started (PID: $($web.Id))." -ForegroundColor Green

$ADB = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
if (Test-Path $ADB) {
    $devices = & $ADB devices | Select-String "device$"
    if ($devices) {
        Write-Host "[+] Mapping emulator ports..." -ForegroundColor Yellow
        & $ADB reverse tcp:8000 tcp:8000
        if ($WithLocalSaavn) { & $ADB reverse tcp:3001 tcp:3001 }
    }
}

Write-Host ""
Write-Host "==============================" -ForegroundColor Cyan
Write-Host "   KEPO v2 is running!        " -ForegroundColor Cyan
Write-Host "==============================" -ForegroundColor Cyan
Write-Host "  API:      http://localhost:8000" -ForegroundColor White
Write-Host "  Web:      http://localhost:5173" -ForegroundColor White
Write-Host "  Admin:    http://localhost:5173/admin" -ForegroundColor White
if ($WithLocalSaavn) {
    Write-Host "  JioSaavn: http://localhost:3001" -ForegroundColor White
}
Write-Host ""
