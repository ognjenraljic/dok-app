# Dok

**Skeniran papir u tekst koji možeš da mijenjaš, a fakture u Excel. Sve ostaje na tvom računaru.**

Dok je besplatna aplikacija za Mac i Windows koja razumije naša slova, u latinici i ćirilici. Nema naloga, reklama ni slanja fajlova na server.

![Sken lijevo, tekst koji se mijenja desno](slike/dokument.webp)

## Preuzimanje

Instaleri su na stranici [Releases](../../releases/latest):

- **Mac** (Apple čip, M1 i noviji): `Dok-x.y.z-mac-arm64.dmg`
- **Windows** (64-bitni): `Dok-x.y.z-windows-x64.exe`

Instaleri nisu potpisani plaćenim certifikatom, pa sistem upozori pri prvom otvaranju:

- **Mac:** System Settings, Privacy & Security, Open Anyway
- **Windows:** More info, Run anyway

## Šta radi

### Skeniran dokument

- Prima PDF, JPG, PNG, TIFF, BMP, WEBP i DOCX, jedan fajl ili cijeli folder.
- Prepoznaje latinicu i ćirilicu: Č, Ć, Š, Ž, Đ, DŽ i Ч, Ћ, Џ, Љ, Њ, Ђ.
- Popravlja PDF i Word sa pogrešnom kodnom stranom („^lan“ i „Èlan“ postaju „Član“).
- Ispravlja nagnut, položen i naopako okrenut papir.
- Zadržava naslove, tabele, poravnanje, logo i pečat.
- Označi riječi u koje nije siguran i pokaže isječak skena za provjeru.
- Čuva kao uređen PDF, PDF sa izgledom skena u kojem tekst može da se traži, Word ili običan tekst.

### Fakture

![Podaci iz fakture i spisak faktura](slike/fakture.webp)

- Čita fakture iz PDF-a, Worda i sa skena, više njih odjednom.
- Izdvaja isporučioca, primaoca, JIB, PIB ili OIB, PDV broj, bankovne račune, datume, stavke, stope i iznose.
- Provjerava zbirove, PDV, kontrolne cifre i brojeve računa.
- Pravi Excel sa šest povezanih listova: Fakture, Stavke, Po dobavljačima, Po primaocima, PDV po stopama i Provjera. Postoje i JSON i CSV.
- Pamti tip fakture: koje kolone hoćeš, kojim redom i pod kojim nazivima.
- Može da dopisuje nove redove u istu Excel tabelu. Prije upisa napravi kopiju, a dopisivanje može da se poništi.

### Pomoć

Dugme **Pomoć** (ili F1) otvara 18 tema sa primjerima koje možeš da isprobaš.

![Pomoć u aplikaciji](slike/pomoc.webp)

## Privatnost

Čitanje, prepoznavanje i čuvanje rade na tvom računaru, bez interneta. Pristup mreži je u aplikaciji blokiran. Jedini izuzetak je [Ollama](https://ollama.com) na istom računaru, ako je pokreneš i uključiš u Podešavanjima.

## Granice

- Provjereno je na izmišljenim probnim skenovima i fakturama. Prije važnog posla uporedi rezultat sa originalom.
- Rukopis se ne čita. Potpis i pečat ostaju kao slika.
- Dvije fakture na istoj strani daju jednu.
- Tabela u koju Dok dopisuje mora biti zatvorena u Excelu.
- Stari `.doc` prvo sačuvaj kao `.docx`, a PDF sa lozinkom prvo otključaj.

## Za programere

Treba ti Node.js 24.

```bash
npm ci
npm start            # razvoj
npm test             # testovi
npm run mac          # instaler za Mac sa Apple čipom
npm run mac:intel    # instaler za Intel Mac (nije isproban)
npm run win          # instaler za Windows
```

Aplikacija ima ugrađenu provjeru, ista se koristi na Macu i Windowsu:

```bash
Dok --provjera="a.pdf|b.jpg" --izlaz=folder --vrsta=dokument|faktura|ui|novo|pomoc|pomoc-usko --snimci
node scripts/tacnost.mjs folder        # poredi sa test/skenovi/tacno
```

| Dio | Gdje |
|---|---|
| Glavni proces, dozvole, štampa u PDF | `src/main/` |
| Obrada slike i čitanje teksta | `src/core/ocr/` |
| Raspored strane i kodne strane | `src/core/doc/` |
| Prepoznavanje i provjera faktura | `src/core/invoice/` |
| Excel, JSON, CSV i Word | `src/core/export/` |
| Izgled i Pomoć | `src/ui/` |

Svi uzorci u folderu `test` su izmišljeni. Firme, brojevi i adrese ne pripadaju stvarnim osobama ni firmama.

## Licenca

Kod je pod licencom [MIT](LICENSE). Dijelovi koje Dok koristi imaju svoje licence: Tesseract.js i pdf.js (Apache 2.0), Electron, pdf-lib, ExcelJS, docx i UTIF (MIT), Mammoth (BSD 2), fontovi Onest, Arimo i Tinos (OFL).
