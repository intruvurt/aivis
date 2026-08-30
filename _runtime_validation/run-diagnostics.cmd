@echo off
setlocal
set HERE=C:\Users\Ma$e\Desktop\aivis\aivis\_runtime_validation
"C:\Program Files\nodejs\node.exe" "%HERE%\parse-check.mjs" > "%HERE%\parse-check.log" 2>&1
echo parse-check exit=%ERRORLEVEL% > "%HERE%\parse-check.exit"
"C:\Program Files\nodejs\node.exe" "%HERE%\verify-export-queue.mjs" > "%HERE%\verify-export-queue.log" 2>&1
echo verify-export-queue exit=%ERRORLEVEL% > "%HERE%\verify-export-queue.exit"
type "%HERE%\parse-check.log"
echo === VERIFY ===
type "%HERE%\verify-export-queue.log"
endlocal
