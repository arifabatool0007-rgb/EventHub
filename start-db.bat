@echo off
for /d %%i in ("C:\Program Files\MongoDB\Server\*") do set MONGO=%%i
if not exist C:\data\rsdb mkdir C:\data\rsdb
echo Using MongoDB at %MONGO%
"%MONGO%\bin\mongod.exe" --replSet rs0 --dbpath C:\data\rsdb --port 27018 --bind_ip 127.0.0.1
pausenmp