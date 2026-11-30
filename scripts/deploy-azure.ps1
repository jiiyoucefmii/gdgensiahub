# Redeploys the hub to Azure App Service. Run from the project folder after "az login".
# The database lives in /home/data on the app and is not touched by a deployment.
$ErrorActionPreference = 'Stop'
$group = 'GDG'
$app = 'gdg-ensia-hub'

npm run build:azure
if ($LASTEXITCODE -ne 0) { throw 'Build failed.' }
# Windows' own tar writes zip files with forward slashes, which Linux needs.
& "$env:SystemRoot\System32\tar.exe" -a -c -f deploy\app.zip -C deploy\app server.mjs package.json dist
if ($LASTEXITCODE -ne 0) { throw 'Packaging failed.' }
az webapp deploy --resource-group $group --name $app --src-path deploy\app.zip --type zip
