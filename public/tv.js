// Viser quizzen på TV'et fra en Mac, uden at man skal flytte vinduer. Bruges af startfilen (scripts/start-musik.sh).
//   osascript -l JavaScript public/tv.js skaerme          skriver "to", hvis TV'et er en selvstændig skærm, ellers "en"
//   osascript -l JavaScript public/tv.js chrome <adresse> åbner siden i et Chrome-vindue på TV'et (reserve)
//   osascript -l JavaScript public/tv.js vis <adresse>    lægger siden hen over hele TV'et, til processen stoppes
// Siden ligger oven på alle andre vinduer på TV'et, så hverken Spotify eller beskeder kan ses dér.

/** Vælger TV'et: den første skærm, der ikke er Mac'ens egen. Er der kun én skærm, er TV'et en kopi eller ikke tilsluttet. */
function pickTv(screens) {
  if (screens.length < 2) return -1
  for (var i = 0; i < screens.length; i++) if (!screens[i].builtin) return i
  return screens.length - 1
}

function run(argv) {
  ObjC.import('Cocoa'); ObjC.import('CoreGraphics'); ObjC.import('WebKit')
  var say = function (t) { $.NSFileHandle.fileHandleWithStandardOutput.writeData($(t + '\n').dataUsingEncoding($.NSUTF8StringEncoding)) }
  var a = $.NSApplication.sharedApplication; a.setActivationPolicy(1)
  var list = function () {
    var ss = $.NSScreen.screens, out = []
    for (var i = 0; i < Number(ss.count); i++) {
      var s = ss.objectAtIndex(i), name = '', builtin = false
      try { name = String(ObjC.unwrap(s.localizedName)) } catch (e) { /* kun til loggen */ }
      try { var id = Number(ObjC.unwrap(s.deviceDescription.objectForKey($('NSScreenNumber')))); if (id > 0) builtin = !!Number($.CGDisplayIsBuiltin(id)) } catch (e) { /* så afgør navnet det */ }
      builtin = builtin || /MacBook|Built-in|Indbygget|Retina/i.test(name)
      out.push({ screen: s, name: name, builtin: builtin })
    }
    return out
  }
  if (argv[0] === 'skaerme') return pickTv(list()) < 0 ? 'en' : 'to'

  var url = String(argv[1] || '')
  if (!/^https:\/\/[\w.-]+\/[\w./#-]+$/.test(url)) { say('TV-FEJL: adressen mangler'); return }
  var win = null, web = null, shown = '', good = false, seen = '', bad = 0, given = false, tv = null
  var load = function () { web.loadRequest($.NSURLRequest.requestWithURL($.NSURL.URLWithString(url))) }
  // Siden skriver selv hvert sekund i sin titel, om den er synlig, om scenen er tonet ind, og om der er tekst på den.
  // Går indtoningen i stå, slås den fra. (Kald til siden med svar tilbage får osascript til at gå ned, så det bruges ikke.)
  var probe = "(function(){var n=0;setInterval(function(){var d=document,s=d.querySelector('.tv>div'),o=s?getComputedStyle(s).opacity:'-';d.title='Q|'+d.visibilityState+'|'+o+'|'+(d.body.innerText.trim().length>20?'tekst':'tom');if(s&&o!=='1'&&++n===5){var c=d.createElement('style');c.textContent='.tv>div,.tv .rev,.tv-person{animation:none!important;opacity:1!important;transform:none!important}';d.head.appendChild(c)}},1000)})()"
  var make = function (f) {
    win = $.NSPanel.alloc.initWithContentRectStyleMaskBackingDefer(f, 128, 2, false)
    win.releasedWhenClosed = false; win.hidesOnDeactivate = false; win.ignoresMouseEvents = true
    win.backgroundColor = $.NSColor.colorWithSRGBRedGreenBlueAlpha(0.047, 0.071, 0.188, 1)
    win.level = 1001 // over alt andet på TV'et
    win.collectionBehavior = 1 | 16 | 64 | 256
    var c = $.WKWebViewConfiguration.alloc.init
    // Mac'en må ikke sætte siden på pause, fordi ingen har klikket på den
    try { if (c.preferences.respondsToSelector('setInactiveSchedulingPolicy:')) c.preferences.inactiveSchedulingPolicy = 2 } catch (e) { say('pause 1: ' + e) }
    c.userContentController.addUserScript($.WKUserScript.alloc.initWithSourceInjectionTimeForMainFrameOnly($(probe), 1, true))
    web = $.WKWebView.alloc.initWithFrameConfiguration($.NSMakeRect(0, 0, f.size.width, f.size.height), c)
    try { if (web.respondsToSelector('_setWindowOcclusionDetectionEnabled:')) web.setValueForKey($(false), $('windowOcclusionDetectionEnabled')) } catch (e) { say('pause 2: ' + e) }
    web.autoresizingMask = 18
    win.contentView.addSubview(web); load()
  }
  // Reserve: et Chrome-vindue uden faner hen over TV'et. TV'et må aldrig stå tomt.
  var chrome = function () {
    given = true; if (win) win.orderOut($())
    var f = tv.frame, top = $.NSScreen.screens.objectAtIndex(0).frame.size.height, y = top - f.origin.y - f.size.height
    var app = Application.currentApplication(); app.includeStandardAdditions = true
    app.doShellScript('open -na "Google Chrome" --args --user-data-dir="$HOME/Library/Application Support/Soundtrack-TV" --no-first-run --no-default-browser-check --start-fullscreen --window-position=' + Math.round(f.origin.x) + ',' + Math.round(y) + ' --window-size=' + Math.round(f.size.width) + ',' + Math.round(f.size.height) + " '--app=" + url + "'")
    say('Reserve: quizzen er åbnet i Chrome på TV’et')
  }
  if (argv[0] === 'chrome') { var k = list(), at = pickTv(k); if (at < 0) return 'Intet TV'; tv = k[at].screen; chrome(); return }
  var tick = function () {
    if (given) return
    var l = list(), i = pickTv(l)
    if (i < 0) { if (win && shown) { win.orderOut($()); shown = ''; say('TV’et er væk. Quizzen kommer tilbage, når det er tilsluttet igen.') } return }
    tv = l[i].screen
    var f = tv.frame, key = [f.origin.x, f.origin.y, f.size.width, f.size.height].join()
    if (!win) make(f)
    if (key !== shown) { win.setFrameDisplay(f, true); win.orderFrontRegardless; shown = key; say('TV: ' + l[i].name + ' ' + f.size.width + ' x ' + f.size.height) }
    var q = String(ObjC.unwrap(web.title) || '')
    if (q !== seen) { seen = q; say('Side: ' + q) }
    var now = /^Q\|visible\|1\|tekst$/.test(q)
    if (now && !good) say('Quizzen kan ses på TV’et')
    good = now; bad = now ? 0 : bad + 1
    if (bad === 12) { say('Henter siden igen'); load() }
    if (bad === 25) { chrome(); return }
  }
  // En rigtig programløkke er nødvendig: uden den tror Mac'en, at vinduet er skjult, og siden går i stå.
  ObjC.registerSubclass({ name: 'QuizTick', methods: { 'tick:': { types: ['void', ['id']], implementation: function () { try { tick() } catch (e) { say('TV-FEJL: ' + e); if (win && !given) { try { chrome() } catch (x) { say('TV-FEJL: ' + x); win.orderOut($()) } } given = true } } } } })
  $.NSTimer.scheduledTimerWithTimeIntervalTargetSelectorUserInfoRepeats(1, $.QuizTick.alloc.init, 'tick:', $(), true)
  a.run
}
