# PowerOverlay – Munk & Dani

Grafikprogram til OBS med playoff-statistik fra PowerStats.dk (sæson 33).

- **Kontrolpanelet** åbner i sit eget programvindue. Her ligger rundown/queue, preview og layout-editor.
- **Overlayet** er en OBS Browser Source med animerede grafikker.

## Rundown-flow

**NÆSTE** og **◀** går altid ud fra den aktuelle scene, altså den scenetimeren kører for. Det gælder også, selvom du har klikket på en anden grafik i rundown for at se den i preview, eller har vist en grafik udenom. Et dobbelttryk springer ikke to scener frem. **TAKE** viser den grafik, du har valgt. Trykker du **▶** på den scene, der står som næste, svarer det til NÆSTE.

## Åbn/luk en grafik udenom rundown

Hver grafik i rundown har en **▶**-knap. Den viser grafikken med det samme uden at flytte rundown-flowet, og den bliver til **■**, som lukker den igen. Mens den er åben, står der "NÆSTE fortsætter herfra" ved det element, flowet er nået til. **NÆSTE** går derfra, også når grafikken er lukket igen. En grafiks egen hotkey virker på samme måde: tryk én gang for at åbne og igen for at lukke.

## Scenetimer

Under **Planlagt tid på scenen** kan hver grafik få en tid, fx `2:30` eller `3` for 3 minutter. Nederst i programmet står scenens timer, en fremdriftslinje og den samlede showtid i forhold til den planlagte. Timeren starter, når flowet går videre til en ny scene med TAKE eller NÆSTE. Den fortsætter efter OUT, så I kan blive ved med at snakke om emnet, og åbn/luk-knappen nulstiller den ikke. Med 30 sekunder tilbage bliver den orange, og når tiden er overskredet, blinker en rød advarsel på **Værtsskærmen** med, hvor meget I er over. **⟲** starter timeren forfra, og **■** stopper den.

## Mod stærke og svage hold

Til Spillerfokus kan I vælge fire afsnit: **mod playoff-hold**, **mod hold uden for playoffs**, **mod hold med mindst 50 % sejre** og **mod hold under 50 % sejre**. Hvert afsnit viser rating (snit pr. map), vundne maps, rating mod resten, forskellen samt bedste og dårligste map. Der bruges udelukkende kampe fra grundspillet i Powerligaen.

## Vælg bokse til og fra

På Spillerfokus, MVP og "spiller i en serie" kan hver boks vælges til og fra under **Bokse der vises**, fx HS% eller swing. De resterende bokse fylder rækken ud, og et afsnit uden bokse forsvinder helt.

## Spiller i én serie

Grafiktypen **Spiller i én serie** viser én spillers præstation i en bestemt bo3 fra slutspillet, fx ETYYY mod XI. Vælg serien, så hentes alle spillere fra den med deres rating, og vælg så spilleren. Kortet viser serien samlet med rating, K-D, ADR, KAST, HS% og swing, maps-resultat, multi-kills og clutches samt placering blandt de 10 spillere i serien. Sæt flueben ved **Vis også stats for hvert map** for at få dem map for map. Med de almindelige sektioner fra Spillerfokus kan I lægge playoff, grundspil eller Ligaen + Playoffs ved siden af til sammenligning. Tallene er vægtet med runder præcis som på PowerStats' kampside.

## Sponsorer

Grafiktypen **Sponsorer** er en vandret bar nederst på skærmen med "Tak til vores sponsorer" og jeres logoer på række. I formularen uploader du bare logoerne, gerne flere på én gang, og kan flytte dem med ← →. Teksten kan ændres i felterne til titel og lille tekst. Logoerne står som standard på hvide felter, men det kan slås fra.

## Data og sæsoner

Programmet henter selv nye tal fra PowerStats **hvert 20. minut**: spillere, ligaen, stilling, bracket og serier. Det sker i baggrunden, og en grafik, der er live, bliver ikke ændret midt i. De nye tal bruges ved næste TAKE. Intervallet kan ændres eller slås fra under **Indstillinger → PowerStats API**, og der står, hvornår der sidst og næste gang hentes. Er der gemt en API-nøgle, sendes den med til PowerStats. Nøglen gemmes kun lokalt i config.json.

Øverst i programmet vælger du **Sæson**. Skifter du, hentes data for den sæson, stadig kun fra Ligaen og Ligaen Playoffs. På spillerkort, MVP og "spiller i en serie" vises spillerens **alder**, hvis den står på hans PowerStats-profil. Det kan slås fra for hver grafik.

## Værtsskærm

