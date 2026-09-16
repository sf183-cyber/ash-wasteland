# 列出 public/img 下图片的体积（部署体积预算用）
# 路径基于脚本所在目录，换盘/改名都不用改脚本
$imgDir = Join-Path $PSScriptRoot 'public\img'
if (-not (Test-Path $imgDir)) {
  Write-Host "找不到目录：$imgDir"
  exit 1
}
Get-ChildItem $imgDir | ForEach-Object {
  $mb = [math]::Round($_.Length / 1MB, 2)
  Write-Host "$($_.Name): $mb MB ($($_.Length) bytes)"
}
