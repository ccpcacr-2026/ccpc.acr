@echo off
title CCPC AI worker
cd /d "%~dp0\..\.."
node tools\ai-worker\worker.mjs
pause
