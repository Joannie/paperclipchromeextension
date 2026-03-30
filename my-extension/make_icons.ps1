Add-Type -AssemblyName System.Drawing

$color = [System.Drawing.Color]::FromArgb(24, 119, 242)
$format = [System.Drawing.Imaging.ImageFormat]::Png

foreach ($size in @(16, 48, 128)) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.Clear($color)
    $g.Dispose()
    $bmp.Save("D:\Projects\my-extension\icons\icon$size.png", $format)
    $bmp.Dispose()
    Write-Host "Created icon$size.png"
}
