@echo off
setlocal
set HERE=C:\Users\Ma$e\Desktop\aivis\aivis\_runtime_validation
echo === dist/index.d.ts === > "%HERE%\shared-check.txt"
type "C:\Users\Ma$e\Desktop\aivis\aivis\shared\dist\index.d.ts" >> "%HERE%\shared-check.txt" 2>&1
echo === dist/canonicalEntity.d.ts HEAD === >> "%HERE%\shared-check.txt"
type "C:\Users\Ma$e\Desktop\aivis\aivis\shared\dist\canonicalEntity.d.ts" >> "%HERE%\shared-check.txt" 2>&1
endlocal
