param([Parameter(Mandatory = $true)][string]$ImagePath)

$ErrorActionPreference = 'Stop'
$OutputEncoding = New-Object System.Text.UTF8Encoding $false
[Console]::OutputEncoding = $OutputEncoding

Add-Type -AssemblyName System.Runtime.WindowsRuntime | Out-Null
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Storage.StorageFile, Windows.Foundation, ContentType = WindowsRuntime]

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
		$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
	})[0]

function Await($WinRtTask, $ResultType) {
	$asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
	$netTask = $asTask.Invoke($null, @($WinRtTask))
	$netTask.Wait(-1) | Out-Null
	$netTask.Result
}

$file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync((Resolve-Path -LiteralPath $ImagePath).Path)) ([Windows.Storage.StorageFile])
$stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])

$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if ($null -eq $engine) {
	Write-Output '{"ok":false,"error":"no OCR language pack"}'
	exit 1
}

$result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])

$lines = @()
foreach ($line in $result.Lines) {
	$words = @()
	foreach ($w in $line.Words) {
		$words += [pscustomobject]@{
			text = $w.Text
			x    = [math]::Round($w.BoundingRect.X)
			y    = [math]::Round($w.BoundingRect.Y)
			w    = [math]::Round($w.BoundingRect.Width)
			h    = [math]::Round($w.BoundingRect.Height)
		}
	}
	$lines += [pscustomobject]@{
		text  = $line.Text
		words = $words
	}
}

$json = [pscustomobject]@{
	ok       = $true
	engine   = 'windows-ocr'
	language = $engine.RecognizerLanguage.LanguageTag
	width    = $bitmap.PixelWidth
	height   = $bitmap.PixelHeight
	lines    = $lines
	text     = $result.Text
} | ConvertTo-Json -Compress -Depth 6

Write-Output ('B64:' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json)))
