param([switch]$AsObject)
$ErrorActionPreference = 'Stop'
$OutputEncoding = New-Object System.Text.UTF8Encoding $false
[Console]::OutputEncoding = $OutputEncoding

$defaultName = ''
try { $defaultName = (Get-CimInstance Win32_Printer -Filter 'Default=TRUE' -ErrorAction SilentlyContinue | Select-Object -First 1).Name } catch {}

$list = @()
foreach ($p in @(Get-Printer)) {
    $list += [pscustomobject]@{
        name    = $p.Name
        driver  = $p.DriverName
        port    = $p.PortName
        status  = "$($p.PrinterStatus)"
        isBTP   = [bool]($p.Name -match 'BTP' -or $p.DriverName -match 'BTP')
        default = [bool]($p.Name -eq $defaultName)
    }
}
$json = ConvertTo-Json -InputObject @($list) -Compress -Depth 4
Write-Output ("B64:" + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($json)))
