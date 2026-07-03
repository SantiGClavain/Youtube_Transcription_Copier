# YouTube Transcription Copier

Extensión para Brave/Chromium que copia al portapapeles la transcripción del vídeo de YouTube abierto en la pestaña activa.

## Instalar En Brave Desde La Carpeta Del Proyecto

1. Abre `brave://extensions`.
2. Activa `Developer mode`.
3. Pulsa `Load unpacked`.
4. Selecciona la carpeta raíz de la extensión, donde está `manifest.json`.

## Instalar En Brave Desde El ZIP

1. Descarga `Youtube_Transcription_Copier.zip`.
2. Descomprime el ZIP.
3. Entra en la carpeta descomprimida.
4. Si aparece una carpeta llamada `Youtube_Transcription_Copier`, entra en ella.
5. Comprueba que dentro están `manifest.json`, `popup.html`, `popup.js` y la carpeta `icons`.
6. Abre `brave://extensions`.
7. Activa `Developer mode`.
8. Pulsa `Load unpacked`.
9. Selecciona esa carpeta raíz de la extensión, la que contiene `manifest.json`.

Importante: Brave no carga directamente el archivo `.zip` con `Load unpacked`. Primero hay que descomprimirlo y seleccionar la carpeta que contiene `manifest.json`.

## Uso

1. Abre un vídeo de YouTube.
2. Abre la extensión desde el icono del navegador.
3. Elige una opción:
   - `Copiar sin tiempos`
   - `Copiar con timestamps`
4. Opcionalmente, marca o desmarca:
   - `Incluir título`
   - `Incluir enlace`

Por defecto, la extensión incluye tanto el título como el enlace en el texto copiado.
