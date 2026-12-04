@echo off
cd C:\Users\ASUS\arancel-clasificador\mobile
set EAS_NO_VCS=1
set EAS_NO_TELEMETRY=1
echo Iniciando build...
npx eas-cli@latest build --platform android --profile preview --non-interactive 2>&1 > build.log
echo.
echo Build terminado. Ultimas líneas:
type build.log | find "status"