$ErrorActionPreference = 'Stop'

# Requires an SSH key/agent; passwords are intentionally not accepted or stored.
$hostName = $env:ZALO_VPS_HOST
$userName = $env:ZALO_VPS_USER
$remoteRoot = if ($env:ZALO_VPS_ROOT) { $env:ZALO_VPS_ROOT } else { '/opt/zalo-ai-agent' }
$remoteData = if ($env:ZALO_VPS_DATA_DIR) { $env:ZALO_VPS_DATA_DIR } else { '/home/zalobot/.local/share/zalo-ai-agent' }
$sshArgs = @('-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new')
if (-not $hostName -or -not $userName) { throw 'Set ZALO_VPS_HOST and ZALO_VPS_USER; use an SSH key or agent.' }

pnpm typecheck
pnpm lint
pnpm build
pnpm test

$archive = Join-Path $env:TEMP ('zalo-ai-agent-deploy-' + [DateTime]::UtcNow.ToString('yyyyMMddHHmmss') + '.tar')
try {
  tar -cf $archive --exclude=.env --exclude=.git --exclude=.codex --exclude=data --exclude=node_modules --exclude='*/node_modules' --exclude=dist --exclude='*/dist' -C (Get-Location) .
  $remoteArchive = '/tmp/zalo-ai-agent-deploy.tar'
  scp @sshArgs $archive "${userName}@${hostName}:$remoteArchive"
  $remote = @'
set -eu
umask 077
ts=$(date +%Y%m%d%H%M%S)
backup="$HOME/backups/zalo-ai-agent-$ts"
mkdir -p "$backup"
tar --exclude='./.env' --exclude='./data' --exclude='./node_modules' --exclude='./apps/server/node_modules' --exclude='./dist' --exclude='./apps/server/dist' -czf "$backup/source.tar.gz" -C __ROOT__ .
pm2 stop zalo-bot >/dev/null || true
while pm2 pid zalo-bot 2>/dev/null | grep -q '[1-9]'; do sleep 1; done
node --input-type=module -e "import {DatabaseSync} from 'node:sqlite';const db=new DatabaseSync('__DATA__/bot.db',{readOnly:true});db.exec(\"VACUUM INTO '__BACKUP__/bot.db.sqlite'\");db.close();"
stage="__ROOT__.deploy-$ts"
sudo mkdir "$stage"
sudo tar -xf __ARCHIVE__ -C "$stage"
sudo chown -R "$USER:$USER" "$stage"
cd "$stage"
pnpm install --frozen-lockfile
pnpm build
sudo mv __ROOT__ "__ROOT__.previous-$ts"
sudo mv "$stage" __ROOT__
sudo cp -p "__ROOT__.previous-$ts/.env" __ROOT__/.env
sudo chown -R "$USER:$USER" __ROOT__
chmod 600 __ROOT__/.env
cd __ROOT__
pm2 restart zalo-bot --update-env
sleep 8
curl -fsS --max-time 5 http://127.0.0.1:3000/health
pm2 save
'@
  $remote = $remote.Replace('__ROOT__', $remoteRoot).Replace('__DATA__', $remoteData).Replace('__ARCHIVE__', $remoteArchive).Replace('__BACKUP__', '$backup')
  ssh @sshArgs "${userName}@${hostName}" $remote
} finally {
  if (Test-Path -LiteralPath $archive) { Remove-Item -LiteralPath $archive -Force }
}
