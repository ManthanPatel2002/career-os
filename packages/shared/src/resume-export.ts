export const EXPORT_FORMATS = { pdf: 'PDF', docx: 'Word', txt: 'Text', png: 'PNG picture', jpg: 'JPG picture', zip: 'ZIP' } as const;
export type ExportFormat = keyof typeof EXPORT_FORMATS;
/** What a ZIP holds: a picture of each page, or every file at once. */
export const ZIP_CONTENTS = { png: 'PNG, all pages', jpg: 'JPG, all pages', all: 'PDF, Word and text' } as const;
export type ZipContents = keyof typeof ZIP_CONTENTS;
/** Files that belong to no application are deleted after this many days. The record stays, and the file can be made again. */
export const EXPORT_DAYS = 30;
