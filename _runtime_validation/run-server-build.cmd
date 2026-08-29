@echo off
setlocal
pushd "%~dp0\..\server"
echo === SERVER BUILD START ===
call npm.cmd run build
set EXITCODE=%ERRORLEVEL%
echo === SERVER BUILD END (exit=%EXITCODE%) ===
if %EXITCODE% EQU 0 (
  echo BUILD_OK > "%~dp0\build-status.txt"
  echo 1 > "%~dp0\build-status-bin.txt"
) else (
  echo BUILD_FAILED exit=%EXITCODE% > "%~dp0\build-status.txt"
  echo 0 > "%~dp0\build-status-bin.txt"
)
popd
endlocal & exit /b %EXITCODE%
