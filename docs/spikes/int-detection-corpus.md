# INT detection corpus (French appointments)

Test data for parcel INT-6 (`server/src/intake/frenchAppointments.ts`). The sentences are French runtime data on purpose; headings and notes are English.

Reference clock: Friday 2026-12-04 10:00, Europe/Paris. Expected is the local timestamp; `∅` means no suggestion card. Rows 1 to 30 are nominally positive, rows 31 to 45 are negative; rows 23, 24 and 26 are special (see notes).

Notes:

- Rows 23, 24 and 26 are owner-validation items (all-day span, date only, past day). Rows 24 (no intent word) and 26 (past day) are negatives, so the effective negatives are 17 (rows 24, 26, 31 to 45). Row 23 (all-day span) is excluded from the recall denominator. The timed positives are therefore 27 (rows 1 to 30 without 23, 24, 26): this is the recall denominator.
- Expected values are the framing author's own and not independent of the development set: precision figures from this set are orders of magnitude, not the real precision. INT-6 gates on a distinct held-out set (100 sentences, 40 negatives) (the 200 hand-labelled real mails need owner data and are a measured gate of INT-16, processed locally).
- Gates: card precision at least 95 %, recall at least 85 % on explicit date-and-time sentences, exact time at least 95 % of correct cards, 0 cards on the 17 negatives, each parse under 20 ms, 100 KB input cap.

| # | Sentence | Expected |
|---|---|---|
| 1 | On se voit mardi à 14h pour le point budget | 2026-12-08 14:00 |
| 2 | rdv mardi 14h | 2026-12-08 14:00 |
| 3 | RDV mardi 14h au bureau | 2026-12-08 14:00 · place "bureau" |
| 4 | Le 12 décembre à 10h30 au bureau | 2026-12-12 10:30 · place "bureau" |
| 5 | Rendez-vous le 12/12 à 10h30 | 2026-12-12 10:30 |
| 6 | Rendez-vous le 12/12/2026 à 9h | 2026-12-12 09:00 |
| 7 | Demain à 9h devant la gare | 2026-12-05 09:00 · place "la gare" |
| 8 | Après-demain 16h30, salle Hugo | 2026-12-06 16:30 · place "salle Hugo" |
| 9 | Lundi prochain à 11h | 2026-12-07 11:00 |
| 10 | Mercredi 9 à 15h | 2026-12-09 15:00 |
| 11 | Jeudi 10 décembre 2026 à 18h00 | 2026-12-10 18:00 |
| 12 | Je suis disponible vendredi à 10 h 15 | 2026-12-04 10:15 |
| 13 | Appel prévu le 15 janvier à 17h | 2027-01-15 17:00 |
| 14 | On déjeune le 8 décembre à midi ? | 2026-12-08 12:00 |
| 15 | Réunion samedi matin à 8h45 | 2026-12-05 08:45 |
| 16 | Le point est fixé au 14/12 à 14h | 2026-12-14 14:00 |
| 17 | Rendez-vous lundi 7 décembre à 9h30, 12 rue de la Paix | 2026-12-07 09:30 · place "12 rue de la Paix" |
| 18 | Passe me voir mardi prochain vers 17h | 2026-12-08 17:00 |
| 19 | Nous nous retrouvons dans deux jours à 10h | 2026-12-06 10:00 |
| 20 | Je vous propose jeudi 14h ou vendredi 16h | 2026-12-10 14:00 (+ other slot 16:00 le 11/12) |
| 21 | Visio ce soir à 20h | 2026-12-04 20:00 |
| 22 | Rdv demain 8h30 chez le client | 2026-12-05 08:30 · place "chez le client" |
| 23 | Séminaire du 20 au 21 décembre | all day 20-21/12 (card only with an intent word) |
| 24 | Livraison prévue le 18 décembre | ∅ (no appointment intent word; date only) |
| 25 | La signature aura lieu le mardi 22 décembre à 15h chez le notaire | 2026-12-22 15:00 · place "chez le notaire" |
| 26 | Le 1er décembre à 9h | ∅ (past date) |
| 27 | Rendez-vous à 14h30 mardi | 2026-12-08 14:30 |
| 28 | On se call mercredi à 11h00 ? | 2026-12-09 11:00 |
| 29 | Peux-tu passer à 16h ? | 2026-12-04 16:00 |
| 30 | Réunion équipe le 3 février 2027 à 10h | 2027-02-03 10:00 |
| 31 | On se voit bientôt | ∅ |
| 32 | À très vite, bonne journée | ∅ |
| 33 | Je reviens vers vous la semaine prochaine | ∅ |
| 34 | Merci pour votre retour du 3 décembre | ∅ |
| 35 | Facture n° 2026-1204 du 30/11/2026, échéance à 30 jours | ∅ |
| 36 | Nous avons échangé hier à 17h, je confirme ma demande | ∅ |
| 37 | Mon numéro : 06 12 14 16 18 | ∅ |
| 38 | La réunion de mardi dernier était très utile | ∅ |
| 39 | Il y a 14 invités à la conférence | ∅ |
| 40 | Disponible du lundi au vendredi de 9h à 18h (horaires d'ouverture) | ∅ |
| 41 | Je serai en congé le 24 décembre | ∅ |
| 42 | Réponse sous 48h | ∅ |
| 43 | Cordialement, rdv dans le futur | ∅ |
| 44 | Voir le devis du 12/10/2026 | ∅ |
| 45 | On en reparle quand tu veux | ∅ |
