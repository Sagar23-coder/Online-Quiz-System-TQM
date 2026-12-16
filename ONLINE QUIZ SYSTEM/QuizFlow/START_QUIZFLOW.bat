@echo off
setlocal
cd /d "%~dp0"
title QuizFlow 3D Web Edition - Blue and Teal
echo.
echo  Starting QuizFlow 3D WEB UI ...
echo  This opens your browser, NOT the old desktop application.
echo.
python launch_quizflow_3d_web.py
if errorlevel 1 (
  echo.
  echo  Failed to start. First install backend dependencies:
  echo  python -m pip install -r backend\requirements.txt
  pause
)
endlocal
