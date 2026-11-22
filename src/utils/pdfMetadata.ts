import { PDFDocument } from 'pdf-lib';
import { compressPdfStructuralWithRust } from './rustCore';

/**
 * Strips all identifying metadata (Title, Author, Subject, Keywords, Creator, Producer, Dates, XMP streams) from a PDF
 */
export const removePdfMetadata = async (file: File): Promise<Blob> => {
  const arrayBuffer = await file.arrayBuffer();
  const rawBytes = new Uint8Array(arrayBuffer);

  const rustScrubbed = await compressPdfStructuralWithRust(rawBytes, true);
  if (rustScrubbed) {
    return rustScrubbed;
  }

  const pdf = await PDFDocument.load(arrayBuffer, { ignoreEncryption: true });
  pdf.setTitle('');
  pdf.setAuthor('');
  pdf.setSubject('');
  pdf.setKeywords([]);
  pdf.setProducer('');
  pdf.setCreator('');
  pdf.setCreationDate(new Date(0));
  pdf.setModificationDate(new Date(0));
  const pdfBytes = await pdf.save({ useObjectStreams: true });
  return new Blob([pdfBytes as any], { type: 'application/pdf' });
};

