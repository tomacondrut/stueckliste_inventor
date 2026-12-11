# Inventor Stücklisten-Manager & Beistellteile-Tool

Web-Anwendung zur interaktiven Aufbereitung von **Autodesk Inventor Excel-Stücklisten** (`.xlsx`, `.xls`, `.csv`) – vollständig clientseitig im Browser (100 % lokal, keine Datenübertragung an Server) und sofort bereit für **GitHub Pages**.

## Funktionen

- **Hierarchische Stücklisten-Darstellung**: Erkennt die Verschachtelung aus der Spalte `Objekt` (`1`, `1.1`, `1.1.3.4`, …), stellt Unterbaugruppen versetzt dar und erlaubt gezieltes Auf-/Zuklappen ab Ebene 1.
- **Tiefen-Slider**: Schieberegler von Ebene `1` bis zur maximalen Verschachtelungstiefe zum automatischen Auf- und Zuklappen aller Baugruppen.
- **Sortierung**: Umschaltbar zwischen hinterlegter Nummerierung (`1`, `1.1`, `1.2`, …, `1.10`), alphabetischer Sortierung (`A–Z` / `Z–A`) oder Bauteilnummer.
- **DOC-Nummern-Option**: Häkchen `DOC-Nummern einbeziehen` (standardmäßig deaktiviert, da in der Regel nur Positionen mit Artikelnummern relevant sind).
- **Filter-Manager (Popup)**:
  - Suchbegriff eingeben → Liste aller passenden Objekte mit Häkchen, welche Objekte weiterhin angezeigt werden sollen.
  - Jede Auswahl kann als benannte Filtereinstellung gespeichert werden.
  - Gespeicherte Filter lassen sich im Popup einzeln aktivieren/deaktivieren und wirken sich direkt auf die Hauptansicht aus.
- **Beistellteile-Verwaltung**:
  - Definition von Beistellteilen (mitgelieferten Teilen) direkt in der Tabelle oder über das Beistellteile-Popup (artikelweit über alle Vorkommen oder pro Einzelposition) inkl. optionaler Lieferanten-Hinweise.
  - Automatische Berechnung der **Gesamtmenge** über alle übergeordneten Baugruppen-Mengen.
  - Drei Ansichten:
    1. **Gesamtstückliste** (Beistellteile farblich in Amber/Gelb hervorgehoben)
    2. **Beistellteile – Gesamtübersicht** (gesamtheitlich über alle Baugruppen summiert inkl. Verbauorten)
    3. **Beistellteile – Nach Baugruppen** (separat je Hauptbaugruppe aufgeschlüsselt)
- **Lieferanten-PDF Export**: Generiert direkt im Browser ein übersichtliches PDF mit Deckkopf, Kennzahlen, summierter Beistellteile-Übersicht inkl. Verbauorten, Aufschlüsselung nach Baugruppen und/oder farblich markierter Gesamtstückliste.
- **Automatisches Speichern & JSON-Setup**: Filter und Beistellteile werden lokal im Browser pro Dateiname gespeichert und können zusätzlich als JSON exportiert/importiert werden.

## Lokal starten

```bash
npm install
npm run dev
```

## Auf GitHub Pages veröffentlichen

1. Neues Repository auf GitHub anlegen und diesen Projektordner pushen (`.gitignore` schützt Ihre `.xlsx`-Dateien davor, versehentlich mit hochgeladen zu werden):
   ```bash
   git init
   git add .
   git commit -m "Initial commit: Inventor Stücklisten-Manager"
   git branch -M main
   git remote add origin https://github.com/<DEIN-USER>/<DEIN-REPO>.git
   git push -u origin main
   ```
2. Auf GitHub im Repository unter **Settings → Pages → Build and deployment → Source** die Option **GitHub Actions** auswählen.
3. Der mitgelieferte Workflow `.github/workflows/deploy.yml` baut und veröffentlicht die Website automatisch bei jedem Push auf `main`.
