@echo off
chcp 65001 >nul
title L'imposteur - mise a jour du site
cd /d "%~dp0"
where git >nul 2>nul
if errorlevel 1 (
  echo Git n'est pas installe. Installe-le depuis https://git-scm.com/download/win puis relance ce fichier.
  goto fin_erreur
)
set "PYTHONUTF8=1"
set "PY="
py -3 -c "" >nul 2>nul && set "PY=py -3"
if not defined PY python -c "" >nul 2>nul && set "PY=python"
if not defined PY (
  echo Python est introuvable : installe-le depuis https://www.python.org/downloads/ puis relance ce fichier.
  goto fin_erreur
)
echo Lecture de la base dans Obsidian...
%PY% outils\generer.py || goto erreur
if not exist ".git" (
  git init -q -b main || goto erreur
  git remote add origin https://github.com/HugoMagrit/imposteur.git || goto erreur
)
git config user.name "HugoMagrit"
git config user.email "HugoMagrit@users.noreply.github.com"
git add -A || goto erreur
git diff --cached --quiet || git commit -q -m "Mise a jour du jeu" || goto erreur
echo.
echo Envoi vers GitHub (si une fenetre s'ouvre, connecte-toi avec ton compte HugoMagrit)...
git push -u origin main || goto erreur
echo.
echo C'est envoye. Le site se met a jour en une ou deux minutes :
echo https://hugomagrit.github.io/imposteur/
pause
exit /b 0
:erreur
echo.
echo Quelque chose a echoue : copie le message ci-dessus a Claude.
:fin_erreur
pause
exit /b 1
