// Eldre lagrede utfordringer og runder kan inneholde den tidligere overskriften.
export const previousYearTitle = 'Hvilket år skjedde dette? Åpne ledetrådene én om gangen.';
export const yearTitle = 'Hvilket år skjedde dette?';

export function questionTitle(question) {
  return question.question === previousYearTitle ? yearTitle : question.question;
}
