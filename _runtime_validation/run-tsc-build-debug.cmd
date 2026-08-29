@echo off
setlocal
pushd "%~dp0"
cd /D "C:\Users\Ma$e\Desktop\aivis\aivis\server"
set HERE=C:\Users\Ma$e\Desktop\aivis\aivis\_runtime_validation
set NODE_PATH=C:\Program Files\nodejs
"%NODE_PATH%\node.exe" "C:\Users\Ma$e\Desktop\aivis\aivis\node_modules\typescript\bin\tsc" -p "C:\Users\Ma$e\Desktop\aivis\aivis\server\tsconfig.build.json" 1>"%HERE%\tsc-build-only-stdout.txt" 2>"%HERE%\tsc-build-only-stderr.txt"
echo EXITCODE=%ERRORLEVEL% > "%HERE%\tsc-build-only-status.txt"
popd
endlocal
