# Stop local Kepo v2 dev servers (only processes matching Kepo ports)
Write-Host "`nStopping Kepo v2 servers..." -ForegroundColor Cyan

$ports = @(8000, 5173, 3001)
$stopped = 0
foreach ($port in $ports) {
    $conns = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
    foreach ($conn in $conns) {
        $proc = Get-Process -Id $conn.OwningProcess -ErrorAction SilentlyContinue
        if ($proc) {
            Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
            Write-Host "  Stopped $($proc.ProcessName) (PID $($proc.Id)) on port $port" -ForegroundColor Green
            $stopped++
        }
    }
}

if ($stopped -eq 0) {
    Write-Host "  No Kepo dev servers found on ports 8000, 5173, or 3001." -ForegroundColor Gray
}
Write-Host "`nDone.`n" -ForegroundColor Green
