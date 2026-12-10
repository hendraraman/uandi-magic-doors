@echo off
rem Share Magic Doors from THIS laptop with a temporary public link (Cloudflare quick tunnel, free, no account).
rem Needs: cloudflared.exe (https://github.com/cloudflare/cloudflared/releases) in C:\Hendra\tools or on PATH.
rem Stop sharing: close this window. The link changes every time you start it.
setlocal
set PORT=5178
set UANDI_PUBLIC=1
set UANDI_DATA=C:\Hendra\magicdoors-public-data
set /a PIN=10000000 + %RANDOM% * 1000 + %RANDOM% %% 1000
set UANDI_ADMIN_PIN=%PIN%
echo Teacher PIN for the public site: %PIN%
cd /d "%~dp0.."
start "Magic Doors server" /min node server\index.js
echo Waiting for the app to get ready (about a minute)...
:wait
timeout /t 3 >nul
curl -s http://127.0.0.1:%PORT%/api/status | findstr /c:"\"ready\":true" >nul || goto wait
echo Ready. Starting the public link - look for the https://....trycloudflare.com address below:
if exist C:\Hendra\tools\cloudflared.exe (C:\Hendra\tools\cloudflared.exe tunnel --url http://127.0.0.1:%PORT%) else (cloudflared tunnel --url http://127.0.0.1:%PORT%)
