# Moon in Conflict – 05: Grafisches Design & Bedingungen der Darstellung (V0_1)

> **Dokumenten-Status:** Vollständig abgeglichene Art Direction `V0_1` (inklusive 2-Stufen-Fog-of-War, Zonen-Overlays, 3-Stufen-Erzquellen und autonomem Erzsammler)
> **Visuelle Referenzdateien:** `moon_in_conflict_grafisches_expose.html`, `moon_in_conflict_kampfgebiete_expose.html`, `moon_in_conflict_100x80_expose.html` sowie Original-Referenzbild (`Aetherion`-Stil).

---

## 1. Grundstil & Perspektiv-Vorgaben („Clean Tactical Sci-Fi“)

### 1.1 Strikte 2D-Draufsicht & 3D-Orbit-Wechsel
* **Schlachtfelder (2D):** **Strikte `$90^\circ$`-Top-Down-Vogelperspektive** (kerzengerade von oben).
  * **Ausdrücklich ausgeschlossen:** Kein Comic-Stil, kein Pseudo-3D, keine isometrische Ansicht.
* **Orbit-Ansicht (3D – Mond-Ausbaustufe):** Erde und Mond werden als frei drehbare **3D-Kugeln** dargestellt.
* **Semantic Zoom & Detailstufen (LOD):**
  * *Orbit-Ansicht (weit herausgezoomt):* Basen, Truppenverbände und Gefechte werden als stark vereinfachte, leuchtende taktische Symbole (Punkte, Markierungen, Frontlinien) auf den 3D-Kugeln angezeigt.
  * *Schlachtfeld-Ansicht (hineingezoomt):* Weicher Übergang in die detaillierte 2D-Draufsicht mit allen Einzelgebäuden, Truppen, Geschossen, Fahrtwegen und Lebensbalken.

### 1.2 Formensprache & Materialität
* **Geometrische Klarheit:** Reduzierte, sauber lesbare Formen (Rechtecke, Kreise, klare Winkel) für optimale Erkennbarkeit auf kleinen Smartphone-Displays und direkte prozedurale Umsetzbarkeit per HTML5 Canvas / SVG.
* **Grundfarben der Strukturen & Fahrzeuge:** Neutrale, matte Schieferblau- und Anthrazittöne (`#232D3B`, `#2B3544`, `#384457`, `#475569`) mit dicken, dunklen Außenkonturen (`#0B0F17`, `$2\text{–}2,5\text{ px}$`).
* **Industrielle Akzente:** Diagonale gelb-schwarze Warnstreifen (`#D97706` / `#1A212B`) an Gebäudekanten, Rampen, Ladeschaufeln und Gefahrenzonen.
* **Effekte:** Leuchtende Neon-Akzente in Teamfarbe für Laserstrahlen, Triebwerke, Statusleisten, Auswahlringe und aktive Fahrtwege.

---

## 2. Schauplatz-Themes (Erde & Mond), Kontrast & 2-Stufen-Fog-of-War

### 2.1 Schauplatz Erde – Kontinent-System (Helle Tageslicht-Umgebung)
Jeder Kontinent wird farblich entsprechend seiner realen Geografie generiert. **Startregion in V1 ist Europa:**
* **Europa-Farbpalette (gemäßigte Zone bei Tageslicht):**
  * *Wiesen- & Waldflächen:* Entsättigtes, ruhiges Oliv-/Wiesengrün (`#5A7054` und `#455940`).
  * *Acker- & Erdflächen:* Natürliches, gedämpftes Erd-Braun (`#6E6352`).
  * *Unpassierbare Berge (Alpen-Massiv):* Steingrau mit helleren Gipfelkanten (`#5B636B`, `#7D868F`, Schneekämme `#CBD5E1`).
  * *Bauraster:* Dunkles Liniennetz (`rgba(15, 23, 42, 0.22)`), damit es auf dem helleren Untergrund klar sichtbar bleibt.
* **Kontinent-Themes (V2A):** Alle 4 Erdkontinente (*Europa*, *Nordamerika*, *Arktis*, *Wüste*) nutzen austauschbare Farb-Theme-Objekte bei identischer Kartenbalance.
* **4-Farben-Darstellung im `2v2` (V2B):** Alle 4 Spieler erscheinen auf Spielfeld, Minimap und 3D-Orbit in ihrer individuell gewählten, exklusiven Teamfarbe; Team-Versorgungstransporter zeigen zusätzlich einen farbcodierten Frachtcontainer (Gold = Metall, Cyan = `³He`, Smaragd = Energie-Kondensator).

