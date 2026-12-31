import { strToU8, zipSync } from 'fflate';

// SOLAPI reads row 1 as field names. Only fixed labels and validated digits
// go into this workbook. A text cell preserves the leading zero on import.
export function reminderWorkbook(phones: readonly string[]) {
  if (!phones.length || phones.length >= 1_048_576 || phones.some(phone => !/^010[0-9]{8}$/.test(phone))) {
    throw Error('Invalid reminder recipients');
  }
  const xml = (body: string) => strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + body);
  const spreadsheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const relations = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const relationship = (kind: string, target: string) => xml(
    `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${relations}/${kind}" Target="${target}"/></Relationships>`
  );
  const rows = ['수신번호', ...phones].map((phone, i) =>
    `<row r="${i+1}"><c r="A${i+1}" t="inlineStr"><is><t>${phone}</t></is></c></row>`
  ).join('');
  return zipSync({
    '[Content_Types].xml': xml(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
      <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
    </Types>`),
    '_rels/.rels': relationship('officeDocument', 'xl/workbook.xml'),
    'xl/workbook.xml': xml(`<workbook xmlns="${spreadsheet}" xmlns:r="${relations}"><sheets><sheet name="7기 알림 신청자" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': relationship('worksheet', 'worksheets/sheet1.xml'),
    'xl/worksheets/sheet1.xml': xml(`<worksheet xmlns="${spreadsheet}">
      <dimension ref="A1:A${phones.length+1}"/>
      <cols><col min="1" max="1" width="19" customWidth="1"/></cols>
      <sheetData>${rows}</sheetData>
    </worksheet>`),
  });
}
