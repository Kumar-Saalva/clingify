@echo off
title Clingify server - keep this window open
cd /d "%~dp0"
echo Clingify server. Open http://localhost:5173 in Chrome or Edge.
echo Keep this window open (minimise it). Closing it stops Clingify.
echo While it is open, the PC will not go to sleep (the screen may still turn off).
echo Log: %~dp0clingify-server.log
echo.

rem Keep the PC awake for as long as this window is open.
start "" /b powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0scripts\keep-awake.ps1"

:loop
echo [%date% %time%] starting npm run dev>> clingify-server.log
call npm run dev 2>&1 | powershell -NoProfile -Command "$input | ForEach-Object { $_; Add-Content -Path 'clingify-server.log' -Value $_ -Encoding utf8 }"
echo [%date% %time%] server stopped, restarting in 3 seconds...>> clingify-server.log
echo Server stopped - restarting in 3 seconds...
timeout /t 3 /nobreak >nul
goto loop
