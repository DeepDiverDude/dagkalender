# Dagkalender

En väggskärm som visar veckodag, klocka, datum och dagens aktiviteter. Aktiviteterna läggs in på distans.

| Sida | Var | Vad |
|---|---|---|
| `display.html` | På Pi:n, och på GitHub Pages | Själva kalendern. Går att följa live från dator eller telefon. |
| `index.html` | GitHub Pages | Admin: aktiviteter, nattläge, färger |

**Prova direkt:** öppna `docs/display.html` och `docs/index.html` i Chrome. Så länge Firebase inte är inställt körs sidorna i demoläge.

## 1. Firebase

1. Skapa ett projekt på <https://console.firebase.google.com>. Gratisplanen Spark räcker.
2. **Realtime Database** > Create database. Välj `europe-west1` och "locked mode".
3. Fliken **Rules**: ersätt allt med innehållet i `database.rules.json` och tryck Publish.
4. **Authentication** > Sign-in method: slå på Email/Password.
5. Authentication > **Users** > Add user. Skapa två konton med olika lösenord:
   - ditt eget (admin)
   - ett för skärmen, till exempel `skarm@example.com` (adressen behöver inte finnas)
6. Authentication > **Settings** > User actions: stäng av "Enable create (sign-up)".
7. Kopiera kontonas **User UID**. Gå till Realtime Database > **Data** och lägg in dem så här:

   ```
   members
     <ditt UID>: "admin"
     <skärmens UID>: "display"
   ```

   Fler anhöriga? Skapa ett konto till och ge det `"admin"`.
8. **Project settings** > Your apps > webbikonen `</>`. Kopiera värdena till `docs/firebase-config.js`.
   Kontrollera att `databaseURL` finns med. Värdena är inte hemliga; det är inloggningen och reglerna som skyddar.

## 2. GitHub

1. Skapa ett repo, till exempel `dagkalender`, och ladda upp allt i den här mappen.
   GitHub Pages på gratiskonto kräver ett publikt repo. Aktiviteterna ligger bara i Firebase, aldrig i repot.
2. Settings > **Pages** > Deploy from a branch > `main` och mappen `/docs`.
3. Admin finns nu på `https://<användare>.github.io/dagkalender/`, kalendern på `.../dagkalender/display.html`.

Första gången på en ny enhet loggar du in med e-post och lösenord. Därefter är enheten inloggad tills du loggar ut under Inställningar.
Tryck på **Hjälp** i admin för en genomgång av alla funktioner.

## 3. Raspberry Pi 3B

1. Installera **Raspberry Pi OS med skrivbord** med Raspberry Pi Imager. Ställ in användare, wifi och SSH där.
2. Logga in på Pi:n och kör:

   ```bash
   sudo apt install -y git
   git clone https://github.com/<användare>/dagkalender.git
   bash dagkalender/pi/install.sh
   sudo reboot
   ```

   Skriptet frågar efter skärmkontots e-post och lösenord, och om skärmen ska stå eller ligga.
   Porträttläge rekommenderas. Blir bilden upp och ner: kör skriptet igen och välj det andra porträttläget.

Pi:n hämtar ändringar från GitHub varje natt kl. 03:30. Aktiviteter uppdateras direkt.

## Så fungerar skärmen

- **Klarmarkera:** håll fingret på aktiviteten. Frågan "Har du gjort det här?" måste besvaras med Ja. Ångra görs i admin.
- **Ljudsignal (valfritt per aktivitet):** plingar när aktiviteten börjar och sedan var 30:e minut tills den är klarmarkerad.
  Väntar flera plingar bara den äldsta. När den är klar tar nästa över efter en minut. Tyst under nattläget.
  Medan en aktivitet med sluttid pågår är allt tyst, och påminnelserna börjar igen 30 minuter efter sluttiden.
- **Nattläge:** skärmen släcks. Ett tryck visar den vanliga vyn, och efter en minut utan beröring släcks den igen.
- **Allt ryms alltid:** skärmen har inga scrollister. Texten görs så stor som dagens aktiviteter tillåter, och vid många
  aktiviteter delas listan i två spalter. Håll helst dagarna under 12 aktiviteter så att texten förblir stor.
- **Veckan:** tryck på en dag för att se den större. Skärmen går tillbaka till idag efter 90 sekunder utan beröring.
- **Utan internet:** kalendern visar senast hämtade aktiviteter och skickar klarmarkeringar när nätet är tillbaka.
- **Efter strömavbrott:** Pi 3B har ingen egen klocka. Skärmen visar "Klockan ställs in" tills rätt tid har hämtats från
  internet, hellre än fel tid. Med en RTC-modul kan du lägga till `"trustClock": true` i `~/.config/dagkalender/kiosk.json`.

## Felsökning

| Problem | Gör så här |
|---|---|
| Något startar inte | Läs `~/.config/dagkalender/kiosk.log` |
| "Skärmen är inte inloggad" | Kör `bash pi/install.sh` igen och ange rätt uppgifter |
| "Kontot saknar behörighet" | Kontrollera `members` i databasen (steg 1.7) |
| Bilden blir svart men ljuset är kvar på natten | Lägg till `"screenMethod": "backlight"` i `kiosk.json` (DSI-skärmar) |
| Skärmen vaknar inte vid tryck på natten | Vissa HDMI-skärmar stänger av touchen när bilden försvinner. Lägg till `"screenMethod": "black"` i `kiosk.json`: bilden blir svart men skärmen hålls igång |
| Bilden hackar | Lägg till `"gpu": "off"` i `kiosk.json` och starta om |
| Inget ljud | Prova testljudet i admin. Kör `wpctl status` på Pi:n och kontrollera att HDMI är vald under Sinks, och höj volymen i skärmens egen meny |
| Trycken hamnar fel | Kör `bash pi/install.sh` igen med skärmen inkopplad, och starta om |
| Komma ur helskärmsläget | Ta bort raden med `# dagkalender` i `~/.config/labwc/autostart` via SSH och starta om |

Alla som kommer åt din inloggade telefon eller dator kan ändra i kalendern, så använd skärmlås och ett starkt lösenord.
