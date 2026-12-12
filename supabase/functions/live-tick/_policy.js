// Versione snella per la Edge Function «live-tick»: serve solo l'elenco delle priorità usato dal Budget Manager (_budget.js). L'originale è functions/api/_policy.js.
export const TIERS = ["imminent", "today", "tomorrow", "week", "background"];
