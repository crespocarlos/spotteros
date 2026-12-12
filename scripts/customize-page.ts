// The page `npm run customize` serves. Plain HTML with inline script and style: it runs on this computer only and is not part of the app.
// `__TOKEN__` and `"__STATE__"` are replaced by the server (the request token, and the saved settings as JSON).

import { DEFAULT_APP_BG, LIGHT_APP_BG } from '../frontend/theme-config.ts';

export const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Customize your deployment</title>
<style>
  body { font: 16px/1.5 system-ui, sans-serif; margin: 0; background: #f4f5f7; color: #1b1f27; }
  main { max-width: 760px; margin: 0 auto; padding: 24px 16px 64px; display: grid; gap: 24px; }
  h1 { font-size: 1.4rem; margin: 0; }
  p.lead { margin: 0; color: #4a5260; }
  fieldset { border: 1px solid #cfd4dc; border-radius: 8px; padding: 16px; background: #fff; display: grid; gap: 12px; }
  legend { font-weight: 600; padding: 0 6px; }
  label { display: grid; gap: 4px; font-size: .9rem; }
  input[type=text] { font: inherit; padding: 8px; border: 1px solid #98a1b0; border-radius: 6px; }
  .row { display: flex; gap: 8px; align-items: center; }
  .row input[type=color] { width: 48px; height: 40px; padding: 0; border: 1px solid #98a1b0; border-radius: 6px; }
  .hint { color: #5b6472; font-size: .85rem; margin: 0; }
  #preview { border-radius: 12px; padding: 20px; display: grid; gap: 12px; justify-items: start; color: #e5e7eb; }
  #preview.light .card { background: #fff; }
  #preview .card { background: rgba(255,255,255,.07); border-radius: 10px; padding: 12px 16px; width: 100%; box-sizing: border-box; }
  #preview button { font: inherit; font-weight: 600; color: #fff; border: 0; border-radius: 8px; padding: 10px 18px; min-height: 44px; }
  #preview .link { font-weight: 600; }
  #logoPreview { width: 96px; height: 96px; border-radius: 20px; }
  #status { min-height: 1.5em; font-weight: 600; }
  #status.bad { color: #b42318; }
  #status.good { color: #067647; }
  button#save { font: inherit; font-weight: 600; padding: 10px 20px; min-height: 44px; border-radius: 8px; border: 0; background: #1b1f27; color: #fff; }
  button#save:disabled { opacity: .4; }
</style>
</head>
<body>
<main>
  <h1>Customize your deployment</h1>
  <p class="lead">Saving writes <code>instance/spotter.config.json</code> and <code>instance/logo.svg</code>. Rebuild or restart <code>npm run dev</code> to see it in the app: the icons are made from the logo then. This page only runs on this computer.</p>

  <fieldset>
    <legend>Name</legend>
    <label>Name shown in the app (up to 30 characters)<input type="text" id="name" maxlength="30"></label>
    <label>Label under the home-screen icon (up to 12 characters)<input type="text" id="shortName" maxlength="12"></label>
  </fieldset>

  <fieldset>
    <legend>Colours</legend>
    <label>Theme
      <select id="mode"><option value="dark">Dark</option><option value="light">Light</option></select>
    </label>
    <label>Accent: buttons, selected states, links
      <span class="row"><input type="color" id="accentPick" aria-label="Accent colour picker"><input type="text" id="accent" maxlength="7" spellcheck="false" aria-label="Accent as six hex digits"></span>
    </label>
    <label>Background
      <span class="row"><input type="color" id="appBgPick" aria-label="Background colour picker"><input type="text" id="appBg" maxlength="7" spellcheck="false" aria-label="Background as six hex digits"></span>
    </label>
    <p class="hint">Choosing a theme sets its standard background. A custom background should suit the theme (dark enough for the dark theme, light enough for the light one), and the accent should keep white button text readable. The check below uses the same rules as the build: a colour that breaks one is saved as given, with a warning and the nearest colour that passes.</p>
  </fieldset>

  <fieldset>
    <legend>Logo</legend>
    <div class="row"><img id="logoPreview" alt="Your logo on the accent colour"><label>A square SVG (a viewBox with equal width and height)<input type="file" id="logoFile" accept=".svg,image/svg+xml"></label></div>
    <p class="hint">Without a new file the current logo stays. Scripts, embedded images and links to other files are refused.</p>
  </fieldset>

  <div id="preview" aria-label="Preview"><strong id="previewName"></strong><div class="card">A card on your background</div><button type="button" id="previewButton">Start workout</button><span class="link" id="previewLink">A link</span></div>

  <p id="warning" class="hint" role="alert"></p>
  <p id="status" role="status"></p>
  <div><button id="save" type="button" disabled>Save</button></div>
</main>
<script>
(function () {
  var TOKEN = "__TOKEN__";
  var state = "__STATE__";
  var HEX = /^#[0-9a-fA-F]{6}$/;
  var $ = function (id) { return document.getElementById(id); };
  var status = $("status");
  var timer = 0;
  var serial = 0;

  function say(text, kind) { status.textContent = text; status.className = kind || ""; }
  function logoUrl() { return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(state.logo); }
  var BG = { dark: "${DEFAULT_APP_BG}", light: "${LIGHT_APP_BG}" };
  // The hover shade: lighter on the dark theme, darker on the light one (as the build derives it).
  function hover(hex, mode) {
    var out = "#";
    for (var i = 1; i < 7; i += 2) {
      var c = parseInt(hex.slice(i, i + 2), 16);
      out += Math.round(mode === "light" ? c * 0.8 : c + (255 - c) * 0.25).toString(16).padStart(2, "0");
    }
    return out;
  }
  function paint() {
    var light = state.mode === "light";
    $("preview").style.background = HEX.test(state.appBg) ? state.appBg : BG[state.mode];
    $("preview").style.color = light ? "#0f172a" : "#e5e7eb";
    $("preview").className = light ? "light" : "";
    $("previewButton").style.background = HEX.test(state.accent) ? state.accent : "#6366f1";
    $("previewLink").style.color = HEX.test(state.accent) ? hover(state.accent, state.mode) : (light ? "#5052c1" : "#818cf8");
    $("previewName").textContent = state.name;
    $("logoPreview").src = logoUrl();
    $("logoPreview").style.background = HEX.test(state.accent) ? state.accent : "#6366f1";
  }
  function body() { return JSON.stringify({ name: state.name, shortName: state.shortName, accent: state.accent, appBg: state.appBg, mode: state.mode, logo: state.newLogo }); }
  function post(path) {
    return fetch(path, { method: "POST", headers: { "content-type": "application/json", "x-customize-token": TOKEN }, body: body() })
      .then(function (r) { return r.json(); });
  }
  function recheck() {
    $("save").disabled = true;
    say("Checking...");
    var mine = ++serial;
    clearTimeout(timer);
    timer = setTimeout(function () {
      post("/check").then(function (r) {
        if (mine !== serial) return;
        if (r.ok && r.warning) { say(r.warning + ". The build warns and uses it as given: you can still save it.", "bad"); $("save").disabled = false; }
        else if (r.ok) { say("Looks good. Save to write it.", "good"); $("save").disabled = false; }
        else { say(r.error, "bad"); }
      }).catch(function (e) { if (mine === serial) say("Could not reach the server: " + e.message, "bad"); });
    }, 200);
  }
  function changed() { paint(); recheck(); }
  function bindColour(key) {
    var text = $(key), pick = $(key + "Pick");
    text.value = state[key]; pick.value = state[key];
    text.addEventListener("input", function () { state[key] = text.value; if (HEX.test(text.value)) pick.value = text.value; changed(); });
    pick.addEventListener("input", function () { state[key] = pick.value; text.value = pick.value; changed(); });
  }
  ["name", "shortName"].forEach(function (key) {
    $(key).value = state[key];
    $(key).addEventListener("input", function () { state[key] = $(key).value; changed(); });
  });
  $("mode").value = state.mode;
  $("mode").addEventListener("change", function () {
    var before = state.mode;
    state.mode = $("mode").value;
    // A background still at the other theme's standard value moves to this theme's standard value.
    if (state.appBg.toLowerCase() === BG[before]) {
      state.appBg = BG[state.mode];
      $("appBg").value = state.appBg;
      $("appBgPick").value = state.appBg;
    }
    changed();
  });
  bindColour("accent");
  bindColour("appBg");
  $("logoFile").addEventListener("change", function () {
    var file = $("logoFile").files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () { state.newLogo = String(reader.result); state.logo = state.newLogo; changed(); };
    reader.readAsText(file);
  });
  $("save").addEventListener("click", function () {
    $("save").disabled = true;
    say("Saving...");
    post("/save").then(function (r) {
      if (r.ok) { say("Saved: " + r.wrote.join(", ") + ". Commit them with git add -f instance/spotter.config.json instance/logo.svg.", "good"); state.newLogo = undefined; }
      else { say(r.error, "bad"); }
    }).catch(function (e) { say("Could not save: " + e.message, "bad"); });
  });
  if (state.warning) $("warning").textContent = state.warning;
  paint();
  recheck();
})();
</script>
</body>
</html>
`;
