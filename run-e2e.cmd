@echo off
for %%u in ("%USERPROFILE%") do set USERPROFILE_PATH=%%~pu
set "E2E_PATH=%USERPROFILE_PATH%Desktop\aivis\aivis\e2e-test.cjs"
echo Path: %E2E_PATH%
if not exist "%E2E_PATH%" (
    echo File not found!
    dir "%USERPROFILE_PATH%Desktop\aivis\aivis\"
) else (
    echo Running Node.js test...
    node "%E2E_PATH%"
)
