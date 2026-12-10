// Text, der von Menschen kommt, sicher in HTML setzen.
//
// Die App baut ihre Oberfläche aus Zeichenketten und setzt sie über
// `innerHTML`. Solange dort nur eigene Inhalte landen, ist das harmlos. Zwei
// Stellen sind es aber nicht:
//
//   · der Anzeigename in der Bestenliste — den setzt jeder selbst, und LESEN
//     dürfen ihn alle Angemeldeten. Wer sich `<img src=x onerror=…>` nennt,
//     führt sonst Code im Browser der anderen aus.
//   · der eigene Merksatz — nur für einen selbst sichtbar, aber ein `<` darin
//     würde die Anzeige zerlegen.
//
// Deshalb: alles, was ein Mensch eingetippt hat, geht durch `escapeHtml`.

const ERSATZ = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, z => ERSATZ[z]);
}

// ── Laden und Fehler ─────────────────────────────────────────────────────────

// Ladeanzeige mit drehendem Kreis (klein: für Widgets und Kacheln).
export function ladeHtml(text = 'Lädt …', klein = false) {
  return `<div class="laden${klein ? ' klein' : ''}" role="status"><span class="kreisel" aria-hidden="true"></span><span>${escapeHtml(text)}</span></div>`;
}

// Technische Fehlermeldungen (Supabase, Browser) in verständliches Deutsch.
export function fehlerText(err) {
  const m = String(err?.message || err || '');
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'Du bist offline. Sobald wieder Netz da ist, geht es weiter.';
  if (/Invalid login credentials/i.test(m)) return 'E-Mail oder Passwort stimmt nicht.';
  if (/Email not confirmed/i.test(m)) return 'Die E-Mail-Adresse ist noch nicht bestätigt.';
  if (/rate limit|too many requests|429/i.test(m)) return 'Zu viele Versuche hintereinander. Bitte eine Minute warten.';
  if (/JWT|expired|refresh token|not authenticated|401/i.test(m)) return 'Die Anmeldung ist abgelaufen. Bitte neu anmelden.';
  if (/Failed to fetch|NetworkError|Load failed|network|fetch|ERR_NAME|resolve/i.test(m)) {
    return 'Der Server antwortet nicht. Bist du online? Wenn ja, ist die Datenbank vielleicht gerade pausiert (Supabase).';
  }
  if (/5\d\d|server error|Service Unavailable/i.test(m)) return 'Der Server hat gerade ein Problem. Bitte gleich nochmal versuchen.';
  return m ? `Etwas ist schiefgegangen: ${m}` : 'Etwas ist schiefgegangen.';
}

// Fehlerkasten mit Knöpfen ([{ a: 'nochmal', text: 'Nochmal versuchen', haupt: true }]).
export function fehlerHtml(err, knoepfe = []) {
  return `<div class="fehlerbox" role="alert"><div>⚠ ${escapeHtml(fehlerText(err))}</div>
    ${knoepfe.length ? `<div class="zeile">${knoepfe.map(k => `<button data-a="${escapeHtml(k.a)}"${k.haupt ? ' class="haupt"' : ''}>${escapeHtml(k.text)}</button>`).join('')}</div>` : ''}</div>`;
}
