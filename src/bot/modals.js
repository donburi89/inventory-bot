const {
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  LabelBuilder,
  FileUploadBuilder,
  StringSelectMenuBuilder,
  ActionRowBuilder
} = require('discord.js');

/**
 * Stage 2 modal (SOLD / RETURNED / REPAIRED) — notes + photo upload.
 */
function stage2ProofModal(submissionId, action) {
  const modal = new ModalBuilder()
    .setCustomId(`modal_s2_${action}_${submissionId}`)
    .setTitle(`${action} — Proof`);

  const notesInput = new TextInputBuilder()
    .setCustomId('action_notes')
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(false)
    .setMaxLength(1000) // the handler also checks the whole proof message fits Discord's 2000 chars
    .setPlaceholder(`Any context about this ${action.toLowerCase()}…`);

  const notesLabel = new LabelBuilder()
    .setLabel('Notes (optional)')
    .setTextInputComponent(notesInput);

  const fileUpload = new FileUploadBuilder()
    .setCustomId('proof_photo')
    .setMinValues(1)
    .setMaxValues(5)
    .setRequired(true);

  const fileLabel = new LabelBuilder()
    .setLabel('Proof photo(s)')
    .setDescription(`Upload 1–5 images as proof of ${action.toLowerCase()}`)
    .setFileUploadComponent(fileUpload);

  modal.addLabelComponents(notesLabel, fileLabel);
  return modal;
}

/**
 * Sunday modal — shared for both Stage 1 TRANSFERRED and Stage 2 SOLD/RETURNED.
 * Sales uploads proof directly, no Ops confirmation required.
 * customId: modal_sunday_<action>_<submissionId>
 */
function sundayProofModal(submissionId, action) {
  const modal = new ModalBuilder()
    .setCustomId(`modal_sunday_${action}_${submissionId}`)
    .setTitle(`${action} — Sunday Proof`);

  const notesInput = new TextInputBuilder()
    .setCustomId('sunday_notes')
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(false)
    .setMaxLength(1000) // the handler also checks the whole proof message fits Discord's 2000 chars
    .setPlaceholder(`Any context about this ${action.toLowerCase()}…`);

  const notesLabel = new LabelBuilder()
    .setLabel('Notes (optional)')
    .setTextInputComponent(notesInput);

  const fileUpload = new FileUploadBuilder()
    .setCustomId('proof_photo')
    .setMinValues(1)
    .setMaxValues(5)
    .setRequired(true);

  const fileLabel = new LabelBuilder()
    .setLabel('Proof photo(s)')
    .setDescription(`Upload 1–5 images as proof`)
    .setFileUploadComponent(fileUpload);

  modal.addLabelComponents(notesLabel, fileLabel);
  return modal;
}

/**
 * Split popup: Sales picks the returned items, then how many of each. Everything else counts as sold.
 * One number for all items fits 120 of the first 125 splits; "Different amounts" opens the typed
 * split (splitResolveModal). Returns null when the items don't fit in one Discord list.
 */
function splitPickModal(submissionId, items) {
  if (items.length > 25) return null;
  const maxQty = Math.max(...items.map(item => Number(item.qty) || 0));

  const fields = [
    new LabelBuilder()
      .setLabel('What was returned?')
      .setDescription('Pick only the items that came back. Everything else counts as sold.')
      .setStringSelectMenuComponent(
        new StringSelectMenuBuilder()
          .setCustomId('returned_items')
          .setPlaceholder('Choose items…')
          .setMaxValues(items.length)
          .addOptions(items.map((item, index) => ({
            value: String(index),
            label: `${item.qty}× ${item.item_name || item.sku}`.slice(0, 100),
            description: String(item.sku).slice(0, 100),
          })))
      ),
  ];

  // No default on purpose: a split is final once Ops confirms, so the amount must be a choice.
  if (maxQty > 1) {
    const amounts = Array.from({ length: Math.min(maxQty - 1, 23) }, (_, i) => i + 1);
    fields.push(new LabelBuilder()
      .setLabel('How many of each?')
      .setStringSelectMenuComponent(
        new StringSelectMenuBuilder()
          .setCustomId('returned_amount')
          .setPlaceholder('Choose a number…')
          .addOptions(
            { value: 'all', label: 'All pieces' },
            ...amounts.map(n => ({ value: String(n), label: `${n} of each`, ...(n > 1 && { description: 'Or all of an item that has fewer' }) })),
            { value: 'different', label: 'Different amounts', description: 'You enter the numbers for each item next' },
          )
      ));
  }

  // Same custom ID and proof fields as the normal proof popup, plus these on top.
  return stage2ProofModal(submissionId, 'RESOLVED')
    .setTitle('Split')
    .spliceLabelComponents(0, 0, ...fields);
}

/**
 * Split modal — allows entering S/R/X values per SKU.
 * batchSkus is an array of up to 5 items.
 */
function splitResolveModal(submissionId, batchSkus, batchIndex, batchTotal, sourcePrefix) {
  const modal = new ModalBuilder()
    .setCustomId(`modal_split_${batchIndex}_${sourcePrefix}_${submissionId}`)
    .setTitle(`Split — batch ${batchIndex}/${batchTotal}`);

  const rows = batchSkus.map((item, idx) => {
    const title = `${item.sku} × ${item.qty} — ${item.item_name || 'Item'}`;
    const truncatedTitle = title.length > 45 ? title.substring(0, 42) + '...' : title;

    const input = new TextInputBuilder()
      .setCustomId(`sku_${idx}`)
      .setLabel(truncatedTitle)
      .setStyle(TextInputStyle.Short)
      .setRequired(true)
      .setPlaceholder(`e.g. ${item.qty} Sold, 0 Returned`)
      .setValue(`${item.qty} Sold, 0 Returned`);

    return new ActionRowBuilder().addComponents(input);
  });

  modal.addComponents(...rows);
  return modal;
}

function opsNoteModal(submissionId, existingNote = '') {
  const modal = new ModalBuilder()
    .setCustomId(`modal_opsnote_${submissionId}`)
    .setTitle('Operations Note');

  const noteInput = new TextInputBuilder()
    .setCustomId('note')
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(true)
    .setMaxLength(1000)
    .setPlaceholder('Note from operations (overwrites previous)…')
    .setValue(existingNote || '');

  const noteLabel = new LabelBuilder()
    .setLabel('Operations Note')
    .setTextInputComponent(noteInput);

  modal.addLabelComponents(noteLabel);
  return modal;
}

module.exports = { stage2ProofModal, sundayProofModal, splitPickModal, splitResolveModal, opsNoteModal };
