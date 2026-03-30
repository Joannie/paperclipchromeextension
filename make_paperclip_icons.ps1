Add-Type -AssemblyName System.Drawing

$format = [System.Drawing.Imaging.ImageFormat]::Png
$bg     = [System.Drawing.Color]::FromArgb(13, 13, 13)    # #0d0d0d
$pink   = [System.Drawing.Color]::FromArgb(255, 45, 120)  # #ff2d78

function Draw-RoundedRect($g, $pen, $x, $y, $w, $h, $r) {
    if ($r -lt 1) { $r = 1 }
    # Top-left corner
    $g.DrawArc($pen, $x, $y, $r*2, $r*2, 180, 90)
    # Top edge
    $g.DrawLine($pen, ($x+$r), $y, ($x+$w-$r), $y)
    # Top-right corner
    $g.DrawArc($pen, ($x+$w-$r*2), $y, $r*2, $r*2, 270, 90)
    # Right edge
    $g.DrawLine($pen, ($x+$w), ($y+$r), ($x+$w), ($y+$h-$r))
    # Bottom-right corner
    $g.DrawArc($pen, ($x+$w-$r*2), ($y+$h-$r*2), $r*2, $r*2, 0, 90)
    # Bottom edge
    $g.DrawLine($pen, ($x+$w-$r), ($y+$h), ($x+$r), ($y+$h))
    # Bottom-left corner
    $g.DrawArc($pen, $x, ($y+$h-$r*2), $r*2, $r*2, 90, 90)
    # Left edge
    $g.DrawLine($pen, $x, ($y+$h-$r), $x, ($y+$r))
}

foreach ($size in @(16, 48, 128)) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size)
    $g   = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode    = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.Clear($bg)

    $f  = $size / 48.0
    $sw = [float]([Math]::Max(1.5, $size / 12.0))
    $pen = New-Object System.Drawing.Pen($pink, $sw)
    $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
    $pen.EndCap   = [System.Drawing.Drawing2D.LineCap]::Round
    $pen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round

    # Outer paperclip loop
    $ox = [int](8  * $f); $oy = [int](3  * $f)
    $ow = [int](30 * $f); $oh = [int](42 * $f)
    $or = [int](11 * $f)
    Draw-RoundedRect $g $pen $ox $oy $ow $oh $or

    # Inner hook (3-sided: top + right side + partial bottom going left)
    $ix = [int](16 * $f); $iy = [int](12 * $f)
    $iw = [int](22 * $f); $ih = [int](24 * $f)
    $ir = [int](8  * $f)
    if ($ir -lt 1) { $ir = 1 }

    # Top-left arc
    $g.DrawArc($pen, $ix, $iy, $ir*2, $ir*2, 180, 90)
    # Top edge
    $g.DrawLine($pen, ($ix+$ir), $iy, ($ix+$iw-$ir), $iy)
    # Top-right arc
    $g.DrawArc($pen, ($ix+$iw-$ir*2), $iy, $ir*2, $ir*2, 270, 90)
    # Right side down
    $g.DrawLine($pen, ($ix+$iw), ($iy+$ir), ($ix+$iw), ($iy+$ih-$ir))
    # Bottom-right arc
    $g.DrawArc($pen, ($ix+$iw-$ir*2), ($iy+$ih-$ir*2), $ir*2, $ir*2, 0, 90)
    # Bottom partial edge going left (stops at midpoint — gives hook look)
    $g.DrawLine($pen, ($ix+$iw-$ir), ($iy+$ih), ($ix+$ir*2), ($iy+$ih))

    $pen.Dispose()
    $g.Dispose()
    $bmp.Save("D:\Projects\my-extension\icons\icon$size.png", $format)
    $bmp.Dispose()
    Write-Host "Created icon${size}.png"
}
