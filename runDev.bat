@echo off
setlocal EnableExtensions
cd /d "%~dp0"
set "ROOT=%CD%"
set "LOGS=%CD%\.local-dev"
set "VITE=%CD%\frontend\node_modules\vite\bin\vite.js"
set "PS=powershell.exe -NoProfile -NonInteractive -Command"
set "SCAN=$apps=Get-CimInstance Win32_Process -Filter 'Name=''java.exe'' OR Name=''node.exe''' ; $api=$apps.Where({$_.CommandLine -and $_.CommandLine.Contains('-Dparkcar.local='+[char]34+$env:ROOT+[char]34+' -')}); $ui=$apps.Where({$_.CommandLine -and $_.CommandLine.Contains($env:VITE)});"
if /i "%~1"=="stop" goto stop
if /i "%~1"=="restart" (
    call "%~f0" stop || goto fail
)
if not exist "%LOGS%" mkdir "%LOGS%"

echo [1/3] Starting MySQL on localhost:3306 ...
docker info >nul 2>&1
if errorlevel 1 (
    %PS% "Start-Process -FilePath ($env:ProgramFiles+'\Docker\Docker\Docker Desktop.exe') -WindowStyle Hidden" || goto fail
    %PS% "1..60 | ForEach-Object { docker info *> $null; if ($LASTEXITCODE -eq 0) {exit 0}; Start-Sleep 2 }; exit 1" || goto fail
)
docker container inspect parkcar-mysql >nul 2>&1
if errorlevel 1 (
    docker compose up -d mysql || goto fail
) else (
    docker start parkcar-mysql || goto fail
)
%PS% "1..60 | ForEach-Object { docker exec parkcar-mysql sh -c 'MYSQL_PWD=$MYSQL_ROOT_PASSWORD mysql -h127.0.0.1 -uroot park_car -e SELECT\ 1' *> $null; if ($LASTEXITCODE -eq 0) {exit 0}; Start-Sleep 1 }; exit 1" || goto fail
docker exec parkcar-mysql sh -c "MYSQL_PWD=$MYSQL_ROOT_PASSWORD mysql -uroot park_car -e 'SELECT active_plate FROM parking_record LIMIT 0'" >nul 2>&1
if errorlevel 1 echo WARNING: Existing database lacks integrity migration. See sql\migrations.

set "PORT="
for /f %%P in ('powershell.exe -NoProfile -Command "%SCAN% if ($api.Count) {if ($api[0].CommandLine.Contains('--server.port=8081')) {8081} else {8080}} elseif (8080 -in [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port) {8081} else {8080}"') do set "PORT=%%P"
if not defined PORT goto fail
set "PARKCAR_API_TARGET=http://127.0.0.1:%PORT%"
echo [2/3] Starting Spring Boot on %PORT%, debugger on 127.0.0.1:5005 ...
%PS% "%SCAN% if ($api.Count) {exit 0}; exit 1"
if not errorlevel 1 goto proxy
%PS% "$ports=[Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port; if (%PORT% -in $ports -or 5005 -in $ports) {throw 'Port %PORT% or 5005 already in use'}" || goto fail
call "backend\.tools\apache-maven-3.9.6\bin\mvn.cmd" -q -f backend\pom.xml package -DskipTests
if errorlevel 1 goto fail
%PS% "$jdk=(java -XshowSettings:properties -version 2>&1 | Select-String 'java.home = ' | Select-Object -First 1).ToString().Split('=',2)[1].Trim(); $ErrorActionPreference='Stop'; $jar=(Get-ChildItem backend\target\parkcar-backend-*.jar | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName; $q=[char]34; $opts='-Dparkcar.local='+$q+$env:ROOT+$q+' -agentlib:jdwp=transport=dt_socket,server=y,suspend=n,address=127.0.0.1:5005 -jar '+$q+$jar+$q+' --server.address=127.0.0.1 --server.port=%PORT%'; Start-Process ($jdk+'\bin\java.exe') -ArgumentList $opts -WindowStyle Hidden -RedirectStandardOutput ($env:LOGS+'\api.log') -RedirectStandardError ($env:LOGS+'\api-error.log')" || goto fail

:proxy
call :wait %PARKCAR_API_TARGET%/api/areas || goto fail
echo [3/3] Starting Vite ...
%PS% "%SCAN% if ($ui.Count) {exit 0}; exit 1"
if not errorlevel 1 goto ready
if not exist "%VITE%" (
    call npm.cmd --prefix frontend ci || goto fail
)
%PS% "$ErrorActionPreference='Stop'; if (5173 -in [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port) {throw 'Port 5173 already in use'}; Start-Process node.exe -WorkingDirectory ($env:ROOT+'\frontend') -ArgumentList ([string][char]34+$env:VITE+[char]34+' --strictPort') -WindowStyle Hidden -RedirectStandardOutput ($env:LOGS+'\vite.log') -RedirectStandardError ($env:LOGS+'\vite-error.log')" || goto fail
:ready
call :wait http://localhost:5173/api/areas || goto fail
echo Ready: http://localhost:5173/
echo Stop with runDev.bat stop
exit /b 0

:wait
node -e "const check=async()=>{for(let i=0;i<45;i++){try{const r=await fetch('%~1',{signal:AbortSignal.timeout(2000)});if(r.status===401||r.ok)return}catch{} await new Promise(done=>setTimeout(done,1000))}process.exitCode=1};check()"
exit /b %errorlevel%

:stop
%PS% "%SCAN% foreach($p in @($api)+@($ui)){if ($p) {Stop-Process -Id $p.ProcessId -ErrorAction Stop}}" || goto fail
echo Frontend and backend stopped. MySQL is kept running.
exit /b 0

:fail
echo Could not complete runDev. Check Docker Desktop and logs under .local-dev.
pause
exit /b 1
