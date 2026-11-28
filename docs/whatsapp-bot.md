# Bot WhatsApp: dalla guida gratuita al tour prenotato

Chi commenta GUIDE su Instagram riceve la guida su WhatsApp dopo aver risposto a
quattro domande. Da lì il sistema lavora da solo:

- **ManyChat** gestisce il numero WhatsApp, i bottoni e i template approvati da Meta.
- **Il sito** (`server/bot.js`) salva i lead, sceglie il tour da proporre con i
  posti veri presi dal CRM, risponde alle domande libere con Claude e ogni giorno
  alle 17 (ora di Roma) fa partire i messaggi della sequenza.
- **Il CRM** (Tour → Lead WhatsApp, Tour → Bot WhatsApp) mostra lead, messaggi
  mandati, conversazioni e impostazioni.

Chi prenota sul sito con la stessa email o lo stesso numero esce da solo dalla
sequenza di vendita e riceve solo i messaggi "arrivo" e "dopo il viaggio".

## 1. Segreti su Cloudflare (progetto Pages `romesomuch`)

| Segreto | Da dove | Stato |
|---|---|---|
| `BOT_KEY` | generato da noi; va anche nell'header `X-Bot-Key` delle External Request di ManyChat | impostato |
| `ANTHROPIC_API_KEY` | console.anthropic.com → API keys | da impostare |
| `MANYCHAT_API_KEY` | ManyChat → Settings → API → Generate token | da impostare |
| `CRON_KEY` | c'era già, lo usa anche il Worker | ok |

Comando, dal Terminale, nella cartella del progetto (incolla il valore quando lo chiede):

```
npx wrangler pages secret put ANTHROPIC_API_KEY --project-name romesomuch
npx wrangler pages secret put MANYCHAT_API_KEY --project-name romesomuch
```

## 2. Campi personalizzati in ManyChat

Settings → Fields → New field, tutti di tipo **Text**:

- domande: `arrival_month`, `arrival_day`, `nights`, `party`, `interest`, `marketing_consent`, `source_post`
- risposta del sito al lead: `tour_title`, `tour_url`, `tour_price`, `availability`
- risposta del bot: `bot_reply`, `bot_link`, `bot_link_title`, `bot_handoff`
- sequenza (li scrive il sito prima di ogni messaggio): `rsm_tour`, `rsm_tour_url`, `rsm_tour_price`, `rsm_availability`, `rsm_days_to_arrival`

## 3. Flusso Instagram: commento GUIDE

1. Trigger: commento con la parola `GUIDE` sotto un Reel o un post (e la stessa parola in DM o in risposta a una storia).
2. Risposta privata: *"Here's your RomeSoMuch Rome guide 🍝 We send it on WhatsApp, so you can text us anytime while you're in Rome."*
3. Bottone **[Get it on WhatsApp]** che apre il link WhatsApp di ManyChat (Growth Tools → WhatsApp → Ref URL) con il testo già scritto `GUIDE`.

Il cliente scrive per primo su WhatsApp: la conversazione è gratuita per 24 ore e il numero è verificato.

## 4. Flusso WhatsApp "Guida" (parola chiave GUIDE)

1. *"Ciao! Before I send your guide, 4 quick questions so we can tailor it 🙂 When do you land in Rome?"*
   Un bottone per ciascuno dei prossimi mesi (WhatsApp ne mostra fino a 10 in una lista) e **[Not sure yet]**.
   Ogni bottone: *Set custom field* `arrival_month` = `2027-01`, `2027-02`… (anno-mese).
2. Se ha scelto un mese: *"Which day? (just the number, e.g. 14)"*, User Input → `arrival_day`.
3. *"How many nights?"*: **[1–2] [3–4] [5+]**, salva in `nights`.
4. *"Who's coming?"*: **[Couple] [Friends] [Family] [Solo]**, salva in `party`.
5. *"What do you love most?"*: **[Food] [Vespa & views] [Art & history] [Hands-on classes] [I live in Rome]**, salva in `interest`.
6. Consenso, separato dalla guida (GDPR: la guida arriva comunque):
   *"Can we text you a few tips the week before your trip, with the best spots still free?"* **[Yes please] [Just the guide]**, salva in `marketing_consent` (`yes` / `no`).
7. **External Request** (Actions → External Request):
   - POST `https://romesomuch.com/api/bot/lead`
   - Header: `X-Bot-Key: <BOT_KEY>`, `Content-Type: application/json`
   - Body (i valori tra graffe si inseriscono dal selettore dei campi):
     ```json
     {
       "subscriber_id": "{{Contact Id}}",
       "name": "{{First Name}}",
       "phone": "{{Phone}}",
       "email": "{{Email}}",
       "language": "{{Language}}",
       "arrival_month": "{{arrival_month}}",
       "arrival_day": "{{arrival_day}}",
       "nights": "{{nights}}",
       "party": "{{party}}",
       "interest": "{{interest}}",
       "marketing_consent": "{{marketing_consent}}",
       "source_post": "{{source_post}}"
     }
     ```
   - Response mapping: `$.tour_title` → `tour_title`, `$.tour_url` → `tour_url`, `$.tour_price` → `tour_price`, `$.availability` → `availability`.
