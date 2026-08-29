@echo off
setlocal
set HERE=C:\Users\Ma$e\Desktop\aivis\aivis\_runtime_validation
echo === DEPLOY-001 FINAL STATE DUMP === > "%HERE%\final-state.txt"
echo. >> "%HERE%\final-state.txt"
echo --- build-status.txt --- >> "%HERE%\final-state.txt"
type "%HERE%\build-status.txt" >> "%HERE%\final-state.txt" 2>nul
echo. >> "%HERE%\final-state.txt"
echo --- build-output.txt (tail) --- >> "%HERE%\final-state.txt"
"C:\Program Files\nodejs\node.exe" -e "const fs=require('fs');const p='%HERE:\\=/%'.replace(/\//g,'\\\\')+String.fromCharCode(92)+'build-output.txt';try{const s=fs.readFileSync(p,'utf8');const lines=s.split(String.fromCharCode(10));const tail=lines.slice(-40).join(String.fromCharCode(10));process.stdout.write(tail);}catch(e){process.stdout.write('(missing) '+e.message);}" >> "%HERE%\final-state.txt" 2>nul
echo. >> "%HERE%\final-state.txt"
echo --- typecheck-result.txt --- >> "%HERE%\final-state.txt"
type "%HERE%\typecheck-result.txt" >> "%HERE%\final-state.txt" 2>nul
echo. >> "%HERE%\final-state.txt"
echo --- typecheck-status.txt --- >> "%HERE%\final-state.txt"
type "%HERE%\typecheck-status.txt" >> "%HERE%\final-state.txt" 2>nul
echo. >> "%HERE%\final-state.txt"
echo --- selftest-report.json --- >> "%HERE%\final-state.txt"
type "%HERE%\selftest-report.json" >> "%HERE%\final-state.txt" 2>nul
echo. >> "%HERE%\final-state.txt"
echo --- validation-summary.json --- >> "%HERE%\final-state.txt"
type "%HERE%\validation-summary.json" >> "%HERE%\final-state.txt" 2>nul
endlocal
