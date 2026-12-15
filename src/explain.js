// Stay Live — spiegazioni di una riga, toccabili (<details>: nessun codice, accessibile da tastiera e lettori di schermo).
const TEXT = {
  clv: ["Cos'è il CLV?", "Confronta la quota a cui hai giocato con l'ultima quota prima del calcio d'inizio. Se la tua era più alta hai preso un prezzo migliore del mercato: è un buon segno nel lungo periodo, anche se la singola partita va male."],
  xg: ["Cosa sono gli xG?", "I gol attesi: quanti gol una squadra avrebbe dovuto segnare per la qualità delle occasioni create, a prescindere dal risultato."],
  pressure: ["Cos'è la pressione?", "Quanto una squadra sta spingendo negli ultimi minuti, da tiri, tiri in porta e corner. Fotografa il momento: non è una previsione."],
  momentum: ["Cos'è il momentum?", "Il grafico mostra, minuto per minuto, quale squadra ha tenuto l'iniziativa: verso l'alto la casa, verso il basso la trasferta."],
  xgmodel: ["Perché confrontare «Solo gol» e «Con xG»?", "Il modello può stimare la forza delle squadre dai soli gol o mescolare anche gli xG. Si attiva la versione con xG solo se predice meglio, sulle stesse partite mai viste prima."],
  odds: ["Come leggere il movimento delle quote?", "Se la quota scende il mercato crede di più in quell'esito; se sale ci crede meno. «Migliore» e «mediana» sono tra i bookmaker nell'ultima rilevazione."],
};
export const EXPLAIN = Object.freeze(Object.fromEntries(Object.entries(TEXT).map(([k, [q, a]]) => [k, { q, a }])));
/** Riga toccabile con la spiegazione; `key` è una chiave di EXPLAIN. */
export function explainHtml(key) {
  const e = EXPLAIN[key];
  return e ? `<details class="ex"><summary>${e.q}</summary><p>${e.a}</p></details>` : "";
}
