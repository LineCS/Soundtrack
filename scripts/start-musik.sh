#!/bin/bash
# Skabelon til startfilerne "0 Start musik - DEMO.command" og "- FESTEN.command", som man dobbeltklikker på.
# Filen lægger quizzen på TV'et, åbner kontrolpanelet på Mac'en og spiller sangene i Spotify.
# De udfyldte filer rummer nøgler og må ikke i git. Der er en fil til hvert arrangement, så intet skal vælges undervejs.
NAVN='__NAVN__'
KEY='__KEY__'
TV='https://linecs.github.io/Soundtrack/#/tv/__TV__'
PANEL='https://linecs.github.io/Soundtrack/#/admin/__ID__'
TVPID=''
ryd() { [[ -n $TVPID ]] && { kill "$TVPID"; pkill -f 'tv.js vis'; pkill -f 'Soundtrack-TV'; } 2>/dev/null; TVPID=''; }
trap ryd EXIT
trap 'ryd; exit' HUP TERM
slut() { ryd; echo; echo "$1"; echo; read -n 1 -s -r -p "Tryk på en tast for at lukke."; exit; }
js() { osascript -l JavaScript "$@" </dev/null; }
clear
echo "QUIZ: $NAVN"
echo
cd "$HOME/Documents/GitHub/Soundtrack" || slut 'Terminal må ikke åbne mappen Dokumenter, eller mappen Soundtrack er flyttet.'
mkdir -p dist
LOG=dist/musik3.log
echo "== $(date '+%H:%M:%S') $NAVN" >> $LOG
FRA=$(($(wc -l < $LOG)))
if [[ ! -d /Applications/Spotify.app && ! -d "$HOME/Applications/Spotify.app" ]]; then
  open 'https://www.spotify.com/download/mac/'
  slut 'Spotify-programmet er ikke installeret. Hent det på siden, der lige er åbnet, log ind, og dobbeltklik så på denne fil igen.'
fi
# Stop en tidligere udgave, der stadig kører i et andet vindue. Ellers styrer to på én gang.
pkill -f 'osascript -l JavaScript'; pkill -f 'Soundtrack-TV'; sleep 2

KUNMUSIK=''; VIST=''
while [[ "$(js public/tv.js skaerme 2>> $LOG)" != to ]]; do
  if [[ -z $VIST ]]; then
    VIST=1; echo 'venter på TV som udvidet skærm' >> $LOG
    echo 'TV’ET ER IKKE KLAR ENDNU'
    echo
    echo 'Slut TV’et til. Åbn så Systemindstillinger, vælg Skærme, klik på TV’et,'
    echo 'og vælg "Stop skærmdublering" ud for "Brug som".'
    echo
    echo 'Så fortsætter filen af sig selv. Du skal ikke gøre andet her.'
    echo '(Tryk M, hvis Mac’en kun skal spille musik, og TV’et vises fra en telefon.)'
    open 'x-apple.systempreferences:com.apple.Displays-Settings.extension' 2>/dev/null
  fi
  k=''; read -t 3 -n 1 -s k
  if [[ $k == m || $k == M ]]; then KUNMUSIK=1; break; fi
done

if [[ -z $KUNMUSIK ]]; then
  echo 'Lægger quizzen på TV’et …'
  # Går TV-visningen ned, startes den igen én gang, og derefter tager Chrome over.
  ( js public/tv.js vis "$TV"; sleep 1; js public/tv.js vis "$TV"; js public/tv.js chrome "$TV" ) >> $LOG 2>&1 &
  TVPID=$!
  OK=''
  for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
    sleep 1; if tail -n +"$FRA" $LOG | grep -q 'Quizzen kan ses'; then OK=1; break; fi
  done
  if [[ -n $OK ]]; then echo 'QUIZZEN ER PÅ TV’ET.'; else echo 'Quizzen er ikke på TV’et endnu. Filen prøver selv en anden vej om lidt.'; fi
  open "$PANEL"
fi
echo
echo 'Spørger Mac’en, om Terminal må styre Spotify, så tryk OK.'
echo 'Styr quizzen med den gule knap i kontrolpanelet. Lad dette vindue være åbent, til festen er slut.'
echo
caffeinate -di osascript -l JavaScript public/mac.js "$KEY" 2>&1 | tee -a $LOG
slut 'Quizzen er stoppet på TV’et. Dobbeltklik på filen igen for at starte den.'