8. La guida: link a `https://romesomuch.com/…` (pagina della guida) + un vocale di Younes registrato una volta.
9. Il suggerimento, con la finestra ancora aperta (gratis):
   *"Our pick for your trip: {{tour_title}} ({{tour_price}}). Free on your dates: {{availability}}"* con bottone URL **[See & book]** → `{{tour_url}}`.
   Condizione: se `availability` è vuoto, togli la riga "Free on your dates".

## 5. Risposte libere: il bot

WhatsApp → Default Reply (si attiva quando il messaggio non corrisponde a nessuna parola chiave):

1. External Request POST `https://romesomuch.com/api/bot/answer`, stessi header, body:
   ```json
   { "subscriber_id": "{{Contact Id}}", "text": "{{Last Text Input}}" }
   ```
   Response mapping: `$.reply` → `bot_reply`, `$.link` → `bot_link`, `$.link_title` → `bot_link_title`, `$.handoff` → `bot_handoff`.
2. Messaggio `{{bot_reply}}`.
3. Condizione `bot_link` non vuoto → bottone URL **[See dates & book]** → `{{bot_link}}`.
4. Condizione `bot_handoff` = `yes` → apri la conversazione in Live Chat (ti arriva anche un'email con il link WhatsApp del cliente).

Se il cliente scrive STOP il sito lo toglie dalla sequenza e risponde da solo.
Il bot risponde in circa 3–6 secondi; ManyChat ne aspetta 10. Se Claude non
risponde in tempo il cliente riceve *"Let me check with the team…"* e tu l'email.

## 6. I cinque messaggi della sequenza

Ogni passo è un flusso ManyChat che **inizia con un template WhatsApp** (fuori
dalle 24 ore Meta accetta solo template approvati, categoria *Marketing*). Le
variabili del template si riempiono con i campi `rsm_*` che il sito scrive appena
prima di far partire il flusso. Dopo il tap su un bottone la finestra è aperta:
il resto del flusso manda il link `{{rsm_tour_url}}`.

| Passo (id nel CRM) | Quando parte | Template (inglese, da far approvare) | Bottoni |
|---|---|---|---|
| `d21` | 21–8 giorni prima, se non ha prenotato | Hi {{1}}! Just 3 weeks until Rome 🇮🇹 Want our pick for your trip? Guests love the {{2}}, and it's free on {{3}}. | [Show me] [Already planned] |
| `d7` | 7–3 giorni prima, se non ha prenotato | Hi {{1}}, one week to go! The {{2}} still has seats during your stay: {{3}}. Want the link? | [Yes, send it] [Not this time] |
| `d2` | 2–1 giorni prima, se non ha prenotato | {{1}}, see you in Rome in 2 days! Last seats for the {{2}}: {{3}}. | [See dates] |
| `arrival` | il giorno di arrivo, a tutti | Welcome to Rome, {{1}}! 🍝 Anything you need while you're here, just write to us. Free evening? The {{2}} has seats: {{3}}. | [Show me] |
| `after` | 1–3 giorni dopo la partenza, solo a chi ha prenotato | Grazie {{1}}! We hope Rome was everything you dreamed of. Would you leave us a quick review? It means a lot to a small team 🙏 | [Leave a review] (URL della scheda Google) |

Variabili: {{1}} = First Name, {{2}} = `rsm_tour`, {{3}} = `rsm_availability`.

L'id di ogni flusso (es. `content20261128123456_789012`) si copia dall'indirizzo
del flusso in ManyChat e si incolla in CRM → Tour → Bot WhatsApp → Impostazioni.
Un passo senza id non parte. Poi **Sequenza: Accesa**.

Ogni lead riceve al massimo 4 template promozionali. Il primo giorno (quando ha
appena preso la guida) non riceve niente dalla sequenza.

## 7. Meta, una volta sola

1. Numero dedicato (SIM nuova) — non il numero personale.
2. Meta Business Suite → verifica dell'azienda (P.IVA, documenti).
3. ManyChat → Settings → WhatsApp → collega il numero, nome visualizzato "RomeSoMuch".
4. Template della tabella sopra: ManyChat → Settings → WhatsApp → Message Templates, categoria Marketing, ~1 giorno per l'approvazione.

## Costi

- Claude (`claude-opus-5-5`, effort basso, catalogo in cache): circa 1 centesimo a risposta.
- Template WhatsApp Marketing: 2–12 centesimi l'uno secondo il paese di chi riceve.
- ManyChat Pro: in base ai contatti.

## Dove sta il codice

- `server/bot.js` — lead, risposte, sequenza, API del CRM
- `functions/api/bot/[[path]].js` — endpoint per ManyChat e per il cron
- `src/pages/bot-catalog.json.ts` — testi delle esperienze per il bot, generati dal sito
- `src/lib/crm/bot.ts` — pagine del CRM
- `workers/report-reminder` — cron delle 16:00 UTC che chiama `/api/bot/sequence`
- `migrations/0028_trip_leads.sql` — tabelle