### 2.2 Schauplatz Mond *(Mond-Ausbaustufe – Dunkle Tactical-Palette)*
Orientiert sich direkt am dunklen Referenzbild:
* **Oberfläche:** Dunkles Schiefergrau (`#161B24`).
* **Krater & Vertiefungen:** Tieferes Grau-Schwarz (`#10141C`) mit feinen Kraterrändern (`#222A38`).
* **Unpassierbare Berge (Basalt-Kraterwälle):** Abgestufte dunkle Felskanten (`#0D1117` Basis, `#242C3A` Flanken, `#3B4759` Kämme).
* **$^3\text{He}$-Vorkommen:** Deutlich abgesetzte, cyanblau schimmernde Regolith-Adern (`#083344` / `#22D3EE`).
* **Bauraster:** Dezentes helles Liniennetz (`rgba(148, 163, 184, 0.14)`), `$10 \times 10$`-Sektorlinien leicht verstärkt.

### 2.3 Pflichtregeln für Tageslicht-Kontrast & 2-Stufen-Fog-of-War
1. **Entsättigter Boden:** Bodenfarben bleiben bewusst ruhig und entsättigt, damit leuchtende Teamfarben, Laser und Lebensbalken nicht im Hintergrund untergehen.
2. **Dunkle Outlines & Schlagschatten:** Alle Gebäude und Bodeneinheiten erhalten auf der Erde verstärkte dunkle Außenkonturen und einen weichen Bodenschatten.
3. **Höhenschatten für Lufteinheiten:** Alle 4 Lufteinheiten werfen einen versetzten Schatten auf den Boden (`+16 px` Versatz), sodass sofort erkennbar ist, dass sie schweben und über Berge hinwegfliegen.
4. **2-Stufen-Fog-of-War (Pflichtdarstellung):**
   * *Unaufgeklärter Bereich (Terrain-Schleier):* Halbtransparente dunkle Tönung (z. B. `rgba(11, 15, 23, 0.42)`), durch die Terrain, Berge, Erzquellen und die Zentrums-Sperrzone dauerhaft lesbar bleiben. **Feindliche Einheiten und Gebäude werden hier nicht gerendert.**
   * *Aktiver Sichtbereich:* Vollständig klar und ungetönt innerhalb der Sichtkreise aller eigenen Gebäude, Kampfeinheiten **und Erzsammler**.

---

## 3. Die 4 Spielerfarben-Presets (Eindeutige Farbwahl)

Pro Match kann **jede Farbe nur ein einziges Mal** gewählt werden (vergebene Farben werden in der Lobby gesperrt). Auf **Grün** wird bewusst verzichtet, um auf der grünen Europa-Karte keinen Kontrastverlust zu erzeugen.

| Preset | Name | Primärfarbe (Hex) | Glow / Leucht-Akzent (Hex) | Canvas-Highlight (Hex) | Eignung (Mond & Erde) |
| :-: | :--- | :---: | :---: | :---: | :--- |
| **1** | **Taktik-Cyan** | `#00B4D8` | `#48CAE4` | `#00F0FF` | Sehr hoher Kontrast auf dunklem Mondgrau und europäischem Grün/Braun. |
| **2** | **Signal-Karmesin** | `#E63946` | `#FF5C6C` | `#FF2A54` | Klassische, sofort erkennbare Signal- und Kontrastfarbe. |
| **3** | **Solar-Amber** | `#F77F00` | `#FFB703` | `#FFB800` | Kräftiges Orange-Gold (deutlich besser lesbar bei Tageslicht als helles Gelb). |
| **4** | **Plasma-Violett** | `#9D4EDD` | `#C77DFF` | `#B042FF` | Eindeutig abgrenzbar von Cyan, Rot, Amber und Waldgrün. |

---

## 4. Verbindliche Detail-Vorgaben für Einheiten, Gebäude, Erzquellen & Zonen

Diese spezifisch abgenommenen Details müssen in der finalen Umsetzung exakt beibehalten werden:

