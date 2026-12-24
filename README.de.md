<div align="center">
<a name="readme-top"></a>

# <img src="showcase/v2/mark.svg" alt="" width="34" align="absmiddle"> walkthrough-video

**Mit einem Satz zur Produktdemo.**<br>
Nenne URL und Aufgabe. Dein KI-Agent filmt die Web-App im Quer- und Hochformat.

[![V2 · Apple Silicon](https://img.shields.io/badge/V2-Apple_Silicon-6554EF?logo=apple&logoColor=white)](#install)
[![macOS CI](https://github.com/kstd123/walkthrough-video/actions/workflows/v2-macos.yml/badge.svg?branch=main)](https://github.com/kstd123/walkthrough-video/actions/workflows/v2-macos.yml)
[![MIT](https://img.shields.io/badge/license-MIT-23976A)](LICENSE)

**[Demos](#showcase)**　·　[Installieren](#installation)　·　[Dokumentation](#dokumentation)<br>
<sub>[English](README.md) · [简体中文](README.zh-CN.md) · [日本語](README.ja.md) · **Deutsch**</sub>

[![Eine Aufgabe in Lumo anlegen und finden. Die Kamera folgt denselben Klicks im Quer- und Hochformat.](showcase/v2/lumo.webp)](showcase/v2/lumo-16x9.mp4)

**[▶ Querformat 16:9](showcase/v2/lumo-16x9.mp4)**　·　**[▶ Hochformat 9:16](showcase/v2/lumo-9x16.mp4)**<br>
<sub>V2 · Lumo Tasks · Eine Aufnahme · 18 s · 1080p60 mit Ton</sub>

</div>

<a name="showcase"></a>

## Produktdemos

Sechs Web-Apps, mit V2 im nativen Modus in 1080p60 aufgenommen. Klicke auf eine Vorschau für das ganze Video mit Ton.

<table>
  <tr>
    <td align="center" valign="top" width="50%">
      <a href="showcase/saas/02-grafana-play.mp4"><img src="showcase/saas/previews/02-grafana-play.webp" alt="Zeitraum ändern"><br><b>▶ Grafana Play</b></a><br>
      <sub>Zeitraum ändern · 0:19</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <a href="showcase/saas/04-excalidraw-whiteboard.mp4"><img src="showcase/saas/previews/04-excalidraw-whiteboard.webp" alt="Formen verbinden"><br><b>▶ Excalidraw</b></a><br>
      <sub>Formen verbinden · 0:28</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%">
      <a href="showcase/saas/03-hoppscotch-api.mp4"><img src="showcase/saas/previews/03-hoppscotch-api.webp" alt="JSON prüfen"><br><b>▶ Hoppscotch</b></a><br>
      <sub>JSON prüfen · 0:18</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <a href="showcase/saas/01-plausible-analytics.mp4"><img src="showcase/saas/previews/01-plausible-analytics.webp" alt="Quellen filtern"><br><b>▶ Plausible</b></a><br>
      <sub>Quellen filtern · 0:20</sub>
    </td>
  </tr>
  <tr>
    <td align="center" valign="top" width="50%">
      <a href="showcase/saas/05-github-issues.mp4"><img src="showcase/saas/previews/05-github-issues.webp" alt="Issue suchen"><br><b>▶ GitHub Issues</b></a><br>
      <sub>Issue suchen · 0:20</sub>
    </td>
    <td align="center" valign="top" width="50%">
      <a href="showcase/saas/06-tailwind-play.mp4"><img src="showcase/saas/previews/06-tailwind-play.webp" alt="Button gestalten"><br><b>▶ Tailwind Play</b></a><br>
      <sub>Button gestalten · 0:23</sub>
    </td>
  </tr>
</table>

<a name="six-templates-one-capture"></a><a name="sechs-templates-eine-aufnahme"></a>
<details>
<summary><b>Eine Aufnahme, sechs Vorlagen · V2 · 60 fps</b></summary>

[![Dieselbe Aufgabe in Lumo mit sechs V2-Vorlagen im Querformat, Hochformat und Quadrat. Zum Vergrößern anklicken.](showcase/previews/templates.webp)](showcase/contact-sheet.png)

**16:9**　[Keynote Minimal](showcase/keynote-minimal_16x9.mp4) · [Gradient Launch](showcase/gradient-launch_16x9.mp4) · [Dark Devtool](showcase/dark-devtool_16x9.mp4) · [Editorial Warm](showcase/editorial-warm_16x9.mp4) · [Material Light](showcase/material-light_16x9.mp4)<br>
**9:16**　[Social Vertical](showcase/social-vertical_9x16.mp4)<br>
**1:1**　[Keynote Minimal](showcase/aspects/keynote-minimal_1x1.mp4) · [Gradient Launch](showcase/aspects/gradient-launch_1x1.mp4)

</details>

<a name="quick-start"></a><a name="schnellstart"></a><a name="install"></a>

## Installation

1. [**Lade die ZIP-Datei herunter**](https://github.com/kstd123/walkthrough-video/archive/refs/heads/main.zip), entpacke sie auf einem Mac mit Apple Silicon und doppelklicke auf `install.command`. Das Skript installiert den Skill für Codex und richtet Laufzeitumgebung und Browser ein.
2. Öffne eine neue Codex-Sitzung und probiere die mitgelieferte Demo aus.

> Nimm mit `$walkthrough-video` eine Demo von Lumo Tasks im Quer- und Hochformat auf. Füge Maus- und Tastaturgeräusche hinzu.

**Mit deiner eigenen App** · „Öffne mit `$walkthrough-video` die Seite `http://localhost:3000`, lege die Aufgabe ‚Produktstart‘ an und suche sie anschließend.“

<details>
<summary><b>Per npx für Codex, Claude Code oder Cursor installieren</b></summary>

Wenn Node.js installiert ist, führe diesen Befehl aus und wähle deinen Agenten. V2 richtet die Laufzeitumgebung beim ersten Einsatz ein.

```sh
npx skills add kstd123/walkthrough-video
```

</details>

## Funktionen

<table>
  <tr>
    <td valign="top" width="50%"><b>🎯 Kamerafahrt</b><br>Die Kamera fährt vom Button zum Formular und bleibt nach dem Speichern auf der neuen Aufgabe.</td>
    <td valign="top" width="50%"><b>🎧 Synchroner Ton</b><br>Lange Pausen werden gekürzt. Mausklicks und die Anschläge einer Topre-Tastatur passen zur Eingabe.</td>
  </tr>
  <tr>
    <td valign="top" width="50%"><b>📐 Drei Formate</b><br>Wähle aus sechs Vorlagen und exportiere die Aufnahme im Querformat, als Quadrat oder im Hochformat.</td>
    <td valign="top" width="50%"><b>✂️ Lokal schneiden</b><br>Ändere Untertitel, Zoom und Timing in der Vorschau. Exportiere die MP4 ohne neue Aufnahme.</td>
  </tr>
</table>

## Aufnahmemodi

Beide Modi verwenden ein separates Chromium-Profil. Die Voreinstellung `auto` bevorzugt den nativen Modus und kann nur vor der ersten Aktion in den Standardmodus wechseln.

| Modus | Standardausgabe und Voraussetzungen |
| --- | --- |
| `standard` | **1080p30** · Browser im Hintergrund. Keine Freigabe für die Bildschirmaufnahme nötig. |
| `native` | **1080p60** · Eigenes Fenster. Erfordert macOS 15 oder neuer, Metal, ein aktives Display und die Freigabe für die Bildschirmaufnahme. |

Das Quellcode-Archiv ist nicht von Apple notarisiert. Zum Bauen des nativen Hilfsprogramms brauchst du die Xcode Command Line Tools. Nutze Testdaten, prüfe das Video vor dem Teilen und behalte die Rohdaten lokal.

## Dokumentation

<a name="more-commands"></a><a name="weitere-befehle"></a>
<details>
<summary><b>Demo im Terminal aufnehmen und die Vorlage wechseln</b></summary>

```sh
git clone --depth 1 https://github.com/kstd123/walkthrough-video.git
cd walkthrough-video
./walkthrough demo --mode standard --sfx \
  --aspect 16:9,9:16 --out out/lumo
```

In `out/lumo` findest du die Videos, Titelbilder und lokalen Vorschauen. Probiere mit derselben Aufnahme eine andere Vorlage aus.

```sh
./walkthrough edit out/lumo/timeline.edit.json \
  --template keynote-minimal --sfx --aspect 16:9,9:16 --out out/revised
```

</details>

[V2-Anleitung (Chinesisch)](references/v2.md) · [Storyboard](references/storyboard.md) · [Architektur (Chinesisch)](references/v2-design.md) · [SKILL.md](SKILL.md) · [V1 und andere Plattformen](references/legacy.md)

---

<div align="center">

[MIT](LICENSE) · [Tonquellen](assets/sfx/NOTICE) · [Remotion-Lizenz](https://www.remotion.dev/docs/license) · [↑ Nach oben](#readme-top)

</div>
