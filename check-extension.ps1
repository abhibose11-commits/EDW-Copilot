# PowerShell script to check VS Code extension logs
Write-Host "=== EDW Copilot Extension Debug ===" -ForegroundColor Cyan
Write-Host ""

# 1. Check if extension is installed
Write-Host "1. Extension Installation:" -ForegroundColor Yellow
$extensions = & code --list-extensions --show-versions
$edwExt = $extensions | Where-Object { $_ -like "*edw-copilot*" }
if ($edwExt) {
    Write-Host "   [OK] $edwExt" -ForegroundColor Green
} else {
    Write-Host "   [FAIL] Extension not installed!" -ForegroundColor Red
    exit 1
}

# 2. Find VS Code logs
Write-Host "`n2. Checking VS Code Logs:" -ForegroundColor Yellow
$logsPath = "$env:APPDATA\Code\logs"
if (Test-Path $logsPath) {
    Write-Host "   Logs directory: $logsPath" -ForegroundColor Green

    # Find most recent log directory
    $recentLog = Get-ChildItem $logsPath | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($recentLog) {
        Write-Host "   Most recent session: $($recentLog.Name)" -ForegroundColor Green

        # Look for extension host log
        $exthostLog = Get-ChildItem "$($recentLog.FullName)\exthost*\output.log" -ErrorAction SilentlyContinue
        if ($exthostLog) {
            Write-Host "   Extension host log: $($exthostLog.FullName)" -ForegroundColor Green
            Write-Host ""
            Write-Host "   Searching for EDW Copilot entries..." -ForegroundColor Cyan

            # Search for EDW Copilot related log entries
            $content = Get-Content $exthostLog.FullName -Tail 200
            $edwLines = $content | Select-String -Pattern "EDW|edw-copilot|edwCopilot" -Context 2

            if ($edwLines) {
                Write-Host "   Found EDW Copilot log entries:" -ForegroundColor Green
                $edwLines | ForEach-Object { Write-Host "   $_" }
            } else {
                Write-Host "   [WARNING] No EDW Copilot entries found in recent logs!" -ForegroundColor Yellow
                Write-Host "   This might mean the extension isn't activating." -ForegroundColor Yellow
            }
        } else {
            Write-Host "   [WARNING] Extension host log not found" -ForegroundColor Yellow
        }
    }
} else {
    Write-Host "   [WARNING] VS Code logs directory not found" -ForegroundColor Yellow
}

# 3. Check if VS Code is running
Write-Host "`n3. VS Code Process:" -ForegroundColor Yellow
$codeProcesses = Get-Process -Name "Code" -ErrorAction SilentlyContinue
if ($codeProcesses) {
    Write-Host "   [OK] VS Code is running ($($codeProcesses.Count) process(es))" -ForegroundColor Green
} else {
    Write-Host "   [INFO] VS Code is not currently running" -ForegroundColor Cyan
}

Write-Host "`n=== Manual Testing Steps ===" -ForegroundColor Cyan
Write-Host "1. In VS Code, press Ctrl+Shift+P" -ForegroundColor White
Write-Host "2. Type: 'Developer: Show Running Extensions'" -ForegroundColor White
Write-Host "3. Look for 'edw-copilot' in the list" -ForegroundColor White
Write-Host "4. If you see it, check if it shows any errors" -ForegroundColor White
Write-Host ""
Write-Host "To test the command:" -ForegroundColor Cyan
Write-Host "1. Open test-queries.sql" -ForegroundColor White
Write-Host "2. Press Ctrl+Shift+A" -ForegroundColor White
Write-Host "3. You should see: 'EDW Copilot: Found X characters of SQL'" -ForegroundColor White
Write-Host ""
Write-Host "To see activation message:" -ForegroundColor Cyan
Write-Host "1. Close VS Code completely" -ForegroundColor White
Write-Host "2. Reopen VS Code" -ForegroundColor White
Write-Host "3. You should see: 'EDW Copilot is ready! (Ultra Minimal Mode)'" -ForegroundColor White
Write-Host ""
Write-Host "To see console output:" -ForegroundColor Cyan
Write-Host "1. In VS Code: Help > Toggle Developer Tools" -ForegroundColor White
Write-Host "2. Go to Console tab" -ForegroundColor White
Write-Host "3. Look for 'EDW Copilot (Ultra Minimal) is activating...'" -ForegroundColor White
