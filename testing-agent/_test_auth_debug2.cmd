@echo off
pushd "C:\Users\Ma$e\Desktop\aivis\aivis\testing-agent"
set AIVIS_BASE_URL=https://aivis.biz
set AIVIS_STORAGE_STATE=
"C:\Users\Ma$e\Desktop\aivis\aivis\.venv-ocr314\Scripts\python.exe" _test_auth_debug2.py > _test_auth_debug2.out 2>&1
type _test_auth_debug2.out
popd
