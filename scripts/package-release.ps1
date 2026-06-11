$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$zip = Join-Path $root "worldcup-deploy.zip"
$tmp = Join-Path $root "deploy-tmp"

if (Test-Path $zip) { Remove-Item $zip -Force }
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }

# 创建临时目录
Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Path $tmp -Force | Out-Null
New-Item -ItemType Directory -Path "$tmp\scripts" -Force | Out-Null

Copy-Item "$root/.gitignore" $tmp -ErrorAction SilentlyContinue
Copy-Item "$root/app.js" $tmp
Copy-Item "$root/CHINA_DEPLOY.md" $tmp
Copy-Item "$root/config.js" $tmp
Copy-Item "$root/data.js" $tmp
Copy-Item "$root/debug.html" $tmp
Copy-Item "$root/DEPLOY.md" $tmp
Copy-Item "$root/index.html" $tmp
Copy-Item "$root/package.json" $tmp
Copy-Item "$root/server.js" $tmp
Copy-Item "$root/styles.css" $tmp
Copy-Item "$root/vercel.json" $tmp

# scripts 目录
Copy-Item "$root/scripts/fetch-config.js" "$tmp/scripts/"
Copy-Item "$root/scripts/fetch-match-results.js" "$tmp/scripts/"
Copy-Item "$root/scripts/api-football-adapter.js" "$tmp/scripts/"
Copy-Item "$root/scripts/espn-adapter.js" "$tmp/scripts/"
Copy-Item "$root/scripts/dongqiudi-adapter.js" "$tmp/scripts/"
Copy-Item "$root/scripts/deploy-server.sh" "$tmp/scripts/"
Copy-Item "$root/scripts/package-release.ps1" "$tmp/scripts/"
Copy-Item "$root/scripts/gen-matches.js" "$tmp/scripts/"
Copy-Item "$root/scripts/update-data-js.js" "$tmp/scripts/"
Copy-Item "$root/scripts/resolve-knockout.js" "$tmp/scripts/"

# 打包
Compress-Archive -Path "$tmp/*" -DestinationPath $zip

# 清理
Remove-Item $tmp -Recurse -Force

Write-Host "=== 打包完成 ==="
Get-Item $zip | Select-Object FullName, @{N="SizeKB";E={[math]::Round($_.Length/1024,1)}}, LastWriteTime
Write-Host ""
Write-Host "上传到服务器后执行:"
Write-Host "  cd /opt/worldcup"
Write-Host "  unzip -o worldcup-deploy.zip"
Write-Host "  node --check server.js && node --check scripts/fetch-match-results.js"
Write-Host "  pkill -f 'node server.js'"
Write-Host "  nohup node server.js > /tmp/worldcup.log 2>&1 &"
Write-Host "  curl http://localhost:4173/api/fetch-status"
