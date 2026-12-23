#!/bin/sh
# Compila para o simulador, confere a permissão de rede local, abre e confere que o banco foi criado e o app continua de pé.
set -eu
app=io.github.jpsdm.finanzas
root="$PWD"
cd apps/mobile/ios
xcodebuild -workspace finanzas.xcworkspace -scheme finanzas -configuration Release \
  -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -derivedDataPath build-sim \
  ARCHS=arm64 CODE_SIGNING_ALLOWED=NO -quiet
plist=build-sim/Build/Products/Release-iphonesimulator/finanzas.app/Info.plist
/usr/libexec/PlistBuddy -c "Print :NSLocalNetworkUsageDescription" "$plist"
[ "$(/usr/libexec/PlistBuddy -c "Print :NSAppTransportSecurity:NSAllowsLocalNetworking" "$plist")" = true ]
device=$(xcrun simctl list devices available | grep -m1 -E "^ +iPhone" | grep -oE "[0-9A-F-]{36}")
xcrun simctl boot "$device"
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" build-sim/Build/Products/Release-iphonesimulator/finanzas.app
pid=$(xcrun simctl launch "$device" "$app" | awk '{print $2}')
sleep 45
kill -0 "$pid" || { echo "o app fechou"; exit 1; }
mkdir -p "$root/telas-ios"
xcrun simctl io "$device" screenshot "$root/telas-ios/1-inicio.png"
data=$(xcrun simctl get_app_container "$device" "$app" data)
db=$(find "$data" -name finanzas.db | head -1)
count=$(sqlite3 "$db" "select count(*) from categories")
echo "categorias no banco: $count"
[ "$count" -gt 0 ]
cd "$root"
