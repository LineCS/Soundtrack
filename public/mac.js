// Afspiller quizzens sange i Spotify på en Mac, uden at nogen ser titlen.
// Bruges sådan (kommandoen står i kontrolpanelet under Opsætning):
//   curl -s https://linecs.github.io/Soundtrack/mac.js | osascript -l JavaScript - DJ-NØGLE
// Hele styringen ligger i step(), som ikke rører hverken Spotify eller nettet og derfor kan testes.

/** Beslutter, hvad der skal ske nu. m er hukommelsen mellem kaldene, p er Spotifys tilstand. */
function step(s, p, m, now) {
  var e = s.entry, out = []
  if (!e || s.event.paused) {
    if (m.on) { out.push({ do: 'pause' }, { do: 'report', act: 'pause' }, { do: 'say', text: s.event.paused ? 'Pause' : 'Musikken er stoppet' }); m.on = false }
    if (!e) m.id = null
    return out
  }
  if (e.id !== m.id) {
    m.id = e.id; m.real = null; m.at = now; m.tries = 0
    var hit = /open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/([A-Za-z0-9]{22})/.exec((e.track && e.track.link) || '')
    m.uri = hit ? 'spotify:track:' + hit[1] : null
    if (e.phase === 'done') { m.uri = null; return out } // startet midt i det hele
    if (!m.uri) {
      if (m.on) out.push({ do: 'pause' })
      m.on = false
      out.push({ do: 'say', text: 'Sang ' + e.number + ' mangler et Spotify-link. Find den fra DJ-siden.' })
      return out
    }
    m.on = true
    out.push({ do: 'play', uri: m.uri }, { do: 'report', act: 'play' }, { do: 'say', text: 'Sang ' + e.number + ' spiller' })
    return out
  }
  if (!m.uri) return out
  if (!m.on) { m.on = true; m.at = now; out.push({ do: 'resume' }, { do: 'report', act: 'resume' }, { do: 'say', text: 'Fortsætter' }); return out }
  if (now - m.at < 4000) return out
  if (!p.playing && !m.real) {
    if (m.tries < 3) { m.tries++; m.at = now; out.push({ do: 'play', uri: m.uri }) }
    else if (m.tries === 3) { m.tries++; out.push({ do: 'say', text: 'Spotify spiller ikke. Åbn Spotify, og tjek, at du er logget ind.' }) }
    return out
  }
  // Spotify kan bytte id'et ud med en anden udgave af samme sang. Derfor huskes det, der faktisk spiller.
  if (!m.real) { m.real = p.id; return out }
  if (p.id !== m.real) { m.at = now; m.real = null; m.tries = 0; out.push({ do: 'play', uri: m.uri }) } // sangen løb ud
  else if (p.playing && p.length > 20 && p.position > p.length - 4) out.push({ do: 'restart' })
  return out
}

/**
 * Starter en sang, uden at nogen ser Spotify. Spotifys egen fejl gør, at "play track" altid henter vinduet frem,
 * også når det er skjult. Derfor lægges et mørkt forhæng over skærmene i et par sekunder, mens Spotify skjules igen,
 * og det program, der var fremme (TV-visningen), hentes tilbage. Al adgang til Mac'en kommer ind som d, så det kan testes.
 */
function playHidden(uri, d) {
  var before = d.front(), up = false
  if (before && before !== d.spotify) d.last = before
  try { d.curtain(true); up = true } catch (e) { d.say('Forhænget virker ikke: ' + e); try { d.curtain(false) } catch (x) { /* der var intet at fjerne */ } }
  try {
    d.play(uri)
    for (var i = 0; i < 25; i++) { d.hide(); d.wait(0.06) }
    for (var k = 0; k < 3; k++) {
      var f = d.front()
      if (f && f !== d.spotify && (!d.last || f === d.last)) break
      d.hide(); if (d.last) d.show(d.last); d.wait(0.9)
    }
  } finally { if (up) d.curtain(false) }
  return d.front()
}

