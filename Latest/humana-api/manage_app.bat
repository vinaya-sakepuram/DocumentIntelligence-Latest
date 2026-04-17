@echo off
echo Humana API Management Script
echo ============================

:menu
echo.
echo 1. Start Application (Port 8009)
echo 2. Stop Application (Kill processes on Port 8009)
echo 3. Check Port Status
echo 4. Exit
echo.
set /p choice="Enter your choice (1-4): "

if "%choice%"=="1" goto start_app
if "%choice%"=="2" goto stop_app
if "%choice%"=="3" goto check_port
if "%choice%"=="4" goto exit
echo Invalid choice. Please try again.
goto menu

:start_app
echo Starting Humana API on port 8009...
uvicorn main:app --port 8009
goto menu

:stop_app
echo Checking for processes using port 8009...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr :8009') do (
    echo Killing process %%a
    taskkill /PID %%a /F
)
echo Done.
goto menu

:check_port
echo Checking port 8009 status...
netstat -ano | findstr :8009
if errorlevel 1 (
    echo Port 8009 is available
) else (
    echo Port 8009 is in use
)
goto menu

:exit
echo Goodbye!
pause