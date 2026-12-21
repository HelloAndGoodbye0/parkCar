@echo off
setlocal
cd /d "%~dp0"
node --experimental-strip-types backend\tools\dev.ts %1
if errorlevel 1 (
    echo See .local-dev\dev.log for details.
    pause
    exit /b 1
)
exit /b 0
