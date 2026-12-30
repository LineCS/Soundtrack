#!/bin/bash
# Skabelon til "1 Lav TV-knappen.command". Køres én gang på Mac'en og ligger i samme mappe som startfilerne.
# Den bygger et lille program, "Vis quizzen på TV", som knappen "Vis på TV" i kontrolpanelet åbner (soundtrack://vis/<arrangement>).
# Programmet kan kun én ting: åbne en af de startfiler, der fandtes, da det blev lavet. Startfilerne ændres ikke.
cd "$(dirname "$0")" || exit 1
LOG="$HOME/Documents/GitHub/Soundtrack/dist/knap.log"; mkdir -p "$(dirname "$LOG")"
HJEM="$HOME/Library/Application Support/Soundtrack"
APP="$HOME/Applications/Vis quizzen på TV.app"
LS=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
slut() { echo; echo "$1"; echo "$1" >> "$LOG"; echo; read -n 1 -s -r -p 'Tryk på en tast for at lukke.'; exit; }
fejl() { slut "Knappen kunne ikke laves ($1). Brug startfilerne som hidtil, de er ikke ændret."; }
clear; echo "== $(date '+%H:%M:%S') knap" >> "$LOG"
mkdir -p "$HJEM" "$HOME/Applications" || fejl mappe
SRC="$(mktemp -d)/knap.applescript"
VALG=''; NAVNE=''
for f in "0 Start musik - "*.command; do
  [[ -f $f ]] || fejl 'startfilerne ligger ikke i samme mappe'
  navn="${f#0 Start musik - }"; navn="${navn%.command}"
  id="$(grep -Eo '#/admin/[0-9a-f-]{36}' "$f" | head -1)"; id="${id##*/}"
  [[ -n $id && $navn =~ ^[A-ZÆØÅ]+$ ]] || fejl "$f"
  # Kopien ligger uden for Dokumenter, så programmet ikke skal bede om adgang til mappen
  cp "$f" "$HJEM/$navn.command" && chmod 700 "$HJEM/$navn.command" || fejl kopi
  VALG+="  if hvad contains \"$id\" or hvad is \"$navn\" then set fil to \"$HJEM/$navn.command\""$'\n'
  NAVNE+="${NAVNE:+, }\"$navn\""
done
cat > "$SRC" <<SCRIPT
on vis(hvad)
  set fil to ""
$VALG  if fil is "" then
    display alert "Arrangementet har ingen startfil."
  else
    do shell script "/usr/bin/open -a Terminal " & quoted form of fil
  end if
end vis
on open location adresse
  vis(adresse)
end open location
on run
  set svar to display dialog "Hvad skal vises?" buttons {"Fortryd", $NAVNE} cancel button "Fortryd" with title "Soundtrack"
  vis(button returned of svar)
end run
SCRIPT
rm -rf "$APP"
osacompile -o "$APP" "$SRC" 2>> "$LOG" || fejl program
P="$APP/Contents/Info.plist"; PB=/usr/libexec/PlistBuddy
$PB -c 'Delete :CFBundleIdentifier' "$P" >/dev/null 2>&1
$PB -c 'Add :CFBundleIdentifier string dk.soundtrack.tvknap' -c 'Add :CFBundleURLTypes array' -c 'Add :CFBundleURLTypes:0 dict' \
  -c 'Add :CFBundleURLTypes:0:CFBundleURLName string Soundtrack' -c 'Add :CFBundleURLTypes:0:CFBundleURLSchemes array' \
  -c 'Add :CFBundleURLTypes:0:CFBundleURLSchemes:0 string soundtrack' "$P" >> "$LOG" 2>&1 || fejl adresse
# Info.plist er ændret, så programmet skal signeres igen, ellers vil Mac'en ikke åbne det
codesign --force --deep --sign - "$APP" >> "$LOG" 2>&1 && codesign --verify "$APP" >> "$LOG" 2>&1 || fejl signatur
"$LS" -f "$APP" >> "$LOG" 2>&1 || fejl registrering
slut 'KNAPPEN ER KLAR. Gå til kontrolpanelet, og tryk på "Vis på TV".'
