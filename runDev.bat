@echo off
start "ParkCar backend" /D "%~dp0backend" cmd /k npm run dev
start "ParkCar frontend" /D "%~dp0frontend" cmd /k npm run dev