Når programmet starter, åbner det et ekstra vindue, **Værtsskærmen**. Det viser den grafik, der er på, i fuld skærm, så værterne kan læse den uden at knibe øjnene sammen. Nederst står ON AIR/KLAR, titlen på grafikken, hvad der kommer **næste gang** og klokken. Når en grafik tages **OUT**, forsvinder den fra streamen, men bliver stående på værtsskærmen. Den er dæmpet og markeret med "OUT – ikke på stream", så I stadig kan tale ud fra den. Den forsvinder først, når næste grafik kommer på. Træk vinduet over på værternes skærm, og dobbeltklik for fuld skærm. Knappen **🖥 Værtsskærm** øverst åbner det igen, og under Indstillinger kan du slå den automatiske åbning fra. Adressen er `http://localhost:8787/monitor`. OBS-overlayet påvirkes ikke.

## Installation

1. Hent **PowerOverlay-Setup.exe** fra *Releases* i GitHub-repo'et.
2. Kør filen. Der kræves ingen administrator-rettigheder.
   - PowerOverlay installeres under din bruger.
   - Der kommer en genvej i **Start-menuen** og, hvis du vælger det, på **skrivebordet**.
   - Programmet kan afinstalleres under *Indstillinger → Apps*.
3. Indstillinger, rundown og billeder gemmes i `%LOCALAPPDATA%\PowerOverlay`. De bevares ved opdatering og ved afinstallation.
   - Første gang programmet starter, henter det automatisk dine data fra en tidligere udgave, hvis den ligger i Overførsler, på skrivebordet eller i Dokumenter.

**Opdateringer:**
- Under **Indstillinger → Opdateringer** skriver du repo'et `dsjensen1/poweroverlay` og en adgangsnøgle. Nøglen skal være et fine-grained token med kun **Contents: Read-only** til repo'et.
- Når der findes en ny version, bliver versionsmærket øverst grønt, og der vises en knap.
- Klik **Opdatér nu** og derefter **Klik igen for at opdatere**. Programmet henter så installationsprogrammet, installerer den nye version og starter igen af sig selv.

For udviklere: Hæv `VERSION` i `server.py` og push til `main`. GitHub bygger exe-filen og installationsprogrammet, tester installationen og udgiver release'en.

## 1. Byg programmet selv (valgfrit)

1. Installer Python 3.10 eller nyere fra python.org.
2. Dobbeltklik på **`build_exe.bat`**. Scriptet finder selv Python.
3. Programmet ligger nu i **`dist\PowerOverlay.exe`**. Flyt det hen, hvor du vil.

Når du starter `PowerOverlay.exe`, åbner kontrolpanelet i sit eget vindue. Lukker du vinduet, stopper programmet.

- Vinduet bruger pywebview, som `build_exe.bat` installerer.
- Kan pywebview ikke installeres på din Python-version, åbner programmet i stedet i et Microsoft Edge-appvindue. Det har ingen faner og ingen adresselinje.

## 2. Opsætning i OBS

Tilføj en **Browser Source** med adressen `http://localhost:8787/overlay`.

Sæt **bredde 3840 og højde 2160**. Grafikken tegnes så i 4K og skaleres ned af OBS, og det giver den skarpeste tekst. Højreklik derefter på kilden og vælg *Transformér → Tilpas til skærm*. Overlayet tilpasser sig selv, så 1920 × 1080 virker også.

Kontrolpanelet kan også dokkes direkte i OBS: Docks → Custom Browser Docks → `http://localhost:8787/control`.

## 3. Grafiktyper

