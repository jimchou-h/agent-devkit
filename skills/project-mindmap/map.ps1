#requires -Version 7.5
param(
    [Parameter(Mandatory)][string]$File,
    [string[]]$Search = @(),
    [string[]]$Parent,
    [string]$Title,
    [string[]]$Points = @(),
    [string]$Approve,
    [System.Collections.IDictionary]$Tree,
    [ValidateRange(0,30)][int]$ContextDepth = 0
)
$ErrorActionPreference = 'Stop'
$path = (Get-Item -LiteralPath $File).FullName
if ([IO.Path]::GetExtension($path) -ne '.xmind') { throw '请选择 .xmind 文件' }

function Read-MapJson($zip) {
    $entries = @($zip.Entries | Where-Object FullName -CEQ 'content.json')
    if ($entries.Count -ne 1) { throw '需要唯一的 content.json' }
    $reader = [IO.StreamReader]::new($entries[0].Open(), [Text.UTF8Encoding]::new($false,$true))
    try { $reader.ReadToEnd() } finally { $reader.Dispose() }
}

function Show-Branch($topic, $ancestors, $remaining = -1) {
    $branch = $ancestors + @($topic.title)
    foreach ($term in $Search) {
        if (![string]::IsNullOrWhiteSpace($term) -and ([string]$topic.title).Contains($term, [StringComparison]::OrdinalIgnoreCase)) {
            $remaining = $ContextDepth
            break
        }
    }
    if ($remaining -ge 0 -or (!$Search -and $branch.Count -le 2)) {
        ConvertTo-Json -InputObject $branch -Compress
    }
    foreach ($child in $topic.children.attached) { Show-Branch $child $branch ($remaining - 1) }
}

function New-MapBranch($node, $depth) {
    if ($depth -gt 30) { throw '新增树超过 30 层' }
    if ($node -isnot [System.Collections.IDictionary] -or
        @($node.Keys | Where-Object { $_ -cnotin 'title','children' }).Count -or
        $node.title -isnot [string] -or [string]::IsNullOrWhiteSpace($node.title)) {
        throw '每个节点需要非空 title，只允许 title 和 children'
    }
    $topic = [ordered]@{title=$node.title}
    if ($node.Contains('children')) {
        if ($node.children -isnot [array]) { throw 'children 必须是数组' }
        $seen = @{}
        $items = @(foreach ($child in $node.children) {
            $item = New-MapBranch $child ($depth + 1)
            $key = $item.title.Trim()
            if ($seen.ContainsKey($key)) { throw "同级节点重复 $key" }
            $seen[$key] = $true
            $item
        })
        if ($items.Count) { $topic.children = @{attached=$items} }
    }
    return $topic
}

function Show-Outline($topic, $indent = '') {
    "$indent- $($topic.title)"
    foreach ($child in $topic.children.attached) { Show-Outline $child "$indent  " }
}

function Set-BranchIds($topic) {
    $topic.id = [guid]::NewGuid().ToString()
    foreach ($child in $topic.children.attached) { Set-BranchIds $child }
}

function ConvertTo-MapJson($data) {
    ConvertTo-Json -InputObject $data -Depth 100 -Compress -WarningAction Stop
}

$before = (Get-FileHash -LiteralPath $path).Hash
$archive = [IO.Compression.ZipFile]::OpenRead($path)
try { $raw = Read-MapJson $archive } finally { $archive.Dispose() }
$sheets = ConvertFrom-Json -InputObject $raw -AsHashtable -DateKind String -NoEnumerate
if ($sheets -isnot [array] -or !$sheets.Count) { throw '无法识别画布' }
if ($ContextDepth -and !$Search) { throw '展开子节点需要搜索词' }
if (!$Parent) {
    if ($Title -or $Approve -or $Points.Count -or $Tree) { throw '缺少父路径' }
    foreach ($sheet in $sheets) { Show-Branch $sheet.rootTopic @() }
    return
}
if ($Search) { throw '搜索和追加不能同时执行' }
$nested = $PSBoundParameters.ContainsKey('Tree')
if ($nested) {
    if ($PSBoundParameters.ContainsKey('Title') -or $PSBoundParameters.ContainsKey('Points')) {
        throw 'Tree 不能与 Title 或 Points 混用'
    }
} else {
    $Tree = @{title=$Title; children=@(foreach ($point in $Points) { @{title=$point} })}
}
$newTopic = New-MapBranch $Tree 1
$Title = $newTopic.title

$level = $sheets.rootTopic
foreach ($part in $Parent) {
    $found = @($level | Where-Object { $_.title -ceq $part })
    if ($found.Count -ne 1) { throw "路径缺失或不唯一 $part" }
    $parentTopic = $found[0]
    $level = $parentTopic.children.attached
}
if (@($level | Where-Object { ([string]$_.title).Trim() -eq $Title.Trim() }).Count) { throw '同名节点已存在' }
$plan = [ordered]@{file=$path; hash=$before; parent=$Parent}
if ($nested) { $plan.tree = $newTopic }
else { $plan.title = $Title; $plan.points = $Points }
$json = ConvertTo-MapJson $plan
$options = [Text.Json.JsonDocumentOptions]@{MaxDepth=110}
if (![Text.Json.Nodes.JsonNode]::DeepEquals([Text.Json.Nodes.JsonNode]::Parse($raw,$null,$options),
    [Text.Json.Nodes.JsonNode]::Parse((ConvertTo-MapJson $sheets),$null,$options))) { throw '原数据不能无损转换' }
$parentTopic.children ??= @{}
$parentTopic.children.attached ??= @()
$parentTopic.children.attached += $newTopic
# 预览前检查整棵树能否序列化，避免展示会被截断的草稿。
$null = ConvertTo-MapJson $sheets
$token = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($json)))
if (!$PSBoundParameters.ContainsKey('Approve')) {
    [pscustomobject]@{Plan=$json; Token=$token; Outline=(Show-Outline $newTopic) -join "`n"}
    return
}
if ($Approve -cne $token) { throw '文件或提案已变化，请重新预览并确认' }

Set-BranchIds $newTopic
$expected = ConvertTo-MapJson $sheets
$temp = "$path.$([guid]::NewGuid()).tmp"
$backup = "$temp.bak"
[IO.File]::Copy($path,$temp)
try {
    if ((Get-FileHash -LiteralPath $temp).Hash -ne $before) { throw '副本已变化' }
    $archive = [IO.Compression.ZipFile]::Open($temp,'Update')
    try {
        $archive.GetEntry('content.json').Delete()
        $writer = [IO.StreamWriter]::new($archive.CreateEntry('content.json').Open())
        try { $writer.Write($expected) } finally { $writer.Dispose() }
    } finally { $archive.Dispose() }
    $archive = [IO.Compression.ZipFile]::OpenRead($temp)
    try {
        if ((Read-MapJson $archive) -cne $expected) { throw '回读失败' }
    } finally { $archive.Dispose() }
    $after = (Get-FileHash -LiteralPath $temp).Hash
    if ((Get-FileHash -LiteralPath $path).Hash -ne $before) { throw '原文件已变化' }
    [IO.File]::Replace($temp,$path,$backup)
    if ((Get-FileHash -LiteralPath $path).Hash -ne $after -or
        (Get-FileHash -LiteralPath $backup).Hash -ne $before) { throw "替换后校验异常，请核对 $path 和 $backup" }
    [pscustomobject]@{Added=$Title; Backup=$backup; Hash=$after}
} finally { [IO.File]::Delete($temp) }
