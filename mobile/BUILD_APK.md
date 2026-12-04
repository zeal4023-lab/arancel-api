# Generar el APK con EAS Build (nube)

Esta guía produce un **APK instalable** sin instalar JDK, Android SDK ni Gradle
en tu PC: Expo compila en sus servidores y te da un enlace de descarga.

- Tiempo típico: **10–25 min** (incluye cola del plan gratuito).
- Coste: el plan gratuito de Expo incluye builds limitados al mes; para esta
  prueba alcanza.
- Requisitos: cuenta gratuita en <https://expo.dev/signup>, Node (ya instalado)
  y el backend accesible desde el teléfono.

---

## 0. Antes de compilar: la URL del backend

El APK lleva la URL **incrustada** en el bundle. Debe ser la IP LAN de tu PC,
nunca `localhost` (el teléfono es otro dispositivo).

```powershell
ipconfig | Select-String "IPv4"
```

Si tu IP no es `192.168.1.6`, actualízala en **dos** sitios:

1. `mobile/eas.json` → `build.preview.env.EXPO_PUBLIC_API_URL`
2. `mobile/app.json` → `expo.extra.apiUrl` (solo informativo)

### Arrancar el backend para que el teléfono lo alcance

```powershell
cd C:\Users\ASUS\arancel-clasificador\backend
$env:OPENAI_API_KEY = "sk-..."          # sin clave: resultados simulados MockLLM
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

`--host 0.0.0.0` es obligatorio: con el valor por defecto (`127.0.0.1`) el
teléfono no puede conectarse.

Comprueba desde el navegador **del teléfono** (misma Wi-Fi):

```
http://192.168.1.6:8000/healthz
```

Si no carga, permite Python en el Firewall de Windows (Red privada):

```powershell
New-NetFirewallRule -DisplayName "Arancel API 8000" -Direction Inbound `
  -Protocol TCP -LocalPort 8000 -Action Allow -Profile Private
```

> Si el comando anterior falla por permisos, acepta el aviso de Windows la
> primera vez que arranques `uvicorn`.

---

## 1. Entrar en Expo (una sola vez)

```powershell
cd C:\Users\ASUS\arancel-clasificador\mobile
npx.cmd eas-cli@latest login
```

Se abre el navegador (o pide usuario/contraseña en la terminal). Crea la cuenta
gratis en <https://expo.dev/signup> si aún no tienes.

## 2. Vincular el proyecto (una sola vez)

```powershell
npx.cmd eas-cli@latest init
```

Responde **sí** cuando pregunte si quieres crear el proyecto `arancel-peru`.
Esto añade `extra.eas.projectId` a `app.json`; es normal que el archivo cambie.

## 3. Compilar el APK

```powershell
npx.cmd eas-cli@latest build --platform android --profile preview
```

- La primera vez preguntará por una **keystore de Android**: acepta
  *"Generate a new Android Keystore"* y deja que Expo la gestione. No necesitas
  crear ninguna clave a mano.
- Al terminar, la terminal muestra un enlace `https://expo.dev/...` y un QR.

## 4. Instalar en el teléfono

1. Abre el enlace del build (o escanea el QR) y pulsa **Download APK**.
2. En Android, al abrir el archivo permite *"Instalar apps desconocidas"* para
   Chrome/Archivos.
3. Abre **Clasificador Arancelario** y concede el permiso de cámara.

También puedes descargarlo desde la web: **expo.dev → tu proyecto → Builds →
Preview → Install**.

---

## Variante: backend en la nube (PC apagado)

Por defecto este perfil apunta a tu PC (`http://192.168.1.6:8000`). Si
desplegaste el backend en Render siguiendo
[`../docs/DESPLIEGUE_NUBE.md`](../docs/DESPLIEGUE_NUBE.md), cambia la URL en
`eas.json` por la HTTPS pública (`https://arancel-api-q3o9.onrender.com`) antes de
compilar. El APK resultante funcionará con el PC apagado y con datos móviles.

## Comprobación rápida antes de compilar

```powershell
cd C:\Users\ASUS\arancel-clasificador\mobile
npx.cmd tsc --noEmit                              # 0 errores de tipos
npx.cmd expo export --platform android --output-dir dist-check
Remove-Item -Recurse -Force dist-check            # valida el bundle JS
npx.cmd expo-doctor@latest                        # 18/18 checks
```

Si el bundle se genera aquí, EAS casi con seguridad compilará el APK: el paso
frágil (Metro + módulos nativos) ya está validado.

---

## Advertencia importante sobre los resultados

El APK **instala y funciona sin backend**, pero las llamadas a la API fallarán
con *"Network request failed"* si el servidor no está encendido.

Y si el backend arranca **sin** `OPENAI_API_KEY`, responde con `MockLLM`:
descripciones y clasificaciones **simuladas**, útiles para probar la interfaz,
no para clasificar de verdad. La respuesta incluye la marca de mock en
`trazabilidad`.

---

## Problemas frecuentes

| Síntoma en el teléfono | Causa | Solución |
|---|---|---|
| `Network request failed` | Backend apagado, IP incorrecta o firewall | Arranca `uvicorn --host 0.0.0.0`, revisa IP y regla de firewall |
| `CLEARTEXT communication not permitted` | Falta el permiso HTTP | Ya está en `app.json` (`expo-build-properties` → `usesCleartextTraffic`); si editaste el archivo, recompila |
| Funciona en Wi-Fi y no en datos móviles | El backend es local | Usa un túnel (`cloudflared tunnel --url http://localhost:8000`) y pon esa URL HTTPS en `eas.json` |
| `git is not installed` / EAS pide repositorio | EAS archiva el proyecto con git | `winget install --id Git.Git -e`, luego `git init`, `git add .`, `git commit -m "init"`. Alternativa sin instalar git: `$env:EAS_NO_VCS="1"` antes de `eas build` |
| El build falla en la nube | Dependencias desalineadas | Revisa el log en expo.dev y ejecuta `npx.cmd expo install --fix` |

## Recompilar tras cambios

Cualquier cambio en `EXPO_PUBLIC_API_URL`, `app.json` o el código requiere un
build nuevo (el APK es estático). Para cambios solo de JS durante el
desarrollo, usa `npx.cmd expo start` y Expo Go en lugar de recompilar:

```powershell
cd C:\Users\ASUS\arancel-clasificador\mobile
npx.cmd expo start
```

`expo-camera` funciona en **Expo Go**: puedes probar cámara, recorte, reintento
y pantallas sin instalar ningún APK.