| Type | Indhold |
|---|---|
| De 5 bedst/dårligst ratede | Viser kun holdlogoer. Kan bruge playoff- eller ligadata. |
| Største fald / steppede op | Viser spillerbillede (ansigtet) ved siden af holdlogoet. |
| Turneringens MVP / Spillerfokus | Stort kort hvor spilleren står foran holdlogoet. Sektionerne **Playoff stats** og **Grundspil stats** vises som standard. Placeringen i headeren ("#2 af 47 · Ligaen + Playoffs") kan vælges for sig. **Ligaen + Playoffs** og søjlerne "playoff mod grundspil" kan slås til. |
| Custom: vælg spillere og stats | Op til 5 spillere og op til 8 stats. Data fra **Playoff**, **Ligaen** eller **Begge**. Begge viser liga → playoff med pil op eller ned. Ved 2 spillere vises de som "VS". |
| Hold i fokus | 1–4 hold. Viser logo, placering, record, gennemsnit og trup med valgfri stat. |
| Rangliste | Vælg en stat, antal spillere og evt. et eller flere hold. Playoff eller liga. |
| Stillingen | Hele stillingen i POWER Ligaen med de samme kolonner som powerstats.dk: Kampe, Vundet, RD og Point. Top 4 er markeret, og du kan fremhæve hold. |
| Bracket | Hele slutspillet med WB, LB og Grand Final, med resultater og linjer, hentet fra PowerStats. |
| Podie | 1., 2. og 3. plads. Udregnes automatisk fra bracketen: finalens vinder, finalens taber og taberen af LB-finalen. Hver plads kan også vælges manuelt. |
| Form og stabilitet | Viser kun **Dårlig dag, Normal dag og God dag** for Ligaen Playoffs, Ligaen (grundspil) eller Ligaen + Playoffs, med periode og antal maps. Søjler med rating pr. map kan slås til. Forklaringen (25 % dårligste · midterste 50 % · 25 % bedste) kan slås fra. Tallene beregnes som på powerstats.dk og matcher fanerne *Ligaen* og *Playoff · Ligaen*. Kan også vises som sektion på MVP- og spillerkortet. |
| Lower third | Smal bjælke nederst med spiller og 3–4 stats, til når I snakker over gameplay. |
| Power Rankings | Holdenes egen forudsigelse af grundspillet står ved siden af den faktiske stilling, med logoer og en pil, der viser hvor mange pladser hvert hold endte over eller under det spåede. Hold, der endte præcis hvor de blev spået, får ▶0 i hvid. Vinderen af grundspillet får en tegnet, animeret pokal inde i sit felt. Vil I bruge et billede af jeres egen pokal, kan det uploades under Indstillinger → Logoer. Standardlisten kommer fra Dust2.dk-artiklen "Sådan forudsiger holdene grundspillet i POWER Ligaen" (mad0, 7. sep. 2026), og kilden står i bunden af grafikken. Begge lister kan rettes, og den faktiske stilling kan også hentes live fra PowerStats. |
| Værter | 1–4 bokse, én pr. vært, med rolle, navn (fornavn **"nickname"** efternavn) og sociale medier: X, Instagram, Twitch, Facebook og TikTok. Boksene har altid samme størrelse og står på samme vandrette linje. Hver boks trækkes sideværts i preview. Trækker du i det tomme område, flyttes hele rækken op eller ned. Med sidehåndtagene ændres bredden på alle bokse på én gang, og **Fordel værterne jævnt** stiller dem op igen. Navn og sociale medier står på hver sin vandrette linje. Nickname står med fed skrift i accentfarven, samme farve som rollen. Platformens logo står foran hvert handle. Logoerne følger med programmet og kan udskiftes under Indstillinger, også flere på én gang med **Upload flere ikoner…**. De kan også vises i hvid for et ensartet look. |
| Emne-kort | Segment-titel med jeres logo, f.eks. "Playoff-recap". |

**Datakilder** (vælges pr. grafik; standard sættes under Indstillinger → Data):
- **Ligaen Playoffs** er standard, da det er end of season.
- **Ligaen** er grundspillet i POWER Ligaen, sæson 33.
- **Ligaen + Playoffs** er de to lagt sammen. Kun kampe fra Ligaen og Ligaen Playoffs tæller. Kvalifikation, andre divisioner og "Alle kampe" tæller aldrig med.

Sådan hentes data: Programmet går fra stillingen på powerstats.dk til hvert holds side og videre til hver spiller i truppen. For hver spiller hentes fanerne *Ligaen* og *Playoff · Ligaen*, ligesom de står på spillerens side. Ligaen + Playoffs regnes sammen på samme måde som PowerStats gør:
- kills, deaths osv. lægges sammen
- rating, ADR og swing vægtes efter runder
- KAST vægtes efter maps

Spillere, der står på en trup uden at have spillet, springes over. Kvalifikation og andre divisioner tæller aldrig med.

Procenttallene (KAST, HS% og åbningsduel-%) og utility-skade er gennemsnit pr. map, præcis som på powerstats.dk. Sammenlægningen er kontrolleret mod PowerStats' egne totaler og gav 0 i afvigelse.

Alle grafikker kan få en **Auto-OUT**, så de forsvinder selv efter et antal sekunder.

## 3b. Rundown og queue

- **Rækkefølge:** Træk i ⋮⋮ for at flytte et element, eller brug ↑ og ↓.
- **⧉** duplikerer et element. **✎** redigerer det. **✕** sletter det (klik to gange for at bekræfte).
- **Klik** på et element for at se det i preview. **Dobbeltklik** eller **TAKE** sender det på skærmen.
- **NÆSTE ▶** viser det næste element, og **◀** viser det forrige.
- **OUT** fjerner grafikken.
- Når der skiftes grafik, animeres den gamle altid ud, før den nye kommer ind.

## 4. Hotkeys

Hotkeys virker overalt i Windows, også når OBS eller spillet er i fokus.

