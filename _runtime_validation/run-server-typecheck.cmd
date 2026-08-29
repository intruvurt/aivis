@echo off
setlocal
pushd "%~dp0\..\server"
echo === SERVER TYPECHECK START ===
call npm.cmd run typecheck
set EXITCODE=%ERRORLEVEL%
echo === SERVER TYPECHECK END (exit=%EXITCODE%) ===
if %EXITCODE% EQU 0 (
  echo TYPECHECK_OK > "%~dp0\typecheck-result.txt"
  echo 1 > "%~dp0\typecheck-status.txt"
) else (
  echo TYPECHECK_FAILED exit=%EXITCODE% > "%~dp0\typecheck-result.txt"
  echo 0 > "%~dp0\typecheck-status.txt"
)
popd
endlocal & exit /b %EXITCODE%