* **Aufklärungs-Buggy / Rover:** Muss von oben eine klar sichtbare Teamfarben-Kennzeichnung besitzen – umgesetzt als **leuchtender Teamfarben-Ring rund um das Dach-Geschütz**.
* **Raketentrupp:** Besteht aus 3 Soldaten in Top-Down-Ansicht. Der **linke Soldat trägt ein Gewehr und hat keinen Neonstreifen**. Nur die **beiden rechten Soldaten mit Raketenwerfern** tragen einen **dezenten, schmalen Neonstreifen in Teamfarbe oben auf dem Werferrohr**.
* **Erzsammler (`ore_harvester`):** Kompakter Schwerlast-Sammler (`#2B3544`) mit gelb-schwarzer Frontschaufel, klarem Teamfarben-Leuchtstreifen auf der Kabine und offener Heck-Ladefläche, die sich beim Abbau sichtbar golden-metallisch füllt (sofort erkennbar, ob leer oder voll beladen).
* **Luftwaffenstützpunkt (Flugfeld):** Die Start- und Landebahn wird von einer **deutlich sichtbaren, leuchtenden Neon-Begrenzungslinie in Teamfarbe** eingerahmt.
* **Mond-Außenposten (`moon_outpost`, Patch 1B):** Eigenständiges `$3 \times 3$`-Design als achteckiger Druckrumpf mit 4 diagonalen Landestützen (Warnkappen), seitlichen Solar-/Thermalflügeln und pulsierendem Teamfarben-Dom (`M-AP`).
* **Schutzmauer (`wall`, Patch 1B):** Kompaktes `$1 \times 1$`-Panzersegment mit Warnkanten oben/unten, 4 Eckbolzen und leuchtender Teamfarben-Energiefuge in der Mitte.
* **3-Stufen-Metallquellen (`$2 \times 2$` Felder):** Alle drei Stufen nutzen dunkles Felsgestein (`#3B424C`) mit klar unterscheidbarer Metall-Dichte:
  * *Stufe 1 (Startquelle):* Kompakte, dezente silbrig-graue Erzadern (`#94A3B8`).
  * *Stufe 2 (Mittelquelle):* Ausgeprägtere silber-bronzene Kristalladern (`#CBD5E1` / `#D99B26`).
  * *Stufe 3 (Zentrumsquelle):* Markantes, reichhaltiges Erzmassiv mit kräftigem Gold-/Amber-Schimmer (`#F59E0B` / `#FDE68A`), sodass der hohe Wert sofort ins Auge fällt.
* **Bau- & Sperrzonen-Overlays (im Baumodus):**
  * **HQ- / Mond-Außenposten-Bauzone (`$41 \times 41$`):** Deutlicher gestrichelter Rahmen in Teamfarbe.
  * **Radar-Außenposten (`$12 \times 12$`):** Feinerer gestrichelter Rahmen in Teamfarbe (Kennzeichnung `RAFF. / MAUER / TÜRME`).
  * **Zentrums-Sperrzone (`$20 \times 20$`):** Dezente signalrote, diagonal schraffierte Grenzlinie (`rgba(230, 57, 70, 0.45)`), die das Bauverbot unmissverständlich markiert.
  * **Platzierungsvorschau:** Leuchtet **grün** (gültig, inkl. Kante-an-Kante-Kontakt) oder **rot** (blockiert, Zonen-Überschneidung, fehlende Truppen oder BFS-Durchgangspflicht verletzt). Raffinerie-Linie zeigt `0/3` bis `3/3`.
* **Lebensbalken:** Kompakt direkt über Einheiten/Gebäuden platziert (bei voller Gesundheit erst bei Auswahl oder im Kampf eingeblendet, um das Bild ruhig zu halten).
* **Superwaffe & Einschlagseffekte (Patch 5/6 · V3.6):** `$4 \times 4$`-Superwaffe (ab HQ Stufe 3) mit 4 Eck-Stabilisatoren, rotierendem Kondensator-Ring, überschwerem Langstreckenrohr, Lade-/Cooldown-Balken sowie pulsierendem Minimap-Beacon (durchbricht ab Baubeginn den Fog of War). Abgefeuerte Geschosse zeigen eine leuchtende Flugbahn, einen `5`-Felder-Zielwarnkreis und eine großflächige `artillery_blast`-Schockwelle.