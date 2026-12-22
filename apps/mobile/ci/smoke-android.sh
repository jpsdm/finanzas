#!/bin/sh
# Instala o APK no emulador, abre e confere que o banco foi criado e o app continua de pé.
set -eu
app=io.github.jpsdm.finanzas
adb install out/*.apk
adb shell monkey -p "$app" -c android.intent.category.LAUNCHER 1 >/dev/null
sleep 45
adb shell pidof "$app" >/dev/null || { echo "o app fechou"; adb logcat -d | grep -E "AndroidRuntime|ReactNativeJS" | tail -40; exit 1; }
adb root >/dev/null
adb wait-for-device
adb pull "/data/data/$app/files/SQLite" /tmp/banco >/dev/null
count=$(sqlite3 /tmp/banco/finanzas.db "select count(*) from categories")
echo "categorias no banco: $count"
[ "$count" -gt 0 ] || { adb logcat -d | grep -E "AndroidRuntime|ReactNativeJS" | tail -40; exit 1; }
