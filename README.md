# ReplicaPDF

> **Tu documento, exactamente como es.** Editor de PDF para web (PWA) y Android (APK) que sustituye letras y números **sin alterar fuentes, márgenes, negritas, cursivas, imágenes ni el resto del PDF**.

**Repositorio:** https://github.com/manuelbustosrey-png/replicapdf · **APK:** https://github.com/manuelbustosrey-png/replicapdf/releases/latest

## Qué hace

- **Edición quirúrgica de PDF**: seleccionas un texto en la página y escribes otro. El motor elimina solo los glifos afectados y vuelve a insertar el texto con la fuente embebida original, tamaño, color y posición.
- **Ajuste inteligente**: si el texto nuevo es más largo, puedes elegir reducir el tamaño, condensar horizontalmente o mantener el tamaño original (visiblemente resaltado si se sale del margen).
- **Réplica visual**: las imágenes y los vectores se conservan intactos (redacción sin `fill`). Se validó con un diff de pixmap a 150 dpi: **0 píxeles cambiados** fuera del área editada.
- **Cualquier archivo**: PDF, imágenes, texto, vídeo, audio, Word (vista previa), hojas y archivos comprimidos. Los no editables se almacenan y descargan sin cambios.
- **Versiones inmutables**: cada guardado crea una versión nueva; el original nunca se sobrescribe. Puedes ver, descargar y restaurar cualquier versión.
- **Herramientas de página**: rotar, extraer, eliminar y unir PDFs.
- **Actualizaciones**: la web se actualiza sola mediante service worker; el APK detecta nuevas releases de GitHub y ofrece descargar/instalar el nuevo APK.
- **Interfaz en español**, clara/oscura, adaptable a móvil.

## Arquitectura

```
replicapdf/
├── backend/              FastAPI + PyMuPDF + SQLite
│   ├── app/pdf_engine.py motor de fidelidad (spans, redacción, reinserción)
│   ├── app/main.py       API REST y estáticos de la PWA
│   ├── fonts/            fuentes DejaVu (fallback Unicode)
│   └── tests/            pruebas de API y fidelidad
├── web/                  React + TypeScript + Vite + PWA + Capacitor
│   ├── src/components/   visor de PDF, inspector, sidebar, diálogos
│   ├── public/           favicon e iconos PWA
│   └── android/          proyecto Android generado por Capacitor
├── .github/workflows/    compilación y publicación del APK
├── Dockerfile            contenedor único (backend + web compilada)
├── VERSION               versión única de la aplicación
└── scripts/make_icons.py generador de iconos
```

## Inicio rápido (local)

### 1. Backend

```powershell
cd D:\replicapdf\backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Comprueba: `http://127.0.0.1:8000/api/health`.

### 2. Web (desarrollo)

```powershell
cd D:\replicapdf\web
npm install
npm install-scripts approve esbuild   # solo si npm bloquea el script de esbuild
npm run dev
```

Abre `http://localhost:5173`. Vite redirige `/api` al backend.

### 3. Producción local (un solo servidor)

```powershell
cd D:\replicapdf\web
npm run build
cd D:\replicapdf\backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000
```

Abre `http://localhost:8000`: el propio FastAPI sirve la PWA.

### Pruebas del backend

```powershell
cd D:\replicapdf\backend
.\.venv\Scripts\python.exe -m pytest tests -q
```

## Docker

```powershell
cd D:\replicapdf
docker compose up -d --build
```

La app queda en `http://localhost:8000`. Los archivos y la base de datos se guardan en el volumen `replicapdf-data`.

Variables útiles (`.env` en la raíz):

| Variable | Default | Uso |
|---|---|---|
| `PORT` | `8000` | Puerto publicado |
| `MAX_UPLOAD_MB` | `250` | Tamaño máximo de subida |
| `GITHUB_REPO` | vacío | `owner/repo` para informar de actualizaciones del APK |
| `APK_URL` | vacío | URL directa al APK (alternativa a GitHub) |

## Instalar como PWA

En Chrome/Edge: **Menú → Guardar e instalar → Instalar aplicación**. También funciona desde `http://localhost` en escritorio. La PWA avisa cuando hay una versión nueva y se actualiza al pulsar **Actualizar**.

## Compilar el APK

No hace falta Android Studio ni Java en tu equipo: GitHub Actions compila el APK.

