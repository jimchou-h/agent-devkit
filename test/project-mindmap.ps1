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
    'project-mindmap OK'
} finally {
    [IO.File]::Delete($file)
    if ($result.Backup) { [IO.File]::Delete($result.Backup) }
    if ($written.Backup) { [IO.File]::Delete($written.Backup) }
}
