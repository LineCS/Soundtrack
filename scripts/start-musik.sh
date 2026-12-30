#!/bin/bash
# Skabelon til "Start musik.command", som man dobbeltklikker på. Den udfyldte fil rummer nøgler og må ikke i git.
FEST='__FEST__'
DEMO='__DEMO__'
cd "$(dirname "$0")" || exit 1
clear
slut() { echo; echo "$1"; echo; read -n 1 -s -r -p "Tryk på en tast for at lukke."; exit; }
if [[ ! -d /Applications/Spotify.app && ! -d "$HOME/Applications/Spotify.app" ]]; then
  open 'https://www.spotify.com/download/mac/'
  slut 'Spotify-programmet er ikke installeret endnu. Hent det på siden, der lige er åbnet, log ind, og dobbeltklik så på denne fil igen.'
fi
svar=$(osascript -e 'button returned of (display dialog "Hvad skal Mac’en spille til?" with title "Musikalske bekendelser" buttons {"Annuller", "Demoen", "Festen"} default button "Festen" cancel button "Annuller")' 2>/dev/null)
case "$svar" in
  Festen) key=$FEST ;;
  Demoen) key=$DEMO ;;
  *) slut 'Du valgte ikke noget, så der sker ikke noget.' ;;
esac
clear
echo "Musik til: $svar"
echo 'Siger Mac’en, at Terminal vil styre Spotify, så tryk OK.'
echo
caffeinate -i osascript -l JavaScript public/mac.js "$key"
slut 'Musikken er stoppet. Dobbeltklik på filen igen for at starte den.'
