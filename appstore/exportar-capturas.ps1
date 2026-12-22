# Exporta las 5 capturas de App Store (1290x2796) de capturas-v2.html a appstore\v2 con Edge sin ventana.
$edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
$dir = $PSScriptRoot
New-Item -ItemType Directory -Force "$dir\v2" | Out-Null
foreach ($i in 1..5) {
  & $edge --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 --window-size=1290,2796 `
    --virtual-time-budget=8000 --screenshot="$dir\v2\captura-$i.png" "file:///$($dir -replace '\\','/')/capturas-v2.html?s=$i" 2>$null
}