function run(argv) {
  var API = 'https://abgzvmpyturdzyuocakg.supabase.co/rest/v1/rpc/', KEY = 'sb_publishable_ThlFm0ukfqKKVkJSDuNQ6g_9HEmqx8r'
  var key = String(argv[0] || '')
  if (!/^[A-Za-z0-9_-]{16,100}$/.test(key)) return 'Kommandoen er ikke kopieret helt. Kopiér den igen fra kontrolpanelet.'
  ObjC.import('Cocoa')
  var app = Application.currentApplication(); app.includeStandardAdditions = true
  var say = function (t) { $.NSFileHandle.fileHandleWithStandardOutput.writeData($(t + '\n').dataUsingEncoding($.NSUTF8StringEncoding)) }
  var call = function (fn, body) {
    body.p_token = key
    var t = app.doShellScript("curl -s -m 8 -H 'content-type: application/json' -H 'apikey: " + KEY + "' -d '" + JSON.stringify(body) + "' " + API + fn)
    return t ? JSON.parse(t) : null
  }
  var sp
  try { sp = Application('Spotify') } catch (e) { return 'Spotify-programmet er ikke installeret på denne Mac. Hent det på spotify.com/download, log ind, og prøv igen.' }
  try { if (!sp.running()) { sp.launch(); delay(4) } sp.playerState() } catch (e) {
    return 'Kan ikke styre Spotify. Åbn Spotify-appen. Har du sagt nej til, at Terminal må styre den, så slå det til i Systemindstillinger > Anonymitet & sikkerhed > Automatisering.'
  }
  var curtains = []
  var desk = {
    spotify: 'com.spotify.client', last: null, say: say,
    play: function (uri) { app.doShellScript("osascript -e 'tell application \"Spotify\" to play track \"" + uri + "\"' >/dev/null 2>&1 &") }, // venter ikke, så Spotify kan skjules med det samme
    wait: function (s) { $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(s)) },
    front: function () { try { return (/"([^"]+)"\s*$/.exec(app.doShellScript('lsappinfo info -only bundleid "$(lsappinfo front)"')) || [])[1] || null } catch (e) { return null } },
    hide: function () { try { var l = $.NSRunningApplication.runningApplicationsWithBundleIdentifier('com.spotify.client'); if (Number(l.count) > 0) l.objectAtIndex(0).hide } catch (e) { /* prøves igen om lidt */ } },
    show: function (id) { try { if (/^[\w.-]+$/.test(id)) app.doShellScript('open -b ' + id) } catch (e) { /* så må man selv klikke */ } },
    curtain: function (on) {
      if (!on) { curtains.forEach(function (w) { w.orderOut($()) }); curtains = []; desk.wait(0.05); return }
      var a = $.NSApplication.sharedApplication; a.setActivationPolicy(1)
      var ss = $.NSScreen.screens, n = Number(ss.count)
      for (var i = 0; i < n; i++) {
        // Er TV'et sin egen skærm, ligger quizzen dér, og så dækkes kun Mac'ens skærm
        if (n > 1 && !/MacBook|Built-in|Indbygget|Retina/i.test(String(ObjC.unwrap(ss.objectAtIndex(i).localizedName)))) continue
        var w = $.NSPanel.alloc.initWithContentRectStyleMaskBackingDefer(ss.objectAtIndex(i).frame, 128, 2, false)
        w.releasedWhenClosed = false; w.hidesOnDeactivate = false; w.ignoresMouseEvents = true
        w.backgroundColor = $.NSColor.colorWithSRGBRedGreenBlueAlpha(0.047, 0.071, 0.188, 1)
        w.level = 1000 // over alt andet, også fuld skærm
        w.collectionBehavior = 1 | 16 | 64 | 256 // alle skriveborde, står stille, ikke i Cmd+Tab, også over fuld skærm
        curtains.push(w); w.orderFrontRegardless
      }
      desk.wait(0.15)
    },
  }
  desk.hide()
  try { say('Skærme: ' + Number($.NSScreen.screens.count) + ', fremme: ' + desk.front()) } catch (e) { say('Skærme ukendt: ' + e) }
  say('Klar. Lad dette vindue være åbent. Stop med Ctrl+C.')
  var m = {}, bad = 0
  for (;;) {
    try {
      var s = call('dj_state', { p_mac: true })
      if (s && s.message) return s.message === 'NO_EVENT' ? 'Nøglen passer ikke. Kopiér kommandoen igen fra kontrolpanelet.' : 'Serveren svarede med en fejl. Prøv igen.'
      if (bad > 2) say('Forbindelsen er tilbage')
      bad = 0
      var p = { playing: sp.playerState() === 'playing', id: null, position: 0, length: 0 }
      try { p.id = sp.currentTrack.id(); p.position = sp.playerPosition(); p.length = sp.currentTrack.duration() / 1000 } catch (e) { /* intet nummer valgt endnu */ }
      step(s, p, m, Date.now()).forEach(function (x) {
        if (x.do === 'play') { var f = playHidden(x.uri, desk); if (f === desk.spotify) say('Spotify står stadig fremme. Tryk Cmd og H.'); else say('Fremme på skærmen: ' + (f || 'ukendt')) }
        else if (x.do === 'pause') sp.pause()
        else if (x.do === 'resume') sp.play()
        else if (x.do === 'restart') sp.playerPosition = 0
        else if (x.do === 'report') { try { call('dj_music', { p_action: x.act }) } catch (e) { /* kun til pladen på TV */ } }
        else say(x.text)
      })
    } catch (e) { if (++bad === 3) say('Ingen forbindelse lige nu. Prøver igen.') }
    delay(1)
  }
}
