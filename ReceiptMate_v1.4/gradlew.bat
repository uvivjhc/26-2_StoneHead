@echo off
where gradle >nul 2>nul
if errorlevel 1 (
  echo Install Gradle 8.13 or generate the standard wrapper in Android Studio.
  exit /b 1
)
gradle %*
