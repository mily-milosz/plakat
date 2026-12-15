# Plakat

Generator plakatów z tras GPS. Wgrywasz ślad z biegu, roweru czy wędrówki, dobierasz styl
i pobierasz plik gotowy do druku – z mapą, tytułem, statystykami i profilem wysokości.

![Podgląd aplikacji](docs/podglad.png)

## Co potrafi

- **Trasy**: pliki GPX, TCX, KML i FIT (także spakowane `.gz`). Kilka plików naraz tworzy
  trasę wieloetapową – statystyki się sumują, a profil pokazuje granice etapów.
- **Układy**: klasyczny (mapa w ramce), pełny kadr (mapa na całym plakacie) i koło.
- **Formaty**: A4, A3, A2, 30 × 40, 40 × 50, 50 × 70 oraz kwadrat 50 × 50 cm, w pionie i w poziomie.
- **Styl**: siedem motywów kolorystycznych, cztery kroje pisma, własny kolor i grubość trasy.
- **Mapa**: podkład z dróg, wód i lasów, nazwy miejsc (po polsku, gdy istnieją), cieniowana rzeźba
  terenu, znaczniki startu i mety. Mapę można przesuwać i przybliżać bezpośrednio na plakacie.
- **Widok 3D**: pochylona i obrócona kamera nad wypiętrzonym terenem, z trasą ułożoną na zboczach;
  w miastach przy dużym zbliżeniu pojawiają się bryły budynków. Nachylenie, obrót i wypiętrzenie
  ustawia się suwakami albo bezpośrednio na mapie.
- **Teksty**: tytuł, podtytuł i cztery statystyki uzupełniają się z danych trasy (dystans,
  przewyższenie, czas ruchu, średnia prędkość lub tempo), a każde pole da się nadpisać.
- **Eksport**: PNG albo jednostronicowy PDF w dokładnym formacie papieru, 150–300 DPI.

![Widok 3D: góry i miasto](docs/widok-3d.png)

Wszystko dzieje się w przeglądarce – pliki tras nie są nigdzie wysyłane. Z sieci pobierane są
wyłącznie kafelki mapy.

## Uruchomienie

Strona jest w pełni statyczna i nie wymaga budowania. Potrzebny jest tylko dowolny serwer plików
(moduły JavaScript nie działają po otwarciu `index.html` prosto z dysku):

```sh
python3 -m http.server 8000
# potem otwórz http://localhost:8000
```

Przy każdej zmianie CSS lub JS trzeba podbić numer wersji (`v=…`) w `index.html` – inaczej
przeglądarka może przez kilka minut mieszać nowe pliki ze starymi z pamięci podręcznej.

Do publikacji wystarczy wrzucić zawartość repozytorium na dowolny hosting statyczny
(GitHub Pages, Cloudflare Pages, Netlify itp.).

## Struktura

| Ścieżka | Zawartość |
| --- | --- |
| `index.html`, `css/style.css` | interfejs |
| `js/app.js` | stan aplikacji, kontrolki, podgląd |
| `js/parse.js` | czytanie GPX / TCX / KML / FIT i liczenie statystyk |
| `js/themes.js` | motywy kolorystyczne i styl mapy |
| `js/poster.js` | geometria plakatu, typografia, profil wysokości |
| `js/export.js` | render w rozdzielczości do druku, PNG i PDF |
| `vendor/` | MapLibre GL JS (licencja BSD-3) |
| `fonts/` | Archivo, Fraunces, JetBrains Mono, Space Grotesk (licencja SIL OFL 1.1) |
| `sample/` | przykładowa trasa wczytywana na starcie |

## Dane i licencje map

- Mapa: © [OpenStreetMap](https://www.openstreetmap.org/copyright) (ODbL), kafelki wektorowe
  [OpenFreeMap](https://openfreemap.org) w schemacie OpenMapTiles. Podpis „© OpenStreetMap" jest
  drukowany na plakacie – licencja wymaga, żeby został.
- Rzeźba terenu: [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (Mapzen, AWS Open Data).
- Przykładowa trasa „Pętla wokół Tatr" ma geometrię wyznaczoną routerem OSRM na danych
  OpenStreetMap; czasy przejazdu są w niej wygenerowane sztucznie.

## Czego jeszcze nie ma

- Pobierania aktywności wprost ze Stravy. Wymaga to zarejestrowania aplikacji w Strava API
  i małego serwera do wymiany tokenów – na razie trasę trzeba wyeksportować do pliku GPX lub FIT.
- Zamawiania wydruków – strona kończy pracę na pliku PNG/PDF, który można zanieść do drukarni.
