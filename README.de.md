<div align="center">

[English](README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md) | **Deutsch**

# walkthrough-video

**Gib ihm eine URL und einen Satz. Erhalte ein fertiges, veröffentlichungsreifes Produkt-Demo-Video.**<br>Aufgenommen von deiner echten App in einem echten Browser, fertiggestellt wie ein Launch-Film großer Tech-Unternehmen.<br>Wenn sich die UI ändert, einmal erneut ausführen und das Video wird aktualisiert.

[![License: MIT](https://img.shields.io/github/license/kstd123/walkthrough-video)](LICENSE) [![GitHub stars](https://img.shields.io/github/stars/kstd123/walkthrough-video?style=flat)](https://github.com/kstd123/walkthrough-video/stargazers) [![Claude Code skill](https://img.shields.io/badge/Claude%20Code-Agent%20Skill-D97757)](SKILL.md) [![Cursor skill](https://img.shields.io/badge/Cursor-Agent%20Skill-000000)](SKILL.md) [![Playwright](https://img.shields.io/badge/Playwright-Chromium-2EAD33)](https://playwright.dev/)

[![Hoppscotch demo video made with walkthrough-video](showcase/hero/hoppscotch-hero.gif)](showcase/saas/03-hoppscotch-api.mp4)

<sub>Hoppscotch, von der Live-Website aufgenommen und mit dem Template <code>gradient-launch</code> fertiggestellt. <a href="showcase/saas/03-hoppscotch-api.mp4">Das 1080p-MP4 mit Ton ansehen ↗</a></sub>

</div>

```bash
# Install into your AI coding tool: the CLI lets you pick Codex, Claude Code, Cursor and more
npx skills add kstd123/walkthrough-video

# Set up the installed skill (path shown by the installer, e.g. .agents/skills/walkthrough-video)
cd .agents/skills/walkthrough-video && npm install && npx playwright install chromium
node scripts/cli.mjs auto --url http://127.0.0.1:3000 --task "Create a new task and search for launch"
```

**Inhalt:** [Schnellstart](#schnellstart) · [Showcase](#showcase) · [Sechs Templates](#sechs-templates-eine-aufnahme) · [Funktionen](#funktionen) · [Installation](#installation) · [Weitere Befehle](#weitere-befehle) · [Dokumentation](#dokumentation)

## Schnellstart

**1. Eine URL + ein Satz → ein fertiges Video**

```bash
node scripts/cli.mjs auto --url http://127.0.0.1:3000 --task "Create a new task and search for launch" \
  --serve "npm run dev" --template gradient-launch --out out/auto
```

`auto` liest den Satz (Englisch oder Chinesisch), gleicht ihn mit den auf der Seite sichtbaren Buttons, Eingabefeldern und Links ab, schreibt `storyboard.json`, nimmt den Ablauf in Chromium auf und rendert das MP4. Ladebildschirme, Wartezeiten auf das Netzwerk und Leerlaufpausen werden automatisch beschleunigt (`--no-trim` behält das ursprüngliche Tempo bei). Mit `--plan-only` kannst du das Storyboard vor der Aufnahme prüfen.

**2. Die UI hat sich geändert? Einmal erneut ausführen, um das Video zu aktualisieren**

```bash
node scripts/cli.mjs rerun out/auto/storyboard.json --out out/auto
```

`rerun` nimmt die App mit demselben Storyboard erneut auf und rendert ein neues Video, wobei alle Änderungen an Untertiteln, Zooms, Karten oder Branding erhalten bleiben. Wenn ein Schritt nicht mehr funktioniert (zum Beispiel weil ein Selektor umbenannt wurde), listet es die fehlgeschlagenen Schritte auf und beendet sich mit Exit-Code 2.

**3. Dieselbe Aufnahme, ein anderer Look**

```bash
node scripts/cli.mjs render --capture out/auto/capture --template social-vertical --aspect 9:16 --out out/auto
```

> `auto` plant per Schlüsselwort- und Label-Abgleich, nicht mit einem LLM. Es braucht daher keinen API-Key und läuft lokal. Bei ungewöhnlichen Formulierungen kann ein Schritt als `"uncertain": true` markiert bleiben, sodass du oder dein Agent ihn korrigieren müsst, und automatisch erzeugte Untertitel sind schlichte Entwürfe, die es sich lohnt, als Produktvorteile neu zu formulieren. Details: [references/p0-auto-trim.md](references/p0-auto-trim.md).

Oder frag einfach deinen Coding-Agenten: *„Verwende walkthrough-video, um ein Demo-Video meiner App zu erstellen: eine neue Aufgabe anlegen und nach launch suchen.“*

## Showcase

Sechs Promo-Walkthroughs bekannter, öffentlich zugänglicher Produkte, jeweils von der echten Website aufgenommen und als 1920×1080-MP4 fertiggestellt, mit `--polish`-Kamerabewegungen und Milchglas-Fensterrahmen, Mausklick-Geräuschen und Tippgeräuschen einer Topre-Tastatur. Die Vorschauen unten sind stumme GIFs; klicke auf eine, um das vollständige Video mit Ton zu öffnen.

<table>
  <tr>
    <td align="center" width="50%"><a href="showcase/saas/01-plausible-analytics.mp4"><img src="showcase/saas/previews/01-plausible-analytics.gif" alt="Plausible Analytics walkthrough"></a><br><b><a href="https://plausible.io/plausible.io">Plausible Analytics</a></b> · <code>keynote-minimal</code><br><sub>Zeitraum wechseln, nach Quelle filtern, durch die Kennzahlen scrollen · 15,8 s · <a href="showcase/saas/01-plausible-analytics.mp4">MP4</a></sub></td>
    <td align="center" width="50%"><a href="showcase/saas/02-grafana-play.mp4"><img src="showcase/saas/previews/02-grafana-play.gif" alt="Grafana Play walkthrough"></a><br><b><a href="https://play.grafana.org/">Grafana Play</a></b> · <code>dark-devtool</code><br><sub>Ein Kubernetes-Dashboard öffnen, den Zeitraum ändern, hovern und scrollen · 15,2 s · <a href="showcase/saas/02-grafana-play.mp4">MP4</a></sub></td>
  </tr>
  <tr>
    <td align="center" width="50%"><a href="showcase/saas/03-hoppscotch-api.mp4"><img src="showcase/saas/previews/03-hoppscotch-api.gif" alt="Hoppscotch walkthrough"></a><br><b><a href="https://hoppscotch.io/">Hoppscotch</a></b> · <code>gradient-launch</code><br><sub>Einen Endpoint eingeben, auf Send klicken, die JSON-Antwort prüfen · 15,9 s · <a href="showcase/saas/03-hoppscotch-api.mp4">MP4</a></sub></td>
    <td align="center" width="50%"><a href="showcase/saas/04-excalidraw-whiteboard.mp4"><img src="showcase/saas/previews/04-excalidraw-whiteboard.gif" alt="Excalidraw walkthrough"></a><br><b><a href="https://excalidraw.com/">Excalidraw</a></b> · <code>editorial-warm</code><br><sub>Zwei Boxen zeichnen und beschriften, mit einem Pfeil verbinden, herauszoomen · 24,8 s · <a href="showcase/saas/04-excalidraw-whiteboard.mp4">MP4</a></sub></td>
  </tr>
  <tr>
    <td align="center" width="50%"><a href="showcase/saas/05-github-issues.mp4"><img src="showcase/saas/previews/05-github-issues.gif" alt="Next.js GitHub Issues walkthrough"></a><br><b><a href="https://github.com/vercel/next.js/issues">Next.js GitHub Issues</a></b> · <code>material-light</code><br><sub>Issues durchsuchen, eines öffnen, durch die Diskussion scrollen · 15,3 s · <a href="showcase/saas/05-github-issues.mp4">MP4</a></sub></td>
    <td align="center" width="50%"><a href="showcase/saas/06-tailwind-play.mp4"><img src="showcase/saas/previews/06-tailwind-play.gif" alt="Tailwind Play walkthrough"></a><br><b><a href="https://play.tailwindcss.com/">Tailwind Play</a></b> · <code>gradient-launch</code><br><sub>Tailwind-HTML eingeben, während die Live-Vorschau eine Karte aufbaut · 22,0 s · <a href="showcase/saas/06-tailwind-play.mp4">MP4</a></sub></td>
  </tr>
</table>

## Sechs Templates, eine Aufnahme

Alle Clips unten stammen aus **einer einzigen** Aufnahme der mitgelieferten Beispiel-App [`examples/lumo-tasks`](examples/lumo-tasks), die mit sechs Templates und in drei Seitenverhältnissen neu gerendert wurde. Jedes Template bildet die *Stilsprache* bekannter Launch-Videos nach; es werden keine Marken-Assets, Logos oder Filmaufnahmen kopiert.

![One capture, six launch-film templates](showcase/contact-sheet.png)

| Template | Stilsprache | Vorschau | MP4 |
| --- | --- | --- | --- |
| `keynote-minimal` | Schwarze Leere, ein Motiv, zurückhaltende Überschrift, Untertitel als Captions | <img src="showcase/previews/keynote-minimal_16x9.gif" width="400" alt="keynote-minimal"> | [16:9](showcase/keynote-minimal_16x9.mp4) · [1:1](showcase/aspects/keynote-minimal_1x1.mp4) |
| `gradient-launch` | Animierter Mesh-Gradient, schwebendes Browserfenster, kräftige Überschrift | <img src="showcase/previews/gradient-launch_16x9.gif" width="400" alt="gradient-launch"> | [16:9](showcase/gradient-launch_16x9.mp4) · [1:1](showcase/aspects/gradient-launch_1x1.mp4) |
| `dark-devtool` | Fast schwarzes Raster, dunkler Browserrahmen, Captions in Monospace, Ziel-Hervorhebung | <img src="showcase/previews/dark-devtool_16x9.gif" width="400" alt="dark-devtool"> | [16:9](showcase/dark-devtool_16x9.mp4) |
| `material-light` | Heller, getönter Hintergrund, abgerundeter Rahmen, helle Caption-Pillen | <img src="showcase/previews/material-light_16x9.gif" width="400" alt="material-light"> | [16:9](showcase/material-light_16x9.mp4) |
| `editorial-warm` | Warmes Papier, Serifen-Überschrift, ruhiges Tempo | <img src="showcase/previews/editorial-warm_16x9.gif" width="400" alt="editorial-warm"> | [16:9](showcase/editorial-warm_16x9.mp4) |
| `social-vertical` | 9:16, Hook-Captions in Akzent-Pillen, prägnante Zooms | <img src="showcase/previews/social-vertical_9x16.gif" width="200" alt="social-vertical"> | [9:16](showcase/social-vertical_9x16.mp4) |

## Funktionen

- 🗣️ **URL + ein Satz.** `auto` plant die Schritte aus einem Satz, nimmt auf und rendert. Kein Storyboard, das von Hand geschrieben werden muss.
- 🔁 **Erneut ausführen nach UI-Änderungen.** Ein Befehl nimmt erneut auf und aktualisiert das Video, wobei deine Änderungen an Untertiteln und Zooms erhalten bleiben.
- ⏩ **Smart Trim.** Ladebildschirme, Wartezeiten auf das Netzwerk und Leerlaufpausen werden automatisch beschleunigt; Klicks, Eingaben und Hover laufen in normaler Geschwindigkeit.
- 🎬 **Echtes Produkt, Launch-Film-Finish.** Weicher Cursor, Klick-Wellen, Kamera-Zooms, die das Ergebnis (Dialoge, Listen) ins Bild rücken, Untertitel, Intro- / Kapitel- / Outro-Karten.
- 🎨 **Sechs Templates, drei Seitenverhältnisse.** 16:9, 1:1 und 9:16, dazu GIF und animiertes WebP mit Größenbudget (`--max-size 5MB`), alles aus einer Aufnahme.
- ✨ **Polish.** Federkamera, Kantenschutz, Spotlight auf das aktive Ziel, Milchglas-Fensterrahmen, Untertitel mit hervorgehobenen Schlüsselwörtern, Tipp- und Klickgeräusche.
- 🎵 **Soundtrack.** Optionale generierte Musik mit beat-synchronen Karten und Klicks. Nichts zu lizenzieren.
- 🎙️ **Voice-over.** Aus den Untertiteln erstellter Sprechertext, gesprochen mit edge-tts oder espeak-ng.
- 🌐 **Mehrsprachig.** Untertitel und Karten auf Englisch, Chinesisch, Japanisch und Spanisch aus derselben Aufnahme, mit deinen Übersetzungen oder der eingebauten Phrasenliste.
- 🙈 **Privatsphäre-Unschärfe.** E-Mail-Adressen, Telefonnummern, API-Key-ähnliche Zeichenfolgen, Passwortfelder und markierte Elemente werden automatisch unscharf gemacht.
- 🏷️ **Brand Kit.** Dein Logo, deine Primärfarbe, Schrift und Intro-/Outro-Karten.
- ✏️ **Bearbeiten ohne Neuaufnahme.** Ändere Untertitel, Zooms oder Karten in `timeline.edit.json` und rendere aus der gespeicherten Aufnahme neu.
- 🚀 **Diff → Launch.** `launch` liest einen lokalen git diff, nimmt den neuen Button oder die neue Seite auf und entwirft ein Launch-Paket (Changelog, PR-Text, Social-Media-Posts). Es wird nichts gepostet.
- ⚙️ **GitHub Actions.** Ein Workflow nimmt das Demo-Video bei jedem Push und Pull Request auf und rendert es.
- 🔒 **Lokal und deterministisch.** Playwright + Python + ffmpeg. Kein Cloud-Rendering, keine API-Keys.

## Warum dieses Tool

Die meisten Demo-Video-Skills bleiben bei *„einer Bildschirmaufnahme mit Zooms und Untertiteln“* stehen. Skills für Launch-Videos mit Motion Graphics sehen hochwertig aus, aber sie bauen die UI als Animation nach, statt das echte Produkt zu zeigen.

**walkthrough-video = echte Produktaufnahme × Launch-Film-Finish.** Einmal aufnehmen, dann diese Aufnahme in jedem Template, Seitenverhältnis oder jeder Sprache fertigstellen, ohne die App erneut auszuführen.

## Installation

walkthrough-video ist ein Agent Skill. Installiere es in dem KI-Coding-Tool, das du verwendest, und installiere danach einmal seine Laufzeit-Abhängigkeiten.

### 1. Den Skill zu deinem KI-Coding-Tool hinzufügen

**Mit der skills CLI (empfohlen).** Ein Befehl funktioniert für Codex, Claude Code, Cursor und andere Agenten. Er findet die `SKILL.md` im Stammverzeichnis dieses Repositorys, lässt dich wählen, für welche Tools und ob für dieses Projekt oder global installiert werden soll, und kopiert den gesamten Skill-Ordner:

```bash
npx skills add kstd123/walkthrough-video
```

Um die Abfragen zu überspringen, gib die Tools und den Geltungsbereich selbst an:

```bash
npx skills add kstd123/walkthrough-video -a codex          # Codex, this project
npx skills add kstd123/walkthrough-video -a claude-code    # Claude Code, this project
npx skills add kstd123/walkthrough-video -a cursor         # Cursor, this project
npx skills add kstd123/walkthrough-video -a codex -a claude-code -a cursor   # several tools at once
npx skills add kstd123/walkthrough-video -a claude-code -g # -g installs globally for your user
```

**Manuell.** Klone das gesamte Repository in das Skills-Verzeichnis deines Tools. Der Skill führt die Ordner `scripts/`, `templates/`, `references/`, `examples/` und `assets/` neben `SKILL.md` aus, daher reicht es nicht, nur `SKILL.md` zu kopieren.

```bash
git clone https://github.com/kstd123/walkthrough-video <skills-dir>/walkthrough-video
```

| KI-Coding-Tool | Projekt-Skills-Verzeichnis (`<skills-dir>`) | Globales Skills-Verzeichnis (`<skills-dir>`) |
| --- | --- | --- |
| Codex | `.agents/skills/` | `~/.agents/skills/` |
| Claude Code | `.claude/skills/` | `~/.claude/skills/` |
| Cursor | `.agents/skills/` oder `.cursor/skills/` | `~/.agents/skills/` oder `~/.cursor/skills/` |
| Gemini CLI | `.agents/skills/` oder `.gemini/skills/` | `~/.agents/skills/` oder `~/.gemini/skills/` |
| GitHub Copilot | `.agents/skills/`, `.github/skills/` oder `.claude/skills/` | `~/.agents/skills/` oder `~/.copilot/skills/` |
| OpenCode | `.opencode/skills/`, `.agents/skills/` oder `.claude/skills/` | `~/.config/opencode/skills/`, `~/.agents/skills/` oder `~/.claude/skills/` |

Zum Beispiel für Codex in einem Projekt: `git clone https://github.com/kstd123/walkthrough-video .agents/skills/walkthrough-video`. `.agents/skills/` wird von Codex, Cursor, Gemini CLI, GitHub Copilot und OpenCode gelesen, sodass eine Kopie dort mehrere Tools bedienen kann.

### 2. Die Laufzeit-Abhängigkeiten installieren

Führe diese Befehle im installierten Skill-Ordner aus (zum Beispiel `.agents/skills/walkthrough-video` oder `~/.claude/skills/walkthrough-video`):

```bash
cd <skills-dir>/walkthrough-video
npm install
npx playwright install chromium
pip install numpy pillow      # Python 3.9+
ffmpeg -version               # ffmpeg/ffprobe must be on PATH (macOS: brew install ffmpeg, Debian/Ubuntu: sudo apt install ffmpeg)
```

Erfordert Node.js 18+. Du kannst die CLI auch ohne Agenten direkt aus einem einfachen Klon ausführen. Für Voice-over installiere edge-tts (`uv tool install edge-tts` oder `pip install edge-tts`).

Probiere das mitgelieferte Beispiel aus:

```bash
node scripts/cli.mjs run examples/lumo-tasks/storyboard.json --template keynote-minimal --out out/example --frames
```

## Weitere Befehle

<details>
<summary><b>Mit einem Storyboard beginnen</b></summary>

```bash
# 1. Draft a storyboard by exploring the app
node scripts/cli.mjs explore --url http://127.0.0.1:4173 --serve "npm run dev" --title "My App" --out storyboard.json

# 2. Edit storyboard.json (see references/storyboard.md)

# 3. Record once and render several looks
node scripts/cli.mjs run storyboard.json \
  --template keynote-minimal,gradient-launch,dark-devtool \
  --aspect 16:9 --out demo-out --gif --music --beat-sync --frames

node scripts/cli.mjs templates   # list templates
node scripts/cli.mjs --help      # every command and option
```

</details>

<details>
<summary><b>Polierter Export mit Voice-over, Musik, Branding und GIF</b></summary>

```bash
node scripts/cli.mjs render --capture out/auto/capture --template gradient-launch \
  --polish --spotlight --voice --music --brand examples/brand/brand-kit.json --gif --webp --max-size 5MB --out out/auto/hero

# Same recording, Chinese captions and a Chinese voice (no re-recording)
node scripts/cli.mjs render --capture out/auto/capture --template gradient-launch --lang zh --polish --voice --out out/auto/hero-zh.mp4
```

`--polish` schaltet Federkamera, Kantenschutz, Milchglas-Fensterrahmen, Schlüsselwort-Untertitel und Soundeffekte gemeinsam ein. Die Polish-Optionen sind standardmäßig ausgeschaltet.

</details>

<details>
<summary><b>Untertitel und Zooms ohne Neuaufnahme bearbeiten</b></summary>

Jede Aufnahme schreibt `<out>/timeline.edit.json`, eine bearbeitbare Beschreibung der Untertitel, Zooms und Szenentexte jedes Schritts, der Intro-/Outro-Karten und der globalen Kameraeinstellungen.

```bash
node scripts/cli.mjs edit demo-out/timeline.edit.json --template keynote-minimal --out demo-out
```

Beim erneuten Rendern wird der Browser übersprungen, aber das Rendern der Frames braucht trotzdem Zeit (etwa eine Minute für einen 1080p-Clip). Felder: [references/timeline.md](references/timeline.md).

</details>

<details>
<summary><b>Sprachen, Formate und Privatsphäre-Unschärfe</b></summary>

```bash
# GIF + WebP kept under 5 MB, three languages from one recording
node scripts/cli.mjs render --capture demo-out/capture --gif --webp --max-size 5MB --lang zh,en,ja --out demo-out/langs

# Privacy demo: emails, phone numbers and keys are blurred automatically
node scripts/cli.mjs run examples/lumo-privacy/storyboard.json --out demo-out/privacy
```

Es ist kein Übersetzungsmodell enthalten: Text, der weder von `--translations`, einem `--translate-cmd`-Hook noch von der eingebauten Phrasenliste abgedeckt wird, bleibt in der Ausgangssprache. Siehe [references/distribution.md](references/distribution.md).

</details>

<details>
<summary><b>Brand Kit</b></summary>

```bash
node scripts/cli.mjs run examples/lumo-tasks/storyboard.json --brand examples/brand/brand-kit.json --out demo-out --frames
```

Siehe [examples/brand/brand-kit.json](examples/brand/brand-kit.json) und [references/brand-kit.md](references/brand-kit.md).

</details>

<details>
<summary><b>Einen neuen Button oder eine neue Seite anhand des git diff ankündigen</b></summary>

```bash
node scripts/cli.mjs launch --url http://127.0.0.1:3000 --serve "npm run dev" --repo /path/to/app --diff HEAD~1..HEAD --out launch-out --template gradient-launch --gif
```

`launch` liest einen lokalen Diff (`--diff`, `--base`, `--staged`, `--working` oder `--pr` für einen lokal verfügbaren PR), findet neue Buttons, Dialoge und Seiten, nimmt einen kurzen „What's new“-Clip mit Fokus darauf auf und schreibt `launch-pack.md` mit Changelog, PR-Text, X-Posts (EN + 中文), Social-Media-Entwürfen und einem README-Snippet. Alles läuft lokal und es wird nichts gepostet. Siehe [references/diff-launch.md](references/diff-launch.md).

</details>

<details>
<summary><b>CI: Das Demo-Video aktualisieren, wenn sich die UI ändert</b></summary>

[.github/workflows/demo-video.yml](.github/workflows/demo-video.yml) installiert Node, Chromium, Python und ffmpeg, nimmt das Storyboard auf (`examples/lumo-tasks/storyboard.json`, sofern `STORYBOARD` nicht geändert wird), prüft, ob jeder Schritt erfolgreich war, und lädt das MP4, das Posterbild, die QA-Frames und `timeline.edit.json` als `demo-video`-Artefakt hoch. Es läuft bei Pushes auf `main`, bei Pull Requests und manuell.

</details>

## So funktioniert es

1. **Planen.** `auto` gleicht deinen Satz mit den sichtbaren Labels ab, oder `explore` bzw. du schreibst ein Storyboard.
2. **Aufnehmen** (`scripts/record.mjs`): steuert die App in Chromium, erfasst einen Screencast mit 30 fps in 2-facher Schärfe und schreibt `timeline.json` mit Cursorpositionen, Klicks, Zielbereichen, erkannten Dialogen, Untertiteln und Szenenmarkierungen.
3. **Rendern** (`scripts/render.py`): setzt jeden Ausgabeframe zusammen (Hintergrund, Fensterrahmen, Kamera-Zooms, Cursor und Wellen, Untertitel, Karten, Übergänge), wendet Smart Trim an und kodiert dann mit ffmpeg ein H.264-MP4, optional mit Audio, als GIF oder WebP.

## Einschränkungen

- Nur Web-Apps in Chromium.
- Native `<select>`-Popups und Betriebssystem-Dialoge werden nicht erfasst.
- Die Kamera arbeitet heuristisch; prüfe die QA-Frames.
- Automatische Storyboards sind Entwürfe und müssen geprüft werden.
- `auto` plant per Label-Abgleich, nicht mit einem LLM; bei ungewöhnlichen Formulierungen können Schritte als unsicher markiert bleiben.
- Beim Voice-over bleibt das Bild stehen, bis eine Zeile zu Ende gesprochen ist, daher sind Videos mit Sprecherstimme länger.
- Die Schlüsselwort-Hervorhebung erfolgt für Englisch automatisch; chinesische Untertitel benötigen explizite `keywords`.

## Dokumentation

| Thema | Datei |
| --- | --- |
| Anweisungen für Agenten | [SKILL.md](SKILL.md) |
| URL + ein Satz, Smart Trim, erneutes Ausführen | [references/p0-auto-trim.md](references/p0-auto-trim.md) |
| Storyboard-Format | [references/storyboard.md](references/storyboard.md) |
| Templates | [references/templates.md](references/templates.md) |
| Bearbeitbare Timeline (`edit` / `rerun`) | [references/timeline.md](references/timeline.md) |
| GIF / WebP, Sprachen, Privatsphäre-Unschärfe | [references/distribution.md](references/distribution.md) |
| Brand Kit | [references/brand-kit.md](references/brand-kit.md) |
| Diff → Launch | [references/diff-launch.md](references/diff-launch.md) |

## Lizenz

MIT. Siehe [LICENSE](LICENSE). Sound-Credits: [assets/sfx/NOTICE](assets/sfx/NOTICE).
