#requires -Version 7.5
param(
    [Parameter(Mandatory)][string]$Directory,
    [Parameter(Mandatory)][ValidateNotNullOrEmpty()][string[]]$Search,
    [ValidateRange(0,30)][int]$ContextDepth = 2
)
$ErrorActionPreference = 'Stop'
if (!(Test-Path -LiteralPath $Directory -PathType Container)) { throw '请指定导图目录' }
if (!($Search | Where-Object { $_.Trim() })) { throw '搜索词不能为空' }
$files = @(Get-ChildItem -LiteralPath $Directory -File -Filter '*.xmind' | Sort-Object Name)
if (!$files.Count) { throw '该目录没有 .xmind 文件' }
foreach ($file in $files) {
    $result = [ordered]@{file=$file.Name; status='ok'; paths=@()}
    try {
        $lines = @(& "$PSScriptRoot/map.ps1" -File $file.FullName -Search $Search -ContextDepth $ContextDepth)
        if (!$lines.Count) {
            $result.status = 'no-match'
            $lines = @(& "$PSScriptRoot/map.ps1" -File $file.FullName)
        }
        $result.paths = @(foreach ($line in $lines) {
            ConvertFrom-Json -InputObject $line -NoEnumerate -DateKind String
        })
    } catch {
        $result.status = 'unreadable'
        $result.reason = $_.Exception.Message
    }
    ConvertTo-Json -InputObject $result -Depth 5 -Compress
}
