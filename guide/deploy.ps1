# 설명서 원클릭 배포: 설명서 만들기 → Cloudflare 로그인 확인 → Pages 프로젝트 확인(없으면 만듦) → 배포
# 실행: guide\배포.cmd 더블클릭 (또는 PowerShell에서 .\guide\배포.ps1)
$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Set-Location $PSScriptRoot

$Project = 'arcade-bot-guide'
$Site = "https://$Project.pages.dev"

function Step($t) { Write-Host ''; Write-Host "▶ $t" -ForegroundColor Cyan }
function Ok($t) { Write-Host "✔ $t" -ForegroundColor Green }
function Done { Read-Host '끝났어요. Enter 키를 누르면 창이 닫힙니다' | Out-Null }
function Fail($t) { Write-Host "✖ $t" -ForegroundColor Red; Done; exit 1 }
function Wrangler { npx.cmd --yes wrangler@4 @args }

Step '설명서 만들기 (봇의 실제 화면으로)'
node "$PSScriptRoot\만들기.js"
if ($LASTEXITCODE -ne 0) {
  if (Test-Path "$PSScriptRoot\public\index.html") {
    Write-Host '설명서를 새로 만들지 못했어요(봇 코드를 고치는 중일 수 있어요). 이미 만들어 둔 guide\public 으로 배포를 이어 갑니다.' -ForegroundColor Yellow
  } else { Fail '설명서를 만들지 못했어요. 위 메시지를 확인해 주세요.' }
}

Step 'Cloudflare 로그인 확인'
$who = (Wrangler whoami 2>&1 | Out-String)
if ($LASTEXITCODE -ne 0 -or $who -match 'not authenticated|Not logged in|not logged in|You are not') {
  Write-Host '로그인이 필요해요. 브라우저가 열리면 Allow(허용)를 눌러 주세요.' -ForegroundColor Yellow
  Wrangler login
  if ($LASTEXITCODE -ne 0) { Fail '로그인에 실패했습니다.' }
}
Ok '로그인됨'

Step "Pages 프로젝트 확인: $Project"
$list = (Wrangler pages project list 2>&1 | Out-String)
if ($list -notmatch [regex]::Escape($Project)) {
  Wrangler pages project create $Project --production-branch main
  if ($LASTEXITCODE -ne 0) { Fail '프로젝트를 만들지 못했어요.' }
  Ok '새 프로젝트를 만들었어요.'
} else {
  Ok '이미 있어요.'
}

Step '배포'
Wrangler pages deploy public --project-name $Project --branch main --commit-dirty=true
if ($LASTEXITCODE -ne 0) { Fail '배포에 실패했습니다. 위 메시지를 확인해 주세요.' }
Ok "배포 완료 → $Site"
Start-Process $Site
Done
