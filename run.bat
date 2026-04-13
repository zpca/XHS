@echo off
chcp 65001 >nul
echo =====================================
echo   小红书爬虫 WebSocket 服务器
echo =====================================
echo.

python ws_server.py

pause