1. Crea un repositorio en GitHub y sube este directorio (incluye `web/android` y `.github/workflows/android.yml`).
2. En **Settings → Secrets and variables → Actions → Variables**, crea:
   - `API_URL`: URL pública del backend, por ejemplo `https://api.tudominio.com` (sin barra final).
> El workflow usa **Java 21** (requerido por Capacitor 7).

3. Publica una versión cambiando `VERSION` y haciendo tag:

```powershell
git add . && git commit -m "Release 1.0.4"
git tag v1.0.4
git push && git push --tags
```

El workflow `APK de Android`:

- sincroniza `VERSION` con `package.json`,
- compila la web con `VITE_API_BASE=<API_URL>` y `VITE_GITHUB_REPO=<owner/repo>`,
- ejecuta `cap sync android` y `gradlew assembleDebug`,
- sube `ReplicaPDF-<versión>.apk` como artefacto y, si es un tag, lo publica en GitHub Releases.

Dentro de la app, **Ajustes y actualizaciones → Buscar actualizaciones** consulta la última release; al abrir la app y cada 15 minutos se comprueba automáticamente. En Android se usa la versión declarada en `App.getInfo()` ( Capacitor ), que se sincroniza con `VERSION`.

> Si tu backend usa `http://`, la WebView de Android permite contenido mixto (`allowMixedContent: true`). Para producción recomendamos HTTPS.

### Configurar el servidor desde la app

En el APK (y también en la web) abre **Ajustes y actualizaciones → Servidor de ReplicaPDF**, escribe la URL del backend y pulsa **Conectar**. La app comprueba `/api/health` y guarda la URL en el dispositivo. Así puedes usar el mismo APK con un servidor local (`http://192.168.1.10:8000`) o con tu dominio público, sin recompilar.

Si no configuras nada, se usa la URL compilada en `VITE_API_BASE` (variable `API_URL` del repositorio).

## API (resumen)

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/api/health` | Estado y versión |
| `GET` | `/api/version` | Datos de actualización |
| `POST` | `/api/files` | Subir archivo (multipart) |
| `GET` | `/api/files` | Listar archivos |
| `GET` | `/api/files/{id}/content` | Contenido sin descarga |
| `GET` | `/api/files/{id}/download` | Descarga con nombre original |
| `GET` | `/api/files/{id}/versions` | Historial |
| `POST` | `/api/files/{id}/restore` | Restaurar como versión nueva |
| `GET` | `/api/pdf/{id}/info` | Páginas y tamaños |
| `GET` | `/api/pdf/{id}/page/{n}` | Spans editables de una página |
| `POST` | `/api/pdf/{id}/edit` | Aplicar ediciones → nueva versión |
| `POST` | `/api/pdf/{id}/pages` | Rotar / extraer / eliminar páginas |
| `POST` | `/api/pdf/merge` | Unir PDFs |
| `GET`/`PUT` | `/api/files/{id}/text` | Leer / guardar texto |
| `POST` | `/api/files/{id}/image` | Rotar / voltear imagen |

Documentación interactiva: `http://127.0.0.1:8000/api/docs`.

Formato de edición:

```json
{
  "edits": [
    {
      "page": 0,
      "ids": [12, 13],
      "expected_text": "Informe 2024",
      "text": "Informe 2025",
      "fit": "shrink",
      "align": "left"
    }
  ]
}
```

`ids` son los identificadores de caracteres devueltos por `/api/pdf/{id}/page/{n}`; `expected_text` evita editar un texto que cambió desde que se mostró.

## Fidelidad y límites

- Se conservan imágenes, vectores, fondo, metadatos y tamaño de página; solo se redactan los caracteres seleccionados.
- La fuente original se extrae del PDF y se reutiliza. Si no está embebida o no cubre los caracteres nuevos, se usa un fallback DejaVu.
- El texto con rotación se muestra y selecciona, pero no se edita en esta versión.
- Los PDF escaneados no tienen texto: se avisa en la interfaz; puedes rotar, dividir y unir páginas. Para editar su contenido haría falta OCR (no incluido).
- Word, Excel y PowerPoint se almacenan y descargan sin cambios; Word tiene vista previa de solo lectura.

## Cambiar la versión

Edita `VERSION` (un solo número, p. ej. `1.1.0`). El backend lo lee automáticamente y el workflow de Android lo aplica a `package.json` y al APK. Para regenerar iconos tras cambiar el diseño:

```powershell
.\backend\.venv\Scripts\python.exe scripts\make_icons.py
```
