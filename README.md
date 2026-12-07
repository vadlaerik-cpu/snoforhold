# Snøforhold på Sunnmøre

En nettside med temperatur, vind, nedbør siste døgn, snødybde og webkameraer for Reset (Volda skisenter), Eitrefjell og Hornindal.

Siden ligger gratis på GitHub Pages. En automatisk jobb (GitHub Actions) henter nye måledata fra Meteorologisk institutt hvert 15. minutt og publiserer siden på nytt. Klient-ID-en for Met ligger som en hemmelighet i GitHub og vises aldri på siden.

## Filer

- `index.html`: selve nettsiden
- `scripts/fetch-data.mjs`: henter data fra Frost og webkamerabilder. Stasjoner og kameraer står øverst i filen.
- `.github/workflows/oppdater.yml`: den automatiske jobben

## Oppsett (ca. 10 minutter)

1. **Klient-ID fra Met:** Registrer deg på https://frost.met.no/auth/requestCredentials.html. Du får en klient-ID på e-post.
2. **Nytt repo på GitHub:** Lag et nytt **offentlig** repo (gratis GitHub Pages krever offentlig repo), for eksempel `snoforhold`. Last opp alle filene i denne mappen, med samme mappestruktur (`.github/workflows/oppdater.yml` må ligge akkurat der).
3. **Legg inn nøkkelen:** I repoet, gå til *Settings → Secrets and variables → Actions → New repository secret*. Navn: `FROST_CLIENT_ID`, verdi: klient-ID-en din.
4. **Slå på Pages:** *Settings → Pages → Build and deployment → Source:* velg **GitHub Actions**.
5. **Kjør første gang:** *Actions → Oppdater snøforhold → Run workflow*. Etter et par minutter ligger siden på `https://<brukernavn>.github.io/snoforhold/`.

## Legge til en stasjon eller et kamera

Åpne `scripts/fetch-data.mjs`. Stasjoner legges til i `STATIONS` med SN-nummeret fra https://seklima.met.no, og kobles til et sted under `stations` i `PLACES`. Kameraer legges til under `cams` med en direkte lenke til bildet (.jpg).

## Datakilder

- Målinger: Meteorologisk institutt, Frost API (CC BY 4.0), inkludert vegstasjoner fra Statens vegvesen.
- Webkamera Reset: vti-ski.no. Webkamera Eitrefjell og Hornindal: via yr.no.
