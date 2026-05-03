/**
 * Sunday Mode helper — Asia/Manila timezone.
 *
 * On Sundays, Sales department can:
 *   - Click Stage 1 TRANSFERRED themselves (with photo proof, no Ops confirmation)
 *   - Click Stage 2 SOLD / RETURNED themselves (with photo proof, no Ops confirmation)
 *   - REPAIRED is NOT available to Sales on Sundays
 *
 * Non-Sales requests are unaffected — Ops handles them as normal.
 */

const MANILA_TZ = 'Asia/Manila';

/**
 * Returns true if the current time is Sunday in Asia/Manila timezone.
 */
function isSunday() {
  const now  = new Date();
  const day  = new Intl.DateTimeFormat('en-US', {
    timeZone: MANILA_TZ,
    weekday: 'long',
  }).format(now);
  return day === 'Sunday';
}

/**
 * Returns true if Sunday mode applies for this interaction.
 * Conditions: it must be Sunday AND the request must be from Sales department.
 *
 * @param {string} department - the department from the embed field
 */
function isSundayMode(department) {
  if (!isSunday()) return false;
  return String(department || '').trim().toLowerCase() === 'sales';
}

module.exports = { isSunday, isSundayMode };
