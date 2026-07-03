Set-Location 'C:\Users\Ma$e\Desktop\aivis\aivis'
& npm.cmd --prefix server run typecheck
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& npm.cmd --prefix server run build:server
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
node server/tools/run-heading-smoke.js
exit $LASTEXITCODE
