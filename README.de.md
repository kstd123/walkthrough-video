<div align="center">
<a name="readme-top"></a>

# <img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/v2/mark.svg" alt="" width="34" align="absmiddle"> walkthrough-video

**Ein Satz. Eine Produktdemo wie im Kino.**<br>
Automatische Bedienung, intelligente Kameraführung, präzise Untertitel und realistische Soundeffekte.<br>
Ob im Web oder in der App, die KI führt dein Produkt vor und die Kamera setzt es in Szene.

[![Stabile Version V5.0.0 · WebCodecs](https://img.shields.io/badge/V5.0.0-WebCodecs-6554EF)](#install)
[![WebCodecs CI](https://github.com/kstd123/walkthrough-video/actions/workflows/webcodecs.yml/badge.svg?branch=main)](https://github.com/kstd123/walkthrough-video/actions/workflows/webcodecs.yml)
[![MIT](https://img.shields.io/badge/license-MIT-23976A)](LICENSE)

**[Live-Galerie](https://kstd123.github.io/walkthrough-video/)**　·　[Demos](#showcase)　·　[Installieren](#installation)　·　[Dokumentation](#dokumentation)<br>
<sub>[English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · **Deutsch**</sub>

<a href="examples/source-tutorial/README.md#de">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/previews/de-still.webp">
    <img width="100%" src="docs/previews/de.webp" alt="In Lumo eine Aufgabe im Web anlegen und finden. Die Anleitungen für iOS und Android zeigen den Filter für ungelesene Nachrichten.">
  </picture>
</a>

**V4.1 · Webaufnahme (1080p60) und gerätefreie iOS/Android-Quellcode-Demos (4K60)**<br>
**[▶ Live-Galerie mit Ton öffnen](https://kstd123.github.io/walkthrough-video/)**　·　**[▶ 4K60 iOS-Studio-Beispiel (v4.1.0)](https://github.com/kstd123/walkthrough-video/releases/download/v4.1.0/studio-ios-lumo-4k60-en.mp4)**　·　[Alle vier Videos lokal erstellen](examples/source-tutorial/README.md#de)

</div>

<a name="showcase"></a>

## Neu in V5

Nenne eine URL und ein Ziel. Der Agent [zeichnet die Interaktion auf und prüft das Ergebnis](skill/references/production.md). Eine Aufnahme lässt sich in vier Sprachen mit lokaler Sprachausgabe exportieren. [PR-Vorschau](action/README.md) · [100-Punkte-Test](docs/benchmark.md)

## Lumo in Aktion

Quer- und Hochformat stammen aus derselben Webaufnahme. Die mobilen Szenen zeigen anhand des Codes in [Swift](examples/mobile/ios/Lumo.swift) und [Java](examples/mobile/android/LumoActivity.java), wie der Filter ungelesene Nachrichten anzeigt.

**Export** · Web in 1080p60 aus einer Aufnahme mit variabler Bildrate · Mobil in 4K60 aus dem Quellcode · Die stumme Vorschau oben läuft mit 10 fps.

<details>
<summary><b>Videoarchiv · V2 · Lumo und sechs Web-Apps</b></summary>

[![Eine Aufgabe in Lumo anlegen und finden. Die Kamera folgt denselben Klicks im Quer- und Hochformat.](https://raw.githubusercontent.com/kstd123/walkthrough-video/1a6c365b917eb48251082a3a2156282a893cb543/lumo/de/lumo.webp)](https://raw.githubusercontent.com/kstd123/walkthrough-video/1a6c365b917eb48251082a3a2156282a893cb543/lumo/de/lumo-16x9.mp4)

**[▶ Querformat 16:9](https://raw.githubusercontent.com/kstd123/walkthrough-video/1a6c365b917eb48251082a3a2156282a893cb543/lumo/de/lumo-16x9.mp4)**　·　**[▶ Hochformat 9:16](https://raw.githubusercontent.com/kstd123/walkthrough-video/1a6c365b917eb48251082a3a2156282a893cb543/lumo/de/lumo-9x16.mp4)**<br>
<sub>V2 · Lumo Tasks · Eine Aufnahme · 18 s · 1080p60 mit Ton</sub>

Sechs Web-Apps, mit V2 im nativen Modus in 1080p60 aufgenommen. Klicke auf eine Vorschau für das ganze Video mit Ton.

<table>
  <tr>
    <td align="center" valign="top" width="50%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/02-grafana-play.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/02-grafana-play.webp" alt="Zeitraum ändern"><br><b>▶ Grafana Play</b></a><br>
      <sub>Zeitraum ändern · 0:19</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/04-excalidraw-whiteboard.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/04-excalidraw-whiteboard.webp" alt="Formen verbinden"><br><b>▶ Excalidraw</b></a><br>
      <sub>Formen verbinden · 0:28</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/03-hoppscotch-api.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/03-hoppscotch-api.webp" alt="JSON prüfen"><br><b>▶ Hoppscotch</b></a><br>
      <sub>JSON prüfen · 0:18</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/01-plausible-analytics.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/01-plausible-analytics.webp" alt="Quellen filtern"><br><b>▶ Plausible</b></a><br>
      <sub>Quellen filtern · 0:20</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/05-github-issues.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/05-github-issues.webp" alt="Issue suchen"><br><b>▶ GitHub Issues</b></a><br>
      <sub>Issue suchen · 0:20</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <a href="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/06-tailwind-play.mp4"><img src="https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/saas/previews/06-tailwind-play.webp" alt="Button gestalten"><br><b>▶ Tailwind Play</b></a><br>
      <sub>Button gestalten · 0:23</sub>
    </td>
  </tr>
</table>

</details>

<a name="six-templates-one-capture"></a><a name="sechs-templates-eine-aufnahme"></a>
<details>
<summary><b>Eine Aufnahme, sechs Vorlagen · V2 · 60 fps</b></summary>

[![Dieselbe Aufgabe in Lumo mit sechs V2-Vorlagen im Querformat, Hochformat und Quadrat. Zum Vergrößern anklicken.](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/previews/templates.webp)](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/contact-sheet.png)

**16:9**　[Keynote Minimal](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/keynote-minimal_16x9.mp4) · [Gradient Launch](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/gradient-launch_16x9.mp4) · [Dark Devtool](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/dark-devtool_16x9.mp4) · [Editorial Warm](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/editorial-warm_16x9.mp4) · [Material Light](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/material-light_16x9.mp4)<br>
**9:16**　[Social Vertical](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/social-vertical_9x16.mp4)<br>
**1:1**　[Keynote Minimal](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/aspects/keynote-minimal_1x1.mp4) · [Gradient Launch](https://raw.githubusercontent.com/kstd123/walkthrough-video/919d3dded992a58a0702e61a89eedc636170c989/showcase/aspects/gradient-launch_1x1.mp4)

</details>

<a name="quick-start"></a><a name="schnellstart"></a><a name="install"></a>

## Installation

Mit Node.js 22.20+, npm und Git genügt ein Befehl. Beim ersten Start lädt der Skill die CLI von [GitHub Releases](https://github.com/kstd123/walkthrough-video/releases/tag/v5.0.0), prüft sie und speichert sie lokal.

```sh
npx --yes skills@1.12.2 add kstd123/walkthrough-video
```

Wähle Codex, Claude Code oder Cursor. **Global** aktiviert den Skill projektübergreifend. Probiere die Lumo-Demo in einer neuen Sitzung aus.

<details>
<summary>Aus dem Quellcode installieren oder ohne Agent testen</summary>

Ohne Node entpacke das [Skill-ZIP](https://github.com/kstd123/walkthrough-video/releases/download/v5.0.0/walkthrough-video-skill-5.0.0.zip) und führe unter macOS oder Linux `sh install.command` aus, unter Windows `.\walkthrough.cmd --install-skill`. Der Starter lädt eine portable Node-Version und prüft ihren Hash.

```sh
git clone --depth 1 --branch v5.0.0 https://github.com/kstd123/walkthrough-video.git
cd walkthrough-video
npm ci --ignore-scripts
npm run build
npm run link:skill
```

</details>

> Nimm mit `$walkthrough-video` eine Demo von Lumo Tasks im Quer- und Hochformat auf. Füge Maus- und Tastaturgeräusche hinzu.

**Mit deiner eigenen App** · „Öffne mit `$walkthrough-video` die Seite `http://localhost:3000`, lege die Aufgabe ‚Produktstart‘ an und suche sie anschließend.“

Um nur die CLI auszuprobieren, führe die Befehle bis einschließlich `npm run build` aus und starte die [Demo im Terminal](#more-commands).

## Studio · V4

> Erstelle mit `$walkthrough-video` aus der letzten Änderung an der mobilen App ein vertikales 4K-Video. Lass die App geschlossen.

[Studio](skill/references/studio.md) rekonstruiert die Bedienung aus dem Git-Diff und dem iOS- oder Android-Code. Nach dem lokalen Build erzeugt `./walkthrough studio "Show this change" --repo PFAD --base HEAD~1 --out out/studio` ein Video mit 60 Bildern pro Sekunde. Dafür brauchst du weder ein Gerät noch einen Emulator. Prüfe das tatsächliche Verhalten in der laufenden App.

Bitte den Agenten in einem Satz um eine [Schritt-für-Schritt-Anleitung](skill/references/tutorial.md). Er rekonstruiert die Ansichten und Aktionen aus dem Quellcode. Die CLI prüft die Verweise und rendert die Simulation.

> **Abgrenzung:** Studio erzeugt eine quellcodebasierte UI-Simulation aus deinen Swift-/Java-Dateien und dem Git-Diff — ideal für schnelle Release-Notes und PR-Demos ohne Xcode oder Emulator. Sie ersetzt keine Laufzeitprüfung; nutze dafür die Simulator-Aufnahme unten.

## Mobile Apps

Prüfe die Testumgebung im entpackten ZIP mit `./walkthrough mobile doctor`. Der Agent erkennt Änderungen im Git-Diff und prüft das Ergebnis in der Test-App. Der iOS-Simulator mit Xcode und der Android-Emulator mit ADB wurden getestet. Die Prüfung auf physischen Geräten steht noch aus. [Anleitung auf Englisch](skill/references/mobile.md)

## Funktionen

<table>
  <tr>
    <td valign="top" width="50%"><b>🎯 Kamerafahrt</b><br>Die Kamera fährt vom Button zum Formular und bleibt nach dem Speichern auf der neuen Aufgabe.</td>
    <td valign="top" width="50%"><b>🎧 Synchroner Ton</b><br>Lange Pausen werden gekürzt. Mausklicks und die Anschläge einer Topre-Tastatur passen zur Eingabe.</td>
  </tr>
  <tr>
    <td valign="top" width="50%"><b>📐 Drei Formate</b><br>Wähle aus sechs Vorlagen und exportiere die Aufnahme im Querformat, als Quadrat oder im Hochformat.</td>
    <td valign="top" width="50%"><b>✂️ Lokal schneiden</b><br>Ändere Untertitel, Zoom und Timing in der Vorschau. Exportiere das Video ohne neue Aufnahme.</td>
  </tr>
</table>

## Aufnahmemodi

**Eine URL genügt** · Führe im gebauten Entwicklungsstand `./walkthrough "https://example.org/product"` mit deiner öffentlichen Produkt-URL aus. Die CLI wählt eine schreibgeschützte Interaktion, probt sie, nimmt sie auf und prüft das sichtbare Ergebnis. [Ablauf und Grenzen](docs/url-walkthrough.md).

Beide Modi verwenden ein separates Browserprofil. `auto` kann vor der ersten Aktion auf den Standardmodus wechseln.

| Modus | Standardausgabe und Voraussetzungen |
| --- | --- |
| `standard` | **1080p30** · Browser im Hintergrund. Keine Freigabe für die Bildschirmaufnahme nötig. |
| `native` | **1080p60** · Eigenes Fenster unter macOS 15+ oder Windows x64. Erfordert das passende Aufnahmemodul, Grafikunterstützung, ein aktives Display und die Aufnahmeberechtigung. Das Modul muss [aus dem Quellcode gebaut werden](packages/NATIVE.md). |

Die verfügbaren Codecs hängen vom Browser ab. Fehlt H.264 oder AAC für MP4, kann der automatische Export auf WebM mit Opus wechseln. Nutze Testdaten und prüfe das Video vor dem Teilen. Halte die Aufnahmedaten und den Offline-Editor privat.

## Dokumentation

<a name="more-commands"></a><a name="weitere-befehle"></a>
<details>
<summary><b>Demo im Terminal aufnehmen und die Vorlage wechseln</b></summary>

```sh
node packages/cli/dist/cli.mjs demo --mode standard --sfx --aspect 16:9,9:16 --out out/lumo
```

In `out/lumo` findest du das Video und den eigenständigen HTML-Editor. Probiere mit derselben Aufnahme eine andere Vorlage im quadratischen Format aus.

```sh
node packages/cli/dist/cli.mjs edit out/lumo/timeline.edit.json --template keynote-minimal --sfx --aspect 1:1 --out out/revised
```

</details>

[Anleitung (Englisch)](skill/references/guide.md) · [Storyboard](skill/references/storyboard.md) · [PR-Action](action/README.md) · [Quellcode der Galerie](docs/index.html) · [MCP](docs/architecture.md#mcp-over-stdio) · [Docker](docker/README.md) · [SKILL.md](skill/SKILL.md)

---

<div align="center">

[MIT](LICENSE) · [Tonquellen](packages/cli/assets/sfx/NOTICE) · [↑ Nach oben](#readme-top)

</div>
