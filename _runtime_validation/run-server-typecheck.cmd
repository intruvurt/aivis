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
echo === FULL OUTPUT (last 200 lines) === > "%~dp0\typecheck-full.txt"
type "%~dp0\typecheck-result.txt" >> "%~dp0\typecheck-full.txt"
popd
endlocal & exit /b %EXITCODE%

endlocal & exit /b %EXITCODE%
