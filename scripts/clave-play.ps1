# Crea en Windows la clave con la que se suben las versiones a Google Play y la deja lista para pegar en los
# secretos de GitHub (docs/google-play.md, paso 3). Todo pasa en este ordenador: no manda nada a ningún sitio,
# no escribe la contraseña en ningún archivo y, si la clave ya existe, no la cambia: solo la comprueba y la copia.
# Funciona con el PowerShell que trae Windows (5.1). -Clave y -SinPreguntas son solo para probarlo.
param(
    [string]$Carpeta = (Join-Path $HOME 'teleteca-clave'),
    [Security.SecureString]$Clave,
    [switch]$SinPreguntas
)
$ErrorActionPreference = 'Stop'

function Parar([string]$Mensaje) {
    Write-Host ''
    Write-Host "NO SE HA PODIDO: $Mensaje" -ForegroundColor Red
    exit 1
}

function Texto([Security.SecureString]$Oculta) {
    (New-Object Net.NetworkCredential('', $Oculta)).Password
}

function Buscar-Keytool {
    $orden = Get-Command keytool -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($orden) { return $orden.Source }
    # Recién instalado, esta ventana de PowerShell todavía no lo encuentra por su nombre.
    $sitios = @()
    if ($env:JAVA_HOME) { $sitios += Join-Path $env:JAVA_HOME 'bin\keytool.exe' }
    foreach ($base in @($env:ProgramFiles, $env:LOCALAPPDATA)) {
        if (-not $base) { continue }
        $sitios += Join-Path $base 'Eclipse Adoptium\*\bin\keytool.exe'
        $sitios += Join-Path $base 'Programs\Eclipse Adoptium\*\bin\keytool.exe'
        $sitios += Join-Path $base 'Java\*\bin\keytool.exe'
        $sitios += Join-Path $base 'Android\Android Studio\jbr\bin\keytool.exe'
    }
    Get-Item $sitios -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
}

# La contraseña va en una variable de este proceso (-storepass:env), no en la orden, para que no se vea.
function Usar-Keytool([string[]]$Opciones) {
    $antes = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'   # keytool escribe sus avisos como si fueran errores.
    # Se trabaja dentro de la carpeta: Java falla con algunas letras en la ruta (el nombre de usuario, por ejemplo).
    Push-Location -LiteralPath $script:Carpeta
    try { $salida = & $script:keytool @Opciones 2>&1 | Out-String } finally { Pop-Location; $ErrorActionPreference = $antes }
    [pscustomobject]@{ Bien = ($LASTEXITCODE -eq 0); Salida = $salida }
}

$keytool = Buscar-Keytool
if (-not $keytool) {
    Parar 'Falta Java. Escribe:  winget install EclipseAdoptium.Temurin.21.JRE  y, cuando acabe, repite este paso.'
}

$archivo = Join-Path $Carpeta 'play.jks'
$existe = Test-Path -LiteralPath $archivo
if ($existe) {
    Write-Host "Ya tienes una clave en $archivo. No se va a cambiar: se comprueba y se copia."
} else {
    Write-Host "Se va a crear tu clave en $archivo"
    Write-Host 'Inventa una contraseña de 8 caracteres o más, con letras SIN ñ ni acentos y números.'
    Write-Host 'Al escribirla solo se ven asteriscos.'
}

if (-not $Clave) {
    $Clave = Read-Host 'Contraseña' -AsSecureString
    if (-not $existe) {
        $otra = Read-Host 'Repítela' -AsSecureString
        if ((Texto $Clave) -cne (Texto $otra)) { Parar 'Las dos contraseñas no son iguales. No se ha creado nada: repite este paso.' }
    }
}
$texto = Texto $Clave
if (-not $existe) {
    if ($texto.Length -lt 8) { Parar 'La contraseña es demasiado corta: tiene que llevar 8 caracteres o más. No se ha creado nada.' }
    if ($texto -cnotmatch '^[\x21-\x7E]+$') { Parar 'La contraseña lleva espacios, ñ, acentos u otro signo que Java no admite. No se ha creado nada.' }
}

try {
    $env:TELETECA_CLAVE = $texto
    if (-not $existe) {
        New-Item -ItemType Directory -Force -Path $Carpeta | Out-Null
        Write-Host 'Creando la clave (unos segundos)...'
        $r = Usar-Keytool @('-genkeypair', '-keystore', 'play.jks', '-storepass:env', 'TELETECA_CLAVE', '-alias', 'play',
            '-keyalg', 'RSA', '-keysize', '4096', '-validity', '10000', '-dname', 'CN=Teleteca IPTV')
        if (-not $r.Bien -or -not (Test-Path -LiteralPath $archivo)) { Parar "Java no ha podido crear la clave: $($r.Salida)" }
    }
    # Pedir un certificado obliga a usar la clave: si sale bien, el archivo y la contraseña sirven para firmar.
    $firma = Usar-Keytool @('-certreq', '-keystore', 'play.jks', '-storepass:env', 'TELETECA_CLAVE', '-alias', 'play')
    $r = Usar-Keytool @('-list', '-v', '-keystore', 'play.jks', '-storepass:env', 'TELETECA_CLAVE', '-alias', 'play')
    if (-not $firma.Bien -or -not $r.Bien) {
        Parar 'Esa no es la contraseña de esta clave, o el archivo está estropeado. La clave no se ha tocado: prueba otra vez.'
    }
} finally {
    Remove-Item Env:\TELETECA_CLAVE -ErrorAction SilentlyContinue
    $texto = $null
}
$huella = if ($r.Salida -match 'SHA256:\s*([0-9A-F:]{95})') { $Matches[1] } else { Parar 'No se ha podido leer la huella de la clave.' }

Write-Host ''
Write-Host 'LA CLAVE ESTÁ BIEN.' -ForegroundColor Green
Write-Host "Archivo: $archivo"
Write-Host "Huella (se puede enseñar, no es secreta): $huella"
Write-Host ''

try {
    Set-Clipboard -Value ([Convert]::ToBase64String([IO.File]::ReadAllBytes($archivo)))
} catch {
    Parar "La clave está creada, pero no se ha podido copiar: $($_.Exception.Message)"
}

Write-Host 'Ahora, en GitHub (Settings > Secrets and variables > Actions > New repository secret), crea estos dos:'
Write-Host '  1. PLAY_JKS_BASE64  -> en «Secret» pulsa Ctrl+V (ya está copiado).'
Write-Host '  2. PLAY_JKS_CLAVE   -> escribe la contraseña que has inventado.'
Write-Host ''
Write-Host "Después guarda una copia de play.jks en un USB y la contraseña en un gestor de contraseñas o en papel."
Write-Host 'No mandes ninguno de los dos por chat ni por correo.'
if (-not $SinPreguntas) {
    Write-Host ''
    Read-Host 'Cuando hayas pegado el primer secreto, pulsa Intro para vaciar el portapapeles' | Out-Null
    Set-Clipboard -Value ' '
    Invoke-Item -LiteralPath $Carpeta
}
