@echo off
rem Restarts the converter in browser mode: stops the server already on the port, then starts a new one.
rem Usage: restart.cmd [port]   (default 8770; open http://localhost:PORT/)
setlocal
set "PORT=%~1"
if "%PORT%"=="" set "PORT=8770"
cd /d "%~dp0"

rem Only a Python process is stopped, so the script never kills an unrelated program that holds the port.
for /f "tokens=5" %%P in ('netstat -ano ^| findstr /l /c:"127.0.0.1:%PORT% " ^| findstr LISTENING') do (
  tasklist /fi "PID eq %%P" /fi "IMAGENAME eq python.exe" | findstr /c:" %%P " >nul && (
    echo Stopping the old server, PID %%P
    taskkill /pid %%P /f >nul
  ) || (
    echo Port %PORT% is taken by another program, PID %%P. Pick another port: restart.cmd 8771
    exit /b 1
  )
)

echo Starting the converter: http://localhost:%PORT%/
.venv\Scripts\python -m kalimba_flow.desktop --serve --port %PORT%
