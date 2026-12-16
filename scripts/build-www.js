// Copy the static web app into www/ for Capacitor (webDir).
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const www = path.join(root, 'www');
fs.rmSync(www, { recursive: true, force: true });
fs.mkdirSync(path.join(www, 'icons'), { recursive: true });
fs.mkdirSync(path.join(www, 'fonts'), { recursive: true });
for (const f of ['index.html', 'share.html', 'styles.css', 'app.js', 'sw.js', 'manifest.webmanifest']) {
  fs.copyFileSync(path.join(root, f), path.join(www, f));
}
for (const f of fs.readdirSync(path.join(root, 'fonts'))) {
  fs.copyFileSync(path.join(root, 'fonts', f), path.join(www, 'fonts', f));
}
for (const f of fs.readdirSync(path.join(root, 'icons'))) {
  fs.copyFileSync(path.join(root, 'icons', f), path.join(www, 'icons', f));
}
console.log('www/ built');
