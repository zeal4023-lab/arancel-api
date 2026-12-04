@echo off
cd C:\Users\ASUS\arancel-clasificador\mobile
set EAS_NO_VCS=1
set EAS_NO_TELEMETRY=1
echo Starting EAS build...
echo.
timeout /t 2 /nobreak > nul
npx eas-cli@latest build --platform android --profile preview --non-interactive > build.log 2>&1
echo.
echo Build completed. Checking status...
type build.log