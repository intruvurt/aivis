@echo off
setlocal
set HERE=C:\Users\Ma$e\Desktop\aivis\aivis\_runtime_validation
cd /D "C:\Users\Ma$e\Desktop\aivis\aivis\server"
"C:\Program Files\nodejs\node.exe" "C:\Users\Ma$e\Desktop\aivis\aivis\node_modules\typescript\bin\tsc" -p "C:\Users\Ma$e\Desktop\aivis\aivis\server\tsconfig.build.json" --noEmit --listFiles 1>"%HERE%\tsc-listfiles-stdout.txt" 2>"%HERE%\tsc-listfiles-stderr.txt"
echo EXITCODE=%ERRORLEVEL% > "%HERE%\tsc-listfiles-status.txt"
endlocal
