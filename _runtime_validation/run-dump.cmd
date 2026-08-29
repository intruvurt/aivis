@echo off
setlocal
"C:\Program Files\nodejs\node.exe" "C:\Users\Ma$e\Desktop\aivis\aivis\_runtime_validation\dump-dist.mjs" > "C:\Users\Ma$e\Desktop\aivis\aivis\_runtime_validation\dump-dist-stdout.txt" 2>&1
echo EXITCODE=%ERRORLEVEL% >> "C:\Users\Ma$e\Desktop\aivis\aivis\_runtime_validation\dump-dist-stdout.txt"
endlocal
