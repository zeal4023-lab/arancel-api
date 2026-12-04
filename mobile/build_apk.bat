@echo off
cd C:\Users\ASUS\arancel-clasificador\mobile
set EAS_NO_VCS=1
set EAS_NO_TELEMETRY=1
echo Iniciando build de APK...
echo.
npx eas-cli@latest build --platform android --profile preview --non-interactive 2>&1 > build.log
echo.
echo Build finalizado. Revisando log...
type build.log | findstr "status:" 
echo.
echo Ultima linea del log:
type build.log | find /v "[:" 