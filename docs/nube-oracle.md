# Tener la app en internet sin el ordenador encendido (Oracle Cloud gratis)

Con esta guía la app funciona en un servidor gratuito de Oracle, encendido siempre, y entras
desde cualquier sitio con una dirección `https://…` (sirve también para instalarla en el móvil).
Se tarda una tarde. No hace falta saber programar: solo copiar y pegar órdenes.

> **Antes de empezar:** comprueba que tu proveedor de IPTV no bloquea servidores en la nube.
> Desde [Google Cloud Shell](https://shell.cloud.google.com) pega (con tu URL entre comillas):
>
> ```bash
> curl -sL -o lista.m3u -w "lista: %{http_code} %{size_download} bytes\n" "TU_URL_DE_LA_LISTA"
> head -c 200 lista.m3u; echo
> curl -sL -o /dev/null --max-time 10 -w "canal: %{http_code} %{size_download} bytes en 10 s\n" "$(grep -m1 '^http' lista.m3u)"
> ```
>
> Vía libre si la lista empieza por `#EXTM3U` y el canal da `200` con más de 1 000 000 bytes.

## 1. Crear la cuenta de Oracle

1. Entra en <https://www.oracle.com/cloud/free/> y pulsa **Empezar gratis**.
2. Como **región de origen** elige **Spain Central (Madrid)**. No se puede cambiar después.
3. Te pedirá una tarjeta para comprobar que eres una persona. No cobra nada.
4. Recomendado: en **Facturación → Actualizar y gestionar pago**, pasa la cuenta a
   **Pago por uso** («Pay As You Go») y crea en **Facturación → Presupuestos** un aviso de 1 €.
   Así Oracle no te recupera el servidor por estar poco usado, y lo gratuito sigue sin costar nada.

## 2. Crear el servidor

1. Menú → **Compute → Instances → Create instance**.
2. **Image:** *Canonical Ubuntu 24.04*. **Shape:** *Ampere → VM.Standard.A1.Flex* con
   **2 OCPU y 12 GB** (es lo que entra gratis; con 1 OCPU y 6 GB también va sobrada).
3. En **Add SSH keys** pulsa **Save private key** y guarda el archivo.
4. **Create**. Si sale *Out of host capacity*, prueba otro *Availability domain* o inténtalo
   más tarde: es la pega de la versión gratuita.
5. Cuando esté en verde, apunta la **Public IP address**.

## 3. Abrir los puertos de la web (80 y 443)

1. En la página del servidor: **Subnet → Security Lists → Default Security List → Add Ingress Rules**.
2. *Source CIDR* `0.0.0.0/0`, *Destination port range* `80,443`. Guardar.
   (El 3000 **no** se abre: la app solo se ve a través de HTTPS.)

## 4. Conectarte desde Windows

Mueve la clave a `C:\Users\<tu usuario>\.ssh\oracle.key` y en **PowerShell**:

```powershell
icacls $HOME\.ssh\oracle.key /inheritance:r /grant:r "$($env:USERNAME):R"
ssh -i $HOME\.ssh\oracle.key ubuntu@IP_DEL_SERVIDOR
```

A partir de aquí, todo se escribe en esa ventana (ya estás dentro del servidor).

## 5. Preparar el servidor

```bash
sudo iptables -I INPUT -p tcp -m multiport --dports 80,443 -j ACCEPT
sudo netfilter-persistent save
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker ubuntu
sudo apt install -y caddy
exit
```

Vuelve a conectarte con el mismo `ssh` de antes (para que Docker funcione sin `sudo`).

Antes de seguir, comprueba que **desde este servidor** se ve un canal (cada nube tiene
direcciones distintas y un proveedor puede bloquear unas y otras no). Pega la orden de
«Antes de empezar» poniendo tu URL. Si el canal da `200` con más de 1 000 000 bytes, sigue;
si no, este plan no sirve con tu proveedor y no merece la pena continuar.

## 6. Una dirección con nombre (gratis)

1. Entra en <https://www.duckdns.org> con tu cuenta de Google.
2. Crea un subdominio, por ejemplo `miiptv`, y en *current ip* pon la IP del servidor.
   Tu dirección será `https://miiptv.duckdns.org`.

## 7. Bajar la app y configurarla

El repositorio es privado: crea un token de solo lectura en
<https://github.com/settings/personal-access-tokens/new> (*Only select repositories* →
`reproductor-iptv`, permiso *Contents: Read-only*).

```bash
git clone https://github.com/aaronballes/reproductor-iptv.git
cd reproductor-iptv
cp .env.example .env
openssl rand -hex 32     # copia el resultado para APP_SECRET
nano .env
```

Al clonar, de usuario pones `aaronballes` y de contraseña el token.
En `.env` rellena los datos de tu IPTV (o déjalos vacíos y ponlos luego desde la app con el
botón **Proveedor**), una **contraseña de administrador larga** (la app va a
estar en internet), `APP_SECRET` con lo que salió arriba y `TRUST_PROXY=1`.
Para guardar en nano: `Ctrl+O`, `Intro`, `Ctrl+X`.

## 8. Arrancar

```bash
docker compose up -d --build
echo 'miiptv.duckdns.org {
  reverse_proxy localhost:3000
}' | sudo tee /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

(Cambia `miiptv` por tu subdominio.) Abre `https://miiptv.duckdns.org` en el móvil o la tele y
entra con `admin`. Caddy consigue y renueva el certificado HTTPS solo.

## Mantenimiento

- **Actualizar la app:** `cd reproductor-iptv && git pull && docker compose up -d --build`
- **Ver si va bien:** `docker compose logs --tail 50`
- Se reinicia sola si el servidor se reinicia. Los usuarios se guardan en `reproductor-iptv/data`.
- Ojo con el **límite de conexiones** de tu proveedor: cada canal que se ve a la vez cuenta como
  una conexión, igual que antes.
- Ya no hace falta tener el ordenador encendido: puedes dejar de usar `iniciar.bat`.
