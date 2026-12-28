#requires -Version 7.5
$ErrorActionPreference = 'Stop'
$tool = "$PSScriptRoot/../skills/project-mindmap/map.ps1"
$file = Join-Path ([IO.Path]::GetTempPath()) "$([guid]::NewGuid()).xmind"
function Assert-Rejected([scriptblock]$Action, $Reason) {
    $before = (Get-FileHash $file).Hash
    try { & $Action; throw '未拦截' } catch {
        if ($_.Exception.Message -notmatch $Reason) { throw }
    }
    if ((Get-FileHash $file).Hash -ne $before) { throw '拦截后原件发生变化' }
}
try {
    $zip = [IO.Compression.ZipFile]::Open($file,'Create')
    try {
        $writer = [IO.StreamWriter]::new($zip.CreateEntry('content.json').Open())
        $writer.Write('[{"rootTopic":{"title":"搜索","children":{"attached":[{"title":"召回"},{"title":"重复"},{"title":"重复"}]}}}]')
        $writer.Dispose()
        $null = $zip.CreateEntry('metadata.json')
    } finally { $zip.Dispose() }
    $plan = @{File=$file; Parent=@('搜索','召回'); Title='去重'; Points=@('按 ID 合并','保留首次出现')}
    $hash = (Get-FileHash $file).Hash
    $token = (& $tool @plan).Token
    if (!$token -or (Get-FileHash $file).Hash -ne $hash) { throw '预览失败' }
    Assert-Rejected { & $tool $file -Parent 搜索,重复 -Title 去重 } '不唯一'
    Assert-Rejected { & $tool @plan -Approve 'invalid' } '已变化'
    $plan.Title = '改稿'
    Assert-Rejected { & $tool @plan -Approve $token } '已变化'
    $stale = (& $tool @plan).Token
    $plan.Title = '去重'
    $result = & $tool @plan -Approve $token
    if ((Get-FileHash $result.Backup).Hash -ne $hash) { throw '备份不一致' }
    if ((& $tool $file -Search '按 ID') -cne '["搜索","召回","去重","按 ID 合并"]') { throw '新增路径错误' }
    $afterWrite = (Get-FileHash $file).Hash
    $paths = @(& $tool $file -Search '召回','去重','id' -ContextDepth 1)
    if ($paths.Count -ne 4 -or $paths[-1] -cne '["搜索","召回","去重","保留首次出现"]') { throw '重叠命中重复或遗漏' }
    if (@(& $tool $file -Search '召回' -ContextDepth 1).Count -ne 2) { throw '展开越界' }
    if (@(& $tool $file -Search 'id','首次').Count -ne 2) { throw '多词检索失败' }
    if ((Get-FileHash $file).Hash -ne $afterWrite) { throw '检索改变了原件' }
    Assert-Rejected { & $tool @plan -Search '召回' -ContextDepth 1 -Approve $token } '搜索和追加'
    Assert-Rejected { & $tool @plan } '同名'
    $plan.Title = '改稿'
    Assert-Rejected { & $tool @plan -Approve $stale } '已变化'
    $branch = @{title='资源管理'; children=@(
        @{title='连接池'; children=@(@{title='复用'},@{title='上限'; children=@(@{title='超时'})})},
        @{title='线程池'; children=@(@{title='上限'})}
    )}
    $deep = @{File=$file; Parent=@('搜索'); Tree=$branch}
    $beforeTree = (Get-FileHash $file).Hash
    $preview = & $tool @deep
    if ($preview.Plan -notmatch '超时' -or (Get-FileHash $file).Hash -ne $beforeTree) { throw '多层预览失败' }
    $leaf = $branch.children[0].children[1].children[0]
    $leaf.title = '改稿'
    Assert-Rejected { & $tool @deep -Approve $preview.Token } '已变化'
    $leaf.title = '超时'
    Assert-Rejected { & $tool @deep -Points '混用' } '混用'
    Assert-Rejected { & $tool $file -Parent 搜索 -Tree @{title='a';children=@(@{title='b'},@{title=' b '})} } '同级节点重复'
    Assert-Rejected { & $tool $file -Parent 搜索 -Tree @{title='a';children=@(@{title=' '})} } '非空'
    $written = & $tool @deep -Approve $preview.Token
    if ((Get-FileHash $written.Backup).Hash -ne $beforeTree) { throw '多层备份不一致' }
    if ((& $tool $file -Search 超时) -cne '["搜索","资源管理","连接池","上限","超时"]') { throw '深层路径错误' }
    if (@(& $tool $file -Search 上限).Count -ne 2) { throw '不同父节点下的同名主题丢失' }
    Assert-Rejected { & $tool @deep } '同名'
    $scan = "$PSScriptRoot/../skills/project-mindmap/find.ps1"
    $sample = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString())
    [void][IO.Directory]::CreateDirectory($sample)
    try {
        [IO.File]::Copy($file,"$sample/a.xmind")
        [IO.File]::Copy($result.Backup,"$sample/b.xmind")
        [IO.File]::WriteAllText("$sample/c.xmind",'invalid')
        $beforeScan = (Get-FileHash "$sample/*.xmind").Hash -join ','
        $rows = @(& $scan -Directory $sample -Search '连接池','超时' | ConvertFrom-Json)
        if (($rows.status -join ',') -ne 'ok,no-match,unreadable') { throw '跨图扫描状态错误' }
        if ($rows[0].paths.Count -ne 4 -or $rows[0].paths[-1][-1] -ne '超时') { throw '跨图展开错误' }
        if ($rows[1].paths[0][0] -ne '搜索') { throw '无命中时缺根路径' }
        if (((Get-FileHash "$sample/*.xmind").Hash -join ',') -ne $beforeScan) { throw '跨图扫描改变了文件' }
    } finally {
        foreach ($name in 'a.xmind','b.xmind','c.xmind') { [IO.File]::Delete((Join-Path $sample $name)) }
        [IO.Directory]::Delete($sample)
    }
    'project-mindmap OK'
} finally {
    [IO.File]::Delete($file)
    if ($result.Backup) { [IO.File]::Delete($result.Backup) }
    if ($written.Backup) { [IO.File]::Delete($written.Backup) }
}
