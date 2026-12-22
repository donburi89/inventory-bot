const {
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  LabelBuilder,
  FileUploadBuilder,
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

module.exports = { stage2ProofModal, sundayProofModal, splitResolveModal, opsNoteModal };
