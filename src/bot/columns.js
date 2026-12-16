/**
 * Text columns for Components V2 cards, which have none of their own. Discord shows text in gg sans,
 * so columns are lined up with ordinary spaces, using the letter widths of that font (1/1000 em).
 * Other space characters have a different width in the Discord app.
 */
const REGULAR = [ // characters 32 to 126
  220, 234, 348, 634, 559, 704, 613, 178, 308, 308, 400, 490, 242, 408, 242, 438, 584, 356, 519, 546, 556, 536, 535, 458, 528, 535, 242, 242, 490, 490, 490, 477,
  905, 644, 612, 636, 658, 560, 545, 670, 670, 242, 513, 605, 556, 838, 681, 684, 607, 684, 623, 556, 532, 668, 602, 816, 588, 590, 551, 310, 438, 310, 450, 508,
  265, 509, 553, 504, 553, 507, 337, 503, 538, 228, 228, 488, 253, 812, 528, 530, 553, 553, 377, 452, 383, 528, 472, 702, 458, 470, 438, 347, 240, 347, 490,
];
const BOLD_LABELS = { 'Department': 5352, 'Submitted By': 5968, 'Date / Time': 5217, 'Total QTY': 4440, 'Notes': 2651 };
const SPACE = 220;
const OTHER = 550; // accented letters and anything else

const textWidth = (text) => [...text].reduce((sum, c) => sum + (REGULAR[c.charCodeAt(0) - 32] ?? OTHER), 0);

// Returns the line and where each cell really starts
function line(cells, starts, cellWidth, format) {
  let x = 0;
  let text = '';
  const actual = cells.map((cell, i) => {
    if (i > 0) {
      const spaces = Math.max(2, Math.round((starts[i] - x) / SPACE));
      text += ' '.repeat(spaces);
      x += spaces * SPACE;
    }
    const start = x;
    text += format(cell);
    x += cellWidth(cell);
    return start;
  });
  return { text, actual };
}

/**
 * Bold labels with their values below. `labels` must be keys of BOLD_LABELS; `starts` are the
 * positions of the columns in 1/1000 em. `format` is applied to each value, e.g. to escape markdown.
 */
function columns(labels, values, starts, format) {
  const header = line(labels, starts, label => BOLD_LABELS[label], label => `**${label}**`);
  return `${header.text}\n${line(values, header.actual, textWidth, format).text}`;
}

module.exports = { columns, textWidth };
