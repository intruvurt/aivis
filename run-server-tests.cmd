@echo off
REM Wrapper to run server tests using npm.cmd to avoid PowerShell $ interpolation
npm.cmd --prefix server run test -- %*
