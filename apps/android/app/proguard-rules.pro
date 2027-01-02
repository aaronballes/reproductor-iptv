# Solo se quita código de las librerías que no se usa. Lo nuestro se queda entero: la página lo llama por su
# nombre (IPTVNativo) y Android y Chromecast abren las clases por el suyo.
-keep class es.reproductor.iptv.** { *; }
# Con los nombres de verdad, los informes de fallos se entienden sin más archivos.
-dontobfuscate