- **Globale hotkeys:** Indstillinger → Hotkeys. Her sætter du Næste, Forrige, TAKE og OUT. Standard er **F9 = Næste** og **F10 = OUT**.
- **Hotkey pr. element:** Redigér et element og udfyld feltet *Hotkey*. Første tryk viser grafikken, og andet tryk tager den ud.
- Brug helst F-taster, numpad-taster eller Ctrl/Alt + en tast. En hotkey på et almindeligt bogstav blokerer bogstavet i alle programmer.
- Står der *"optaget af et andet program"*, bruger et andet program allerede tasten. Det kan f.eks. være OBS, Discord eller NVIDIA. Vælg en anden tast.

**Stream Deck (valgfrit):** Brug handlingen *Website* med GET til en af disse adresser:
- `http://localhost:8787/api/cmd?cmd=next` (også `prev`, `take` og `out`)
- `http://localhost:8787/api/cmd?cue=3` viser eller skjuler element nr. 3

## 5. Placering, skala og lås

Vælg et element i rundown. I preview kan du nu:

- **Trække** grafikken til en ny plads.
- **Scrolle** på grafikken for at ændre skala. Du kan også bruge X, Y og Skala-felterne.
- **Snap** fastgør til midten og til kanten af sikkerhedsområdet (den stiplede ramme).
- **Brug på alle af typen** kopierer position og skala til alle grafikker af samme type.
- **🔓 Lås** låser grafikken, så den ikke kan flyttes ved et uheld. **Lås alle** låser hele rundown, inden showet starter.
- **Vælg preview-baggrund…** lader dig lægge et screenshot af jeres scene bag grafikken, så du kan se, hvor den skal sidde.

**Fri tilpasning:**
- Hjørnerne skalerer grafikken.
- Siderne gør panelet bredere eller smallere. Indholdet flyttes rundt, så teksten strækkes ikke.
- Feltet *Rotation* drejer grafikken.
- Under **🎨 Tilpas udseende** kan du sætte grafikken til **⛶ Fuld skærm** (det kan også vælges direkte, når grafikken tilføjes eller redigeres) (den tilpasses skærmens 16:9-format og fylder hele billedet; værterne fordeles jævnt og gøres store), ændre baggrundens gennemsigtighed, **tekststørrelsen** for al tekst i grafikken, størrelsen på sekundær tekst, runde hjørner og accentfarve. Du kan også skjule showets logo eller underteksten for netop den grafik.

Hvis du flytter en grafik, mens den er LIVE, glider den også på plads i OBS.

## 6. Logoer

- **Munk & Dani-logoet** vises øverst til højre på alle grafikker. Du kan skifte det eller slå det fra under Indstillinger → Logoer.
- **PowerStats.dk** (ikon og navn) vises altid nederst på grafikken. PowerStats kræver det, når deres data er på skærmen.

## 7. Spillerbilleder

Spillerbilleder og holdlogoer hentes automatisk fra PowerStats og gemmes i `data\ps_photos`.

Vil du bruge dit eget billede, så gå til fanen **Spillere & billeder** og vælg **Eget billede**. Dit billede bruges så i stedet for PowerStats-fotoet. En udskåret PNG med gennemsigtig baggrund ser bedst ud på MVP-kortet, fordi holdlogoet så kan ses bag spilleren.

Fra spillerlisten kan du også lægge en spiller direkte i rundown med **+ Fokus** eller **+ Lower**.

**Flyt billedet op eller ned (MVP og spillerfokus):** Klik på **🖼** ud for grafikken. Under *Billedets placering på kortet* kan du bruge skyderne **Op / ned** og **Størrelse**. Du kan også trykke **✥ Træk i billedet** og så trække op eller ned direkte i preview. Scroll for at ændre størrelsen. Flytter du billedet op, kommer mere af kroppen med. Det gælder kun den ene grafik, og det slår igennem i OBS med det samme.

**Billede kun til én grafik:** Klik på **🖼** ud for grafikken i rundown. Så åbner sektionen **Spillerbilleder kun for denne grafik** under preview. Vælg derefter **Brug andet billede** ud for spilleren. Er grafikken LIVE, skifter billedet i OBS med det samme, uden at grafikken animeres ind igen. Billedet bruges kun i den grafik, og alle andre grafikker beholder det normale billede. Med **✕** går du tilbage til standardbilledet. Billederne gemmes i `data\item_photos`.

## Data

Programmet bruger de samme endpoints som powerstats.dk selv:
- playoff-statistik
- ligastatistik (`scope=ligaen`)
- holdtrupper og ligastillingen

Ingen af dem kræver en API-nøgle.

- Data caches i 60 sekunder. Vælg **Hent data igen** under Indstillinger for at hente med det samme.
- Hvis nettet falder ud, bruger programmet den senest gemte kopi.

## Filer

```
PowerOverlay.exe   programmet
config.json        indstillinger og hotkeys (oprettes automatisk)
data\              rundown, billeder, logoer, cache og log (powerOverlay.log)
```

Data-mappen ligger ved siden af exe-filen. Tag den med, hvis du flytter programmet.
