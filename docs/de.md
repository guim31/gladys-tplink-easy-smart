# TP-Link Easy Smart

Überwacht deine **TP-Link-Easy-Smart-Switches** (TL-SG105E, TL-SG108E,
TL-SG108PE, TL-SG116E, TL-SG1016DE…) in deinem lokalen Netzwerk über ihre
Weboberfläche: Verbindung, Pakete und Fehler jedes Ports, die Leistung jedes
PoE-Ports und, wenn du es erlaubst, das PoE eines Ports ein- oder ausschalten
oder neu starten.

> **Ohne die Hardware entwickelt: Rückmeldungen willkommen.** Die Integration
> wurde gegen einen simulierten Switch getestet, der Seiten eines echten
> TL-SG108E und den PoE-Modellen nachgebildete Seiten liefert, nicht gegen
> einen echten Switch. Melde deine Beobachtungen in den
> [Issues](https://github.com/guim31/gladys-tplink-easy-smart/issues) oder im
> Gladys-Forum.

Diese Integration steht in keiner Verbindung zu TP-Link.

## Was du brauchst

- Gladys Assistant 5.2.0 oder neuer.
- Einen oder mehrere TP-Link-Easy-Smart-Switches mit aktiver Weboberfläche
  (standardmäßig an), ältere oder neuere Firmware.
- Benutzername und Passwort dieser Weboberfläche (admin, bis du sie änderst)
  und eine feste Adresse für jeden Switch in deinem Router.

Das „Easy Smart Configuration Utility“ wird nicht gebraucht. Smart-Switches
(JetStream) und Omada haben eine andere Oberfläche und werden nicht
unterstützt: Der Verbindungstest sagt es.

## Einrichtung

### Die Konfiguration

- **Adressen der Switches**: die IP-Adressen der Switches, durch Kommas
  getrennt (`192.168.0.1, 192.168.0.2`). Einfaches HTTP, Port 80, außer du
  gibst einen anderen an (`192.168.0.1:8080`).
- **Benutzername** und **Passwort**: die der Weboberfläche, gemeinsam für alle
  Switches der Liste.
- **Überwachte Ports**: die Ports mit eigenem Gerät in Gladys, zum Beispiel
  `1-4, 8`. Leer: alle Ports.
- **Aktualisierungsintervall**: wie oft jeder Switch gelesen wird,
  standardmäßig 1 Minute.
- **PoE-Steuerung erlauben**: standardmäßig aus. Aktiviert kann Gladys das PoE
  eines Ports ein- oder ausschalten oder neu starten: Eine Kamera oder ein
  Access Point am Switch verliert seinen Strom. Deaktiviere es, um nur zu
  lesen.
- **Sprache der Namen**: die Sprache der Geräte- und Funktionsnamen, beim
  Hinzufügen in Gladys festgelegt.

Nutze dann **Verbindung testen**: Es meldet sich erneut bei jedem Switch an
und zeigt für jeden Modell, Firmware und aktive Ports, oder was nicht stimmt.

### Die Geräte hinzufügen

Der Switch und jeder überwachte Port erscheinen im Tab **Erkennung** der
Integration. Füge die gewünschten hinzu: Deren Funktionen erhalten bei der
nächsten Abfrage ihre Werte.

## Die Geräte

Die Geräte werden über die MAC-Adresse des Switches erkannt: Eine neue
IP-Adresse behält ihren Verlauf.

### Der Switch

Benannt nach seiner Beschreibung in der Weboberfläche (oder nach seinem
Modell):

- **Online**: 1, solange der Switch antwortet.
- **Aktive Ports**: die Zahl der Ports mit Verbindung, unter allen Ports.
- **PoE-Leistung (gesamt)**: bei einem PoE-Modell die Leistung aller PoE-Ports
  zusammen, in Watt.

### Die Ports

Ein Gerät pro überwachtem Port („Garage Port 3“):

- **Verbindung**: 1, wenn ein Kabel steckt und die Verbindung steht;
- **Geschwindigkeit**: die Geschwindigkeit der Verbindung in Mbit/s, 0 ohne
  Verbindung;
- **Empfangene Pakete pro Sekunde** und **Gesendete Pakete pro Sekunde**: im
  Mittel über das Aktualisierungsintervall, aus den Zählern zweier Abfragen
  (diese Switches zählen Pakete, keine Bytes);
- **Fehler**: die fehlerhaften empfangenen und gesendeten Pakete seit dem
  Zurücksetzen der Zähler (ein Kabel oder Stecker, der nachlässt);
- an einem PoE-Port **PoE**: 1, wenn sein PoE aktiv ist (ein Schalter, nur
  nutzbar, wenn die PoE-Steuerung erlaubt ist), und **PoE-Leistung**: was er
  liefert, in Watt.

Der Schalter **PoE** erscheint auch, wenn **PoE-Steuerung erlauben** aus ist:
Ein Befehl wird dann mit einer Meldung abgelehnt, und nichts erreicht den
Switch.

## Dashboard

Das Widget **TP-Link-Switch** zeigt einen Switch (den in seinen Einstellungen
gewählten, sonst den ersten): die aktiven Ports, die gesamte PoE-Leistung, dann
eine Zeile pro verbundenem Port mit Geschwindigkeit und PoE-Leistung („Alle
Ports“ in **Angezeigte Ports** listet jeden Port, höchstens 10).
**PoE-Leistung anzeigen** blendet die PoE-Werte aus. Ist die PoE-Steuerung
erlaubt, fragt ein Knopf **PoE-Port neu starten** nach dem Port und dann nach
einer Bestätigung; **Neustart-Knopf anzeigen** blendet ihn aus.

## Szenen

### Auslöser

- **Switch-Port getrennt**: Ein Port mit Verbindung bei der vorherigen Abfrage
  hat sie verloren (Kabel gezogen, Gerät aus oder abgestürzt). Filter: der
  Switch und die Portnummer, leer für beliebig. Variablen: der Switch, der
  Port und der Name seines Geräts. Ein PoE-Befehl der Integration löst ihn für
  seinen Port einige Minuten lang nie aus.
- **Switch nicht erreichbar**: Ein Switch antwortet nicht mehr, zwei Abfragen
  in Folge. Variablen: der Switch und der Grund.
- **Switch wieder erreichbar**: Er antwortet wieder, mit der Dauer des
  Ausfalls in Minuten.

### Aktionen

Beide werden abgelehnt (die Szene vermerkt es und läuft weiter), wenn
**PoE-Steuerung erlauben** nicht aktiviert ist:

- **PoE eines Ports ein- oder ausschalten**: der Switch, die Portnummer, ein
  oder aus. Die PoE-Seite wird nach dem Befehl neu gelesen: Die Aktion
  scheitert, wenn der Switch ihn nicht ausgeführt hat.
- **PoE eines Ports neu starten**: schaltet das PoE des Ports 5 Sekunden aus
  und dann wieder ein; das versorgte Gerät startet neu.

Wählst du statt des Switches ein Port-Gerät, wird dessen Port gesteuert.

### Szenen-Ideen

- „Switch-Port getrennt“ am Port einer Kamera → eine Benachrichtigung mit
  `{{triggerEvent.data.port_name}}`.
- Jede Nacht um 1 Uhr mit **PoE eines Ports ein- oder ausschalten** den Port
  eines Access Points ausschalten, um 7 Uhr wieder ein.
- Ein Access Point antwortet nicht mehr auf Ping → **PoE eines Ports neu
  starten**.

## Wie oft die Switches gelesen werden

In jedem Aktualisierungsintervall wird jeder Switch gelesen: seine
Systemseite, seine Portstatistik und bei einem PoE-Modell seine PoE-Seite. Die
Sitzung bleibt zwischen zwei Abfragen offen und wird beim Stoppen der
Integration geschlossen. Nur geänderte Werte werden an Gladys gesendet.

## Fehlerbehebung

- **Benutzername oder Passwort vom Switch abgelehnt**: Prüfe sie in der
  Weboberfläche. Nach einer Ablehnung wartet die Integration 5 Minuten (der
  Switch kann seine Oberfläche nach einigen Fehlversuchen sperren).
- **Zu viele Benutzer angemeldet**: Melde dich in deinem Browser von der
  Weboberfläche ab oder warte, bis die Sitzung abläuft.
- **Der Switch verlangt ein neues Passwort**: Nach einem Zurücksetzen will der
  Switch zuerst ein neues Passwort. Lege es in seiner Weboberfläche fest, dann
  in der Konfiguration: Die Integration sendet nie ein Passwort, das der Switch
  als neues übernehmen würde.
- **Kein TP-Link-Easy-Smart-Switch unter dieser Adresse**: Etwas antwortet,
  aber nicht die Anmeldeseite eines Easy-Smart-Switches.
- **Der Switch antwortet unter dieser Adresse nicht**: Prüfe die Adresse und
  ob Gladys das Netzwerk des Switches erreicht.
- Mit `LOG_LEVEL=debug` zeigen die Protokolle jede Abfrage.

## Grenzen

- Die Weboberfläche dieser Switches hält sehr wenige Sitzungen: Eine Anmeldung
  in deinem Browser kann die Integration abmelden und umgekehrt. Die
  Integration meldet sich bei der nächsten Abfrage wieder an.
- Das Passwort geht im Klartext durch dein Netzwerk, die Sitzung über
  einfaches HTTP: So funktioniert der Switch. Betreibe ihn in einem
  vertrauenswürdigen Netzwerk.
- Diese Switches zählen Pakete, keine Bytes: kein Datenverkehr in Mbit/s. Die
  Pakete pro Sekunde sind Mittelwerte über das Aktualisierungsintervall.
- Ports, PoE und Namen werden gelesen; VLANs, Port-Einstellungen, QoS, das
  PoE-Budget und der Neustart des Switches werden nicht verwaltet.
- Danksagung: Das Protokoll stammt aus
  [hass_tplink_easy_smart](https://github.com/vmakeev/hass_tplink_easy_smart)
  von Vladimir Makeev (MIT), der Home-Assistant-Integration; die TL-SG108E-Seiten
  der Tests wurden von [Jitsusama/core.nix](https://github.com/Jitsusama/core.nix)
  (MIT) veröffentlicht, und die Anmelde- und PoE-Seiten folgen
  [tplink-easysmart-mcp](https://github.com/ebenezer-isaac/tplink-easysmart-mcp)
  (MIT).
