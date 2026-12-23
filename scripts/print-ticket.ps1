param(
    [Parameter(Mandatory = $true)][string]$ImagePath,
    [string]$PrinterName = '',
    [double]$WidthMm = 85.6,
    [double]$HeightMm = 54,
    [int]$Dpi = 305,
    [int]$Threshold = 150,
    [int]$Copies = 1,
    [ValidateSet(0, 90, 180, 270)][int]$Rotate = 0,
    [double]$PadTopMm = 0,
    [double]$PadBottomMm = 0,
    [switch]$Dither,
    [switch]$DoNotPrint,
    [string]$OutBmp = ''
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

if (-not (Test-Path -LiteralPath $ImagePath)) {
    Write-Output (@{ ok = $false; error = "image not found: $ImagePath" } | ConvertTo-Json -Compress)
    exit 1
}

# --- resolve printer -------------------------------------------------------
if ([string]::IsNullOrWhiteSpace($PrinterName)) {
    $candidates = Get-Printer | Where-Object { $_.Name -match 'BTP' }
    if ($candidates.Count -eq 0) { $candidates = Get-Printer }
    if ($candidates.Count -eq 0) {
        Write-Output (@{ ok = $false; error = 'no printer installed' } | ConvertTo-Json -Compress)
        exit 1
    }
    $PrinterName = @($candidates)[0].Name
}
if (-not (Get-Printer -Name $PrinterName -ErrorAction SilentlyContinue)) {
    Write-Output (@{ ok = $false; error = "printer not found: $PrinterName" } | ConvertTo-Json -Compress)
    exit 1
}

$targetW = [int][Math]::Round($WidthMm / 25.4 * $Dpi)
$targetH = [int][Math]::Round($HeightMm / 25.4 * $Dpi)

# --- load + resize ---------------------------------------------------------
$src = [System.Drawing.Image]::FromFile((Resolve-Path -LiteralPath $ImagePath))
if ($Rotate -ne 0) {
    switch ($Rotate) {
        90 { $src.RotateFlip([System.Drawing.RotateFlipType]::Rotate90FlipNone) }
        180 { $src.RotateFlip([System.Drawing.RotateFlipType]::Rotate180FlipNone) }
        270 { $src.RotateFlip([System.Drawing.RotateFlipType]::Rotate270FlipNone) }
    }
}
$canvas = New-Object System.Drawing.Bitmap($targetW, $targetH, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
$g = [System.Drawing.Graphics]::FromImage($canvas)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
$g.Clear([System.Drawing.Color]::White)

# contain-fit, centered (keeps aspect ratio even if the caller sends a slightly different one)
$scale = [Math]::Min($targetW / $src.Width, $targetH / $src.Height)
$dw = [int][Math]::Round($src.Width * $scale)
$dh = [int][Math]::Round($src.Height * $scale)
$dx = [int](($targetW - $dw) / 2)
$dy = [int](($targetH - $dh) / 2)
$g.DrawImage($src, $dx, $dy, $dw, $dh)
$g.Dispose()

# --- 前後の余白（撕纸时保护正文）------------------------------------------
$padTopPx = [int][Math]::Round($PadTopMm / 25.4 * $Dpi)
$padBottomPx = [int][Math]::Round($PadBottomMm / 25.4 * $Dpi)
$pageH = $targetH + $padTopPx + $padBottomPx
if ($padTopPx -gt 0 -or $padBottomPx -gt 0) {
    $pageCanvas = New-Object System.Drawing.Bitmap($targetW, $pageH, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
    $pg = [System.Drawing.Graphics]::FromImage($pageCanvas)
    $pg.Clear([System.Drawing.Color]::White)
    $pg.DrawImage($canvas, 0, $padTopPx)
    $pg.Dispose()
    $canvas.Dispose()
    $canvas = $pageCanvas
}

# --- to 1bpp ---------------------------------------------------------------
$mono = New-Object System.Drawing.Bitmap($targetW, $pageH, [System.Drawing.Imaging.PixelFormat]::Format1bppIndexed)
$pal = $mono.Palette
$pal.Entries[0] = [System.Drawing.Color]::Black
$pal.Entries[1] = [System.Drawing.Color]::White
$mono.Palette = $pal

$rect = New-Object System.Drawing.Rectangle(0, 0, $targetW, $pageH)
$srcData = $canvas.LockBits($rect, [System.Drawing.Imaging.ImageLockMode]::ReadOnly, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
$dstData = $mono.LockBits($rect, [System.Drawing.Imaging.ImageLockMode]::WriteOnly, [System.Drawing.Imaging.PixelFormat]::Format1bppIndexed)

try {
    $stride = $srcData.Stride
    $bytes = New-Object byte[] ($stride * $pageH)
    [System.Runtime.InteropServices.Marshal]::Copy($srcData.Scan0, $bytes, 0, $bytes.Length)

    $rowBytes = [int][Math]::Ceiling($targetW / 8.0)
    $outRow = New-Object byte[] $rowBytes
    $dstStride = $dstData.Stride

    # Floyd-Steinberg error diffusion needs two rows of error buffers
    $errCur = New-Object double[] ($targetW + 2)
    $errNext = New-Object double[] ($targetW + 2)

    for ($y = 0; $y -lt $pageH; $y++) {
        if ($Dither) {
            $row = New-Object double[] $targetW
            for ($x = 0; $x -lt $targetW; $x++) {
                $p = $y * $stride + $x * 3
                $b = $bytes[$p]; $gg = $bytes[$p + 1]; $r = $bytes[$p + 2]
                $row[$x] = (0.114 * $b + 0.587 * $gg + 0.299 * $r) + $errCur[$x + 1]
            }
            for ($i = 0; $i -lt $rowBytes; $i++) { $outRow[$i] = 255 }
            for ($x = 0; $x -lt $targetW; $x++) {
                $old = $row[$x]
                if ($old -lt $Threshold) { $new = 0 } else { $new = 255 }
                $err = $old - $new
                if ($new -eq 0) { $idx = [int][Math]::Floor($x / 8); $bit = [byte](0x80 -shr ($x % 8)); $outRow[$idx] = [byte]($outRow[$idx] -band (255 - $bit)) }
                if ($x + 1 -lt $targetW) { $errCur[$x + 2] += $err * 7 / 16 }
                if ($x -gt 0) { $errNext[$x] += $err * 3 / 16 }
                $errNext[$x + 1] += $err * 5 / 16
                if ($x + 1 -lt $targetW) { $errNext[$x + 2] += $err * 1 / 16 }
            }
            $tmp = $errCur; $errCur = $errNext; $errNext = $tmp
            [Array]::Clear($errNext, 0, $errNext.Length)
        }
        else {
            for ($i = 0; $i -lt $rowBytes; $i++) { $outRow[$i] = 255 }
            for ($x = 0; $x -lt $targetW; $x++) {
                $p = $y * $stride + $x * 3
                $b = $bytes[$p]; $gg = $bytes[$p + 1]; $r = $bytes[$p + 2]
                $lum = 0.114 * $b + 0.587 * $gg + 0.299 * $r
                if ($lum -lt $Threshold) { $idx = [int][Math]::Floor($x / 8); $bit = [byte](0x80 -shr ($x % 8)); $outRow[$idx] = [byte]($outRow[$idx] -band (255 - $bit)) }
            }
        }

        [System.Runtime.InteropServices.Marshal]::Copy($outRow, 0, [System.IntPtr]($dstData.Scan0.ToInt64() + $y * $dstStride), $rowBytes)
    }
}
finally {
    $canvas.UnlockBits($srcData)
    $mono.UnlockBits($dstData)
    $g.Dispose()
    $canvas.Dispose()
}

if ($OutBmp -ne '') {
    $mono.Save($OutBmp, [System.Drawing.Imaging.ImageFormat]::Png)
}

$paperW = [int][Math]::Round($WidthMm / 25.4 * 100)
$paperH = [int][Math]::Round(($HeightMm + $PadTopMm + $PadBottomMm) / 25.4 * 100)

if ($DoNotPrint) {
    $mono.Dispose()
    $src.Dispose()
    Write-Output (@{ ok = $true; dryRun = $true; printer = $PrinterName; dots = @($targetW, $pageH); paper = @($paperW, $paperH); dpi = $Dpi } | ConvertTo-Json -Compress)
    exit 0
}

$doc = New-Object System.Drawing.Printing.PrintDocument
$doc.PrinterSettings.PrinterName = $PrinterName
$doc.DocumentName = 'SimTicket'
$doc.DefaultPageSettings.PaperSize = New-Object System.Drawing.Printing.PaperSize('SimTicket', $paperW, $paperH)
$doc.DefaultPageSettings.Margins = New-Object System.Drawing.Printing.Margins(0, 0, 0, 0)
$doc.OriginAtMargins = $false
if ($Copies -gt 1) { $doc.PrinterSettings.Copies = [int16]$Copies }

$pageInfo = $null
$handler = [System.Drawing.Printing.PrintPageEventHandler] {
    param($sender, $e)
    $e.Graphics.PageUnit = [System.Drawing.GraphicsUnit]::Pixel
    $dstRect = New-Object System.Drawing.Rectangle(0, 0, $targetW, $pageH)
    $srcRect = New-Object System.Drawing.Rectangle(0, 0, $targetW, $pageH)
    $e.Graphics.DrawImage($mono, $dstRect, $srcRect, [System.Drawing.GraphicsUnit]::Pixel)
    $script:pageInfo = @{ bounds = "$($e.PageBounds.Width)x$($e.PageBounds.Height)"; dpiX = $e.Graphics.DpiX; dpiY = $e.Graphics.DpiY; hardMargin = "$($e.PageSettings.HardMarginX),$($e.PageSettings.HardMarginY)" }
    $e.HasMorePages = $false
}
$doc.add_PrintPage($handler)

try {
    $doc.Print()
}
finally {
    $doc.remove_PrintPage($handler)
    $doc.Dispose()
    $mono.Dispose()
    $src.Dispose()
}

Start-Sleep -Milliseconds 400
$jobs = @(Get-PrintJob -PrinterName $PrinterName -ErrorAction SilentlyContinue | Select-Object -First 5 | ForEach-Object { @{ id = $_.Id; status = "$($_.JobStatus)"; name = $_.DocumentName } })
$json = @{ ok = $true; printer = $PrinterName; dots = @($targetW, $pageH); paper = @($paperW, $paperH); dpi = $Dpi; page = $pageInfo; jobs = $jobs } | ConvertTo-Json -Compress -Depth 5
Write-Output ("B64:" + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json)))
